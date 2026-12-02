import express from "express";
import { storage, normalizeMobile, toE164 } from "../storage";
import { requireAuth } from "../auth";
import { sendSMS } from "../sms";
import { FAMILY_PLAN_MAX_LINKED_USERS, takesFamilySlot, freeFamilySlot } from "../lib/family";

const router = express.Router();

const FAMILY_INVITE_EXPIRY_DAYS = 14;

async function familySlotsUsed(payerUserId: string) {
  const invites = await storage.getPendingInvitesByInviter(payerUserId);
  return invites.filter(takesFamilySlot).length;
}

// Only the person actually paying may manage members. A sponsored member's
// own row is also plan FAMILY, so a plan check alone let them invite four
// more people onto somebody else's subscription.
function isFamilyPayer(sub: { plan: string | null; status: string; payerType: string } | undefined) {
  return (
    !!sub &&
    sub.plan === "FAMILY" &&
    sub.payerType === "SELF" &&
    (sub.status === "ACTIVE" || sub.status === "TRIALING")
  );
}

// Where a family invite should land. Someone who already has an account can't
// register again, so they go straight to the in-app accept screen.
// One clean path per invite, whether or not they already have an account.
//
// This link goes out by SMS, so it has to look nothing like a phishing
// message. It previously carried the invite id, the recipient's name AND
// their phone number as query parameters, and a URL with a phone number in it
// is a textbook smishing signature. On 2026-07-21 SMSWorks rejected one for
// "blocked terms" and disabled the whole account, which stopped every
// message the app sends, red alerts included. Invites sent minutes earlier
// with the bare /join-family/<id> form went through untouched.
//
// The page looks the rest up from the invite id, so nothing is lost by
// dropping the parameters.
function familyInviteLink(inviteId: string) {
  const base = process.env.APP_URL || "https://app.check-inapp.com";
  return `${base}/join-family/${inviteId}`;
}

function familyInviteSms(inviterFirstName: string, link: string) {
  return `${inviterFirstName} has invited you to join their Check-In family plan. Tap to accept: ${link}`;
}

// Get payer's family invites
router.get("/api/family/invites", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    // Check if user has a Family plan subscription
    const subscription = await storage.getSubscriptionByUser(userId);
    if (!subscription || subscription.plan !== "FAMILY") {
      return res.status(403).json({ error: "Family plan required" });
    }

    // Get all invites sent by this user that are family invites
    const invites = await storage.getPendingInvitesByInviter(userId);
    const familyInvites = invites.filter(inv => inv.isFamilyInvite);
    const canManage = isFamilyPayer(subscription);

    // Update status for expired invites
    const now = new Date();
    const processedInvites = await Promise.all(familyInvites.map(async (invite) => {
      // Check if expired
      if (invite.status === "PENDING" && invite.expiresAt && new Date(invite.expiresAt) < now) {
        await storage.updatePendingInviteStatus(invite.id, "EXPIRED");
        return { ...invite, status: "EXPIRED" };
      }
      return invite;
    }));

    res.json({
      invites: processedInvites.map(inv => ({
        id: inv.id,
        inviteeName: inv.inviteeName,
        inviteeMobile: inv.inviteeMobile,
        status: inv.status,
        createdAt: inv.createdAt,
        expiresAt: inv.expiresAt,
        joinedUserId: inv.joinedUserId,
      })),
      slotsUsed: processedInvites.filter(takesFamilySlot).length,
      slotsRemaining: Math.max(
        0,
        FAMILY_PLAN_MAX_LINKED_USERS - processedInvites.filter(takesFamilySlot).length
      ),
      maxSlots: FAMILY_PLAN_MAX_LINKED_USERS,
      canManage,
    });
  } catch (error) {
    console.error("[FAMILY] Get invites error:", error);
    res.status(500).json({ error: "Failed to get family invites" });
  }
});

// Create a new family invite
router.post("/api/family/invites", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { name, mobile } = req.body;
    if (!name || !mobile) {
      return res.status(400).json({ error: "Name and mobile are required" });
    }

    // Only the payer manages the plan, and only while it is actually live.
    const subscription = await storage.getSubscriptionByUser(userId);
    if (!subscription || subscription.plan !== "FAMILY") {
      return res.status(403).json({ error: "Family plan required" });
    }
    if (subscription.payerType !== "SELF") {
      return res.status(403).json({
        error: "Only the person paying for the family plan can add members.",
        code: "NOT_FAMILY_PAYER",
      });
    }
    if (!isFamilyPayer(subscription)) {
      return res.status(400).json({
        error: "Your family plan isn't active, so you can't add members right now.",
        code: "PLAN_INACTIVE",
      });
    }

    // Get existing family invites. Pending invites hold a slot too, so four
    // outstanding invites fills the plan.
    const invites = await storage.getPendingInvitesByInviter(userId);
    const familyInvites = invites.filter(inv => inv.isFamilyInvite);

    if (familyInvites.filter(takesFamilySlot).length >= FAMILY_PLAN_MAX_LINKED_USERS) {
      return res.status(400).json({
        error: `Your family plan covers ${FAMILY_PLAN_MAX_LINKED_USERS} people and they're all taken. Cancel an invite or remove a member to free one up.`,
        code: "FAMILY_PLAN_FULL",
      });
    }

    // Normalize mobile number
    const e164Mobile = toE164(mobile);
    if (!e164Mobile) {
      return res.status(400).json({ error: "Invalid mobile number format" });
    }

    // Check if already invited or connected
    const existingInvite = familyInvites.find(inv =>
      inv.targetMobileE164 === e164Mobile && (inv.status === "PENDING" || inv.status === "JOINED")
    );
    if (existingInvite) {
      return res.status(400).json({ error: "This person is already invited or connected" });
    }

    // Someone who already has a Check-In account can still be added: they
    // can't go through registration, so they accept from inside the app
    // instead (POST /api/family/invites/:id/accept). Being connected to them
    // already is normal for family, so that on its own is no blocker.
    const existingUser = await storage.getUserByMobile(e164Mobile);
    if (existingUser) {
      if (existingUser.id === userId) {
        return res.status(400).json({ error: "You can't invite yourself" });
      }
      const theirSub = await storage.getSubscriptionByUser(existingUser.id);
      if (
        theirSub &&
        theirSub.payerType === "SPONSOR" &&
        theirSub.payerId &&
        theirSub.payerId !== userId &&
        (theirSub.status === "ACTIVE" || theirSub.status === "TRIALING")
      ) {
        return res.status(400).json({
          error: "They're already on someone else's family plan. They'll need to leave that one first.",
        });
      }
    }

    // Create the family invite
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + FAMILY_INVITE_EXPIRY_DAYS);

    const invite = await storage.createPendingInvite({
      inviterUserId: userId,
      inviteeName: name,
      inviteeMobile: normalizeMobile(mobile),
      targetMobileE164: e164Mobile,
      willPayForInvitee: true,
      isFamilyInvite: true,
      expiresAt,
      status: "PENDING",
    });

    // Send SMS invite
    const user = await storage.getUser(userId);
    const inviteLink = familyInviteLink(invite.id);
    const smsMessage = familyInviteSms(user?.firstName || "Someone", inviteLink);

    try {
      await sendSMS(e164Mobile, smsMessage, "FAMILY_INVITE", userId);
      console.log(`[FAMILY] Sent invite SMS to ${e164Mobile}`);
    } catch (smsError) {
      console.error("[FAMILY] Failed to send SMS:", smsError);
      // Don't fail the invite creation if SMS fails
    }

    res.json({
      success: true,
      inviteeHasAccount: !!existingUser,
      invite: {
        id: invite.id,
        inviteeName: invite.inviteeName,
        status: invite.status,
        expiresAt: invite.expiresAt,
      },
    });
  } catch (error) {
    console.error("[FAMILY] Create invite error:", error);
    res.status(500).json({ error: "Failed to create family invite" });
  }
});

// Resend an expired family invite
router.post("/api/family/invites/:id/resend", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { id } = req.params;
    const invite = await storage.getPendingInvite(id);

    if (!invite) {
      return res.status(404).json({ error: "Invite not found" });
    }

    if (invite.inviterUserId !== userId) {
      return res.status(403).json({ error: "Not authorized" });
    }

    if (!invite.isFamilyInvite) {
      return res.status(400).json({ error: "Not a family invite" });
    }

    if (invite.status === "JOINED") {
      return res.status(400).json({ error: "Invite already used" });
    }

    // A pending invite already holds its slot, so resending that changes
    // nothing and needs no check. Creating a second row here is what let a
    // resend slip past the limit of four.
    if (!takesFamilySlot(invite)) {
      const slotsTaken = await familySlotsUsed(userId);
      if (slotsTaken >= FAMILY_PLAN_MAX_LINKED_USERS) {
        return res.status(400).json({
          error: `Your family plan covers ${FAMILY_PLAN_MAX_LINKED_USERS} people and they're all taken. Cancel an invite or remove a member to free one up.`,
          code: "FAMILY_PLAN_FULL",
        });
      }
    }

    // Refresh the invite in place rather than replacing it. Expiring the old
    // row and inserting a new one left the payer looking at two entries for
    // the same person, one expired and one pending.
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + FAMILY_INVITE_EXPIRY_DAYS);
    const newInvite = (await storage.updatePendingInvite(id, {
      status: "PENDING",
      expiresAt,
    })) ?? invite;

    // Send new SMS. Re-check for an account each time: they may have signed up
    // since the first invite went out, which changes where the link should go.
    const user = await storage.getUser(userId);
    const inviteeUser = await storage.getUserByMobile(invite.targetMobileE164 || invite.inviteeMobile);
    const inviteLink = familyInviteLink(newInvite.id);
    const smsMessage = familyInviteSms(user?.firstName || "Someone", inviteLink);

    try {
      await sendSMS(invite.targetMobileE164, smsMessage, "FAMILY_INVITE", userId);
      console.log(`[FAMILY] Resent invite SMS to ${invite.targetMobileE164}`);
    } catch (smsError) {
      console.error("[FAMILY] Failed to resend SMS:", smsError);
    }

    res.json({
      success: true,
      invite: {
        id: newInvite.id,
        inviteeName: newInvite.inviteeName,
        status: newInvite.status,
        expiresAt: newInvite.expiresAt,
      },
    });
  } catch (error) {
    console.error("[FAMILY] Resend invite error:", error);
    res.status(500).json({ error: "Failed to resend invite" });
  }
});

// Accept a family invite as an existing account holder. Someone who already
// has Check-In can't go through registration, so this is the twin of the
// family branch in /api/auth/register/complete for users who are already here.
router.post("/api/family/invites/:id/accept", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const { confirmReplaceOwnPlan } = req.body || {};

    const invite = await storage.getPendingInvite(id);
    if (!invite || !invite.isFamilyInvite) {
      return res.status(404).json({ error: "Invite not found" });
    }
    if (invite.status === "JOINED") {
      return res.status(410).json({ error: "This invite has already been used." });
    }
    if (invite.status !== "PENDING" || (invite.expiresAt && new Date(invite.expiresAt) < new Date())) {
      await storage.updatePendingInviteStatus(invite.id, "EXPIRED");
      return res.status(410).json({ error: "This invite has expired. Please ask for a new one." });
    }
    if (invite.inviterUserId === userId) {
      return res.status(400).json({ error: "You can't join your own family plan" });
    }

    // The invite is addressed to a phone number, so only the account holding
    // that number can claim the slot. Anyone else with the link is refused.
    const user = await storage.getUser(userId);
    const inviteE164 = invite.targetMobileE164 || toE164(invite.inviteeMobile);
    if (!user || !inviteE164 || toE164(user.mobile) !== inviteE164) {
      return res.status(403).json({
        error: "This invite was sent to a different phone number.",
        code: "WRONG_ACCOUNT",
      });
    }

    // The payer must still be on a live Family plan.
    const sponsorSub = await storage.getSubscriptionByUser(invite.inviterUserId);
    if (
      !sponsorSub ||
      sponsorSub.plan !== "FAMILY" ||
      (sponsorSub.status !== "ACTIVE" && sponsorSub.status !== "TRIALING")
    ) {
      return res.status(400).json({
        error: "This family plan isn't active any more. Ask them to check their subscription.",
        code: "SPONSOR_PLAN_INACTIVE",
      });
    }

    // Count slots the same way the payer's own screen counts them.
    const sponsorInvites = await storage.getPendingInvitesByInviter(invite.inviterUserId);
    const joinedCount = sponsorInvites.filter(i => i.isFamilyInvite && i.status === "JOINED").length;
    if (joinedCount >= FAMILY_PLAN_MAX_LINKED_USERS) {
      return res.status(400).json({ error: "This family plan is full.", code: "FAMILY_PLAN_FULL" });
    }

    const ownSub = await storage.getSubscriptionByUser(userId);
    const isLive = (status?: string | null) => status === "ACTIVE" || status === "TRIALING";

    // Covered by a different family plan already. Only their current payer can
    // release that slot, so they have to leave that plan first.
    if (
      ownSub &&
      ownSub.payerType === "SPONSOR" &&
      ownSub.payerId &&
      ownSub.payerId !== userId &&
      ownSub.payerId !== invite.inviterUserId &&
      isLive(ownSub.status)
    ) {
      return res.status(409).json({
        error: "You're already on someone else's family plan. Ask them to remove you first.",
        code: "SPONSORED_ELSEWHERE",
      });
    }

    // They pay their own way today. Joining can't cancel a store subscription
    // (only they can, in the App Store or Play Store), so make them confirm
    // rather than quietly leaving them paying for something they don't need.
    const paysOwnWay = !!ownSub && ownSub.payerType === "SELF" && (isLive(ownSub.status) || ownSub.status === "PAST_DUE");
    if (paysOwnWay && !confirmReplaceOwnPlan) {
      return res.status(409).json({
        error: "You already have your own subscription.",
        code: "OWN_SUBSCRIPTION_ACTIVE",
        ownSubscription: {
          plan: ownSub!.plan,
          status: ownSub!.status,
          store: ownSub!.store,
          currentPeriodEndAt: ownSub!.currentPeriodEndAt,
        },
      });
    }

    // Mirror the payer, exactly as the registration path does for new users.
    if (ownSub) {
      await storage.updateBillingSubscription(ownSub.id, {
        plan: "FAMILY",
        status: sponsorSub.status,
        payerType: "SPONSOR",
        payerId: invite.inviterUserId,
        payerUserId: invite.inviterUserId,
        store: "PROMOTIONAL",
        productId: null,
        currentPeriodEndAt: sponsorSub.currentPeriodEndAt,
        graceEndAt: null,
        trialEndAt: null,
      });
    } else {
      await storage.createSubscription(userId, {
        sponsorId: invite.inviterUserId,
        plan: "FAMILY",
        status: sponsorSub.status,
      });
    }

    // Family members are always connected to the person paying for them.
    const existingConnection = await storage.getConnectionBetweenUsers(invite.inviterUserId, userId);
    if (!existingConnection) {
      await storage.createConnection({
        userAId: invite.inviterUserId,
        userBId: userId,
        status: "ACCEPTED",
      });
    }

    await storage.markFamilyInviteJoined(invite.id, userId);
    console.log(`[FAMILY] ${userId} accepted invite ${invite.id} from ${invite.inviterUserId} (existing account)`);

    res.json({ success: true, hadOwnSubscription: paysOwnWay });
  } catch (error) {
    console.error("[FAMILY] Accept invite error:", error);
    res.status(500).json({ error: "Failed to join family plan" });
  }
});

// Cancel a pending family invite. Without this a mistyped number kept
// texting a stranger for 14 days and held a slot, and Resend was the only
// control on offer, which just sent it to the same wrong number again.
router.delete("/api/family/invites/:id", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const invite = await storage.getPendingInvite(req.params.id);

    if (!invite || !invite.isFamilyInvite) {
      return res.status(404).json({ error: "Invite not found" });
    }
    if (invite.inviterUserId !== userId) {
      return res.status(403).json({ error: "Not authorized" });
    }
    if (invite.status === "JOINED") {
      return res.status(400).json({
        error: "They've already joined. Remove them as a family member instead.",
        code: "ALREADY_JOINED",
      });
    }

    await storage.deletePendingInvite(invite.id);
    console.log(`[FAMILY] ${userId} cancelled invite ${invite.id}`);
    res.json({ success: true });
  } catch (error) {
    console.error("[FAMILY] Cancel invite error:", error);
    res.status(500).json({ error: "Failed to cancel invite" });
  }
});

// Leave a family plan you are a member of. The app told people to "ask them
// to remove you first", but removal was the payer's button alone, and it is
// rate-limited, so a member could be stuck on a plan indefinitely.
router.post("/api/family/leave", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const sub = await storage.getSubscriptionByUser(userId);

    if (!sub || sub.payerType !== "SPONSOR" || !sub.payerId || sub.payerId === userId) {
      return res.status(400).json({
        error: "You're not on anyone else's family plan.",
        code: "NOT_A_FAMILY_MEMBER",
      });
    }

    const payerId = sub.payerId;

    // Their access came from the payer, so it ends here. They keep their
    // account and drop to LIMITED, which sends them to choose a plan.
    await storage.updateBillingSubscription(sub.id, {
      status: "EXPIRED",
      plan: "INDIVIDUAL",
      payerType: "SELF",
      payerId: userId,
      payerUserId: userId,
    });

    await freeFamilySlot(payerId, userId);

    const sponsorships = await storage.getSponsorshipsBySponsor(payerId);
    for (const s of sponsorships) {
      if (s.dependentUserId === userId) {
        await storage.updateSponsorshipStatus(s.id, "CANCELLED");
      }
    }

    console.log(`[FAMILY] ${userId} left ${payerId}'s family plan`);
    res.json({ success: true });
  } catch (error) {
    console.error("[FAMILY] Leave plan error:", error);
    res.status(500).json({ error: "Failed to leave the family plan" });
  }
});

// Get linked family members
router.get("/api/family/members", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    // Get all joined family invites
    const invites = await storage.getPendingInvitesByInviter(userId);
    const joinedInvites = invites.filter(inv => inv.isFamilyInvite && inv.status === "JOINED" && inv.joinedUserId);

    // Get user details for joined members
    const members = await Promise.all(joinedInvites.map(async (inv) => {
      if (!inv.joinedUserId) return null;
      const user = await storage.getUser(inv.joinedUserId);
      if (!user) return null;

      // Get their latest check-in
      const latestCheckIn = await storage.getLatestCheckIn(user.id);

      return {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        avatarUrl: user.avatarUrl,
        joinedAt: inv.usedAt,
        latestCheckIn: latestCheckIn ? {
          status: latestCheckIn.status,
          createdAt: latestCheckIn.createdAt,
        } : null,
      };
    }));

    res.json({
      members: members.filter(Boolean),
      count: members.filter(Boolean).length,
      maxMembers: FAMILY_PLAN_MAX_LINKED_USERS,
    });
  } catch (error) {
    console.error("[FAMILY] Get members error:", error);
    res.status(500).json({ error: "Failed to get family members" });
  }
});

// Remove a linked family member. Revokes their sponsored premium immediately
// (rule 9), frees the slot, and is rate-limited to ~1 change per slot per
// rolling 30 days to prevent abuse. A "swap" is a remove followed by a fresh
// invite, so it draws on the same cooldown.
router.delete("/api/family/members/:memberUserId", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const memberUserId = req.params.memberUserId;

    const sponsorSub = await storage.getSubscriptionByUser(userId);
    if (!sponsorSub || sponsorSub.plan !== "FAMILY") {
      return res.status(403).json({ error: "Family plan required" });
    }

    // The member must actually be linked to this sponsor.
    const invites = await storage.getPendingInvitesByInviter(userId);
    const memberInvite = invites.find(
      i => i.isFamilyInvite && i.joinedUserId === memberUserId && i.status === "JOINED"
    );
    if (!memberInvite) {
      return res.status(404).json({ error: "Family member not found" });
    }

    // Cooldown: at most FAMILY_PLAN_MAX_LINKED_USERS changes per rolling 30 days
    // (~one per slot per month, rule 9).
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const recentChanges = await storage.countFamilyMemberActionsSince(userId, since);
    if (recentChanges >= FAMILY_PLAN_MAX_LINKED_USERS) {
      return res.status(429).json({
        error: "You've changed family members too many times this month. Please try again next month.",
        code: "FAMILY_SWAP_COOLDOWN",
      });
    }

    // Revoke immediately and detach the member.
    const memberSub = await storage.getSubscriptionByUser(memberUserId);
    if (memberSub) {
      await storage.updateBillingSubscription(memberSub.id, {
        status: "EXPIRED",
        plan: "INDIVIDUAL",
        payerType: "SELF",
        payerId: memberUserId,
        payerUserId: memberUserId,
      });
    }

    // Close any sponsorship record.
    const sponsorships = await storage.getSponsorshipsBySponsor(userId);
    for (const s of sponsorships) {
      if (s.dependentUserId === memberUserId) {
        await storage.updateSponsorshipStatus(s.id, "CANCELLED");
      }
    }

    // Free the slot and log the change for the cooldown.
    await storage.updatePendingInviteStatus(memberInvite.id, "EXPIRED");
    await storage.recordFamilyMemberAction({
      sponsorUserId: userId,
      dependentUserId: memberUserId,
      action: "REMOVE",
    });

    console.log(`[FAMILY] ${userId} removed family member ${memberUserId}`);
    res.json({ success: true });
  } catch (error) {
    console.error("[FAMILY] Remove member error:", error);
    res.status(500).json({ error: "Failed to remove family member" });
  }
});

export default router;
