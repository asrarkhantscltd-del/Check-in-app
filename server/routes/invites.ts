import express from "express";
import { storage, normalizeMobile, toE164 } from "../storage";
import { requireAuth } from "../auth";
import { sendInviteSMS, sendConnectionRequestSMS } from "../sms";

const router = express.Router();

// Invite routes
router.post("/api/invites", requireAuth, async (req, res) => {
  try {
    const { name, mobile, willPay, plan, sponsorConsent } = req.body;
    const userId = req.userId!;

    if (!name || !mobile) {
      return res.status(400).json({ error: "Name and mobile are required" });
    }

    // If willPay is true, check that sponsor has given consent and has payment method
    if (willPay && !sponsorConsent) {
      return res.status(400).json({ error: "Sponsor consent required to pay for invitee" });
    }

    // If willPay is true, verify sponsor has a payment method on file (backend enforcement)
    if (willPay) {
      const sponsor = await storage.getUser(userId);
      if (!sponsor?.stripeCustomerId) {
        return res.status(400).json({ error: "You must add a payment method before sponsoring someone" });
      }
      // Dynamically import stripe to check payment method
      const { hasPaymentMethod } = await import("../stripe");
      const hasPM = await hasPaymentMethod(sponsor.stripeCustomerId);
      if (!hasPM) {
        return res.status(400).json({ error: "You must add a payment method before sponsoring someone" });
      }
    }

    const normalizedMobile = normalizeMobile(mobile);

    // Check if user is trying to invite themselves
    const inviter = await storage.getUser(userId);
    if (inviter && normalizeMobile(inviter.mobile) === normalizedMobile) {
      return res.status(400).json({ error: "You cannot invite yourself" });
    }

    // Check if connection already exists with an existing user
    const existingUser = await storage.getUserByMobile(normalizedMobile);
    if (existingUser) {
      const existingConnection = await storage.getConnectionBetweenUsers(userId, existingUser.id);
      if (existingConnection) {
        if (existingConnection.status === "PENDING") {
          // Resend the SMS reminder for pending connections
          const inviter = await storage.getUser(userId);
          const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : "Someone";
          const smsResult = await sendConnectionRequestSMS(existingUser.mobile, inviterFullName);

          console.log(`Reminder SMS sent to ${existingUser.firstName} for pending connection from ${userId}. SMS sent: ${smsResult.success}`);

          return res.status(200).json({
            connection: existingConnection,
            matched: false,
            reminderSent: true,
            matchedUser: {
              firstName: existingUser.firstName,
              lastName: existingUser.lastName
            },
            smsSent: smsResult.success,
            message: `Reminder sent to ${existingUser.firstName}`
          });
        }
        return res.status(400).json({ error: "Connection already exists" });
      }

      // Create connection with existing user as PENDING so they can accept/decline
      const connection = await storage.createConnection({
        userAId: userId,
        userBId: existingUser.id,
        status: "PENDING",
      });

      // Send SMS to notify existing user of connection request
      const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}` : "Someone";
      const smsResult = await sendConnectionRequestSMS(existingUser.mobile, inviterFullName);

      console.log(`Connection request sent to existing user ${existingUser.id} from ${userId}. SMS sent: ${smsResult.success}`);

      return res.status(201).json({
        connection,
        matched: false,
        pendingApproval: true,
        matchedUser: {
          firstName: existingUser.firstName,
          lastName: existingUser.lastName
        },
        smsSent: smsResult.success,
        message: `Connection request sent to ${existingUser.firstName} ${existingUser.lastName}. They will be notified to accept.`
      });
    }

    // Block only on an invite that is still live. Matching every row meant a
    // stale EXPIRED invite, or a family invite ended when a member was
    // removed, permanently blocked ever inviting that person again.
    const existingPendingInvites = await storage.getPendingInvitesByInviter(userId);
    const alreadyInvited = existingPendingInvites.find(
      invite =>
        invite.status === "PENDING" &&
        normalizeMobile(invite.inviteeMobile) === normalizedMobile
    );

    if (alreadyInvited) {
      return res.status(400).json({ error: "Already invited this person" });
    }

    // Create pending invite for user who hasn't registered yet
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 14); // 14 day expiry

    const pendingInvite = await storage.createPendingInvite({
      inviterUserId: userId,
      inviteeName: name,
      inviteeMobile: normalizedMobile,
      targetMobileE164: toE164(mobile), // Store in E.164 format (+447XXXXXXXXX)
      willPayForInvitee: willPay || false,
      expiresAt,
      status: "PENDING",
    });

    // If sponsor agreed to pay, create sponsorship commitment
    let sponsorshipCommitment = null;
    if (willPay && sponsorConsent) {
      const selectedPlan = (plan === "MONTHLY_2" || plan === "ANNUAL_20") ? plan : "ANNUAL_20";
      sponsorshipCommitment = await storage.createSponsorshipCommitment({
        inviteId: pendingInvite.id,
        sponsorUserId: userId,
        plan: selectedPlan,
        trialDays: 7,
        sponsorConsentAt: new Date(),
        sponsorConsentVersion: "v1.0",
        status: "ACTIVE",
      });
      console.log(`Created sponsorship commitment for invite ${pendingInvite.id} from sponsor ${userId}`);
    }

    // Send SMS invite with invite ID for welcome page
    const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}` : "Someone";
    const smsResult = await sendInviteSMS(mobile, inviterFullName, pendingInvite.id);

    // Track SMS usage
    if (smsResult.success) {
      await storage.incrementSmsCount(userId);
    }

    console.log(`Created pending invite for ${name} (${normalizedMobile}) from user ${userId}. SMS sent: ${smsResult.success}`);

    res.status(201).json({
      pendingInvite,
      matched: false,
      smsSent: smsResult.success,
      sponsored: !!sponsorshipCommitment,
      plan: sponsorshipCommitment?.plan || null,
      message: smsResult.success
        ? `Invite SMS sent to ${name}. They will be connected when they register.`
        : `Invite created for ${name}. SMS could not be sent - they can still register to connect.`
    });
  } catch (error) {
    console.error("Create invite error:", error);
    res.status(500).json({ error: "Failed to send invite" });
  }
});

// Get pending invites for current user
router.get("/api/invites/pending", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const pendingInvites = await storage.getPendingInvitesByInviter(userId);

    // Filter out invites where invitee has registered or connection exists
    const filteredInvites = [];
    for (const invite of pendingInvites) {
      // Skip non-pending invites
      if (invite.status !== "PENDING") {
        continue;
      }

      // Family invites belong to the Family Members list in Settings, not the
      // ordinary sent-invites list. They have their own lifecycle (PENDING →
      // JOINED / EXPIRED) so this read must leave them alone entirely.
      if (invite.isFamilyInvite) {
        continue;
      }

      // Check if invitee has registered using both mobile formats
      const normalizedMobile = normalizeMobile(invite.inviteeMobile);
      const e164Mobile = invite.targetMobileE164 || toE164(invite.inviteeMobile);

      let inviteeUser = await storage.getUserByMobile(normalizedMobile);
      if (!inviteeUser && e164Mobile) {
        inviteeUser = await storage.getUserByMobile(e164Mobile);
      }

      if (inviteeUser) {
        // They already have an account, so the invite link is spent - whether
        // or not a connection was made. Hide it from the list but leave the
        // row in place: this is a GET, and it runs on every app launch.
        continue;
      }

      filteredInvites.push(invite);
    }

    res.json(filteredInvites);
  } catch (error) {
    console.error("Get pending invites error:", error);
    res.status(500).json({ error: "Failed to get pending invites" });
  }
});

// Resend invite SMS
router.post("/api/invites/resend", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { inviteId } = req.body;
    if (!inviteId) {
      return res.status(400).json({ error: "Invite ID is required" });
    }

    const pendingInvites = await storage.getPendingInvitesByInviter(userId);
    const invite = pendingInvites.find(i => i.id === inviteId);

    if (!invite) {
      return res.status(404).json({ error: "Invite not found" });
    }

    // Give them another 14 days, in place. Resending without this sent a
    // fresh text pointing at a link that was already dead.
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 14);
    await storage.updatePendingInvite(invite.id, { status: "PENDING", expiresAt });

    const inviter = await storage.getUser(userId);
    const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}` : "Someone";
    const smsResult = await sendInviteSMS(invite.inviteeMobile, inviterFullName, invite.id);

    // Track SMS usage
    if (smsResult.success) {
      await storage.incrementSmsCount(userId);
    }

    if (smsResult.success) {
      res.json({
        success: true,
        message: `Invite resent to ${invite.inviteeName}`
      });
    } else {
      res.status(500).json({
        error: "Could not send SMS. Please try again later."
      });
    }
  } catch (error) {
    console.error("Resend invite error:", error);
    res.status(500).json({ error: "Failed to resend invite" });
  }
});

// Get invite details for welcome page (public endpoint)
router.get("/api/invites/:inviteId", async (req, res) => {
  try {
    const { inviteId } = req.params;
    const invite = await storage.getPendingInvite(inviteId);

    if (!invite) {
      return res.status(404).json({ error: "Invite not found or has expired" });
    }

    // V1: Check if invite has expired (14-day expiry for family invites)
    if (invite.expiresAt && new Date() > new Date(invite.expiresAt)) {
      // Mark as expired
      await storage.updatePendingInviteStatus(inviteId, "EXPIRED");
      return res.status(410).json({ error: "This invite has expired. Please ask for a new invite." });
    }

    // Check if already used
    if (invite.status === "JOINED" || invite.status === "EXPIRED") {
      return res.status(410).json({ error: invite.status === "JOINED" ? "This invite has already been used." : "This invite has expired." });
    }

    // Get inviter details
    const inviter = await storage.getUser(invite.inviterUserId);

    if (!inviter) {
      return res.status(404).json({ error: "Inviter not found" });
    }

    // Tells the client which door to send them through: registration for a new
    // person, the in-app accept screen for someone who's already signed up.
    const inviteeUser = await storage.getUserByMobile(invite.targetMobileE164 || invite.inviteeMobile);

    res.json({
      id: invite.id,
      inviteeName: invite.inviteeName,
      inviteeMobile: invite.inviteeMobile,
      willPayForInvitee: invite.willPayForInvitee,
      expiresAt: invite.expiresAt,
      isFamilyInvite: invite.isFamilyInvite,
      inviteeHasAccount: !!inviteeUser,
      inviter: {
        firstName: inviter.firstName,
        lastName: inviter.lastName,
        avatarUrl: inviter.avatarUrl,
      }
    });
  } catch (error) {
    console.error("Get invite details error:", error);
    res.status(500).json({ error: "Failed to get invite details" });
  }
});

export default router;
