// Entitlement reconciliation.
//
// Webhooks are the fast path, but they are not a guarantee: one can be dropped,
// arrive while the server is restarting, or fail outright. Nothing else in the
// app ever re-checks, and the drift only ever runs one way. /api/revenuecat/sync
// acts only when the entitlement is ACTIVE, so a row that should have expired
// stays live forever and the person keeps premium they stopped paying for.
//
// This asks RevenueCat what is actually true for subscriptions we believe are
// live, and corrects the ones that are not. It is deliberately one-directional:
// it only ever takes access away. Granting access stays with the webhook and the
// post-purchase sync, both of which verify a real transaction.

import { storage } from "./storage";
import { getSubscriberEntitlement } from "./revenuecat";

// Small enough to stay well inside RevenueCat's rate limits, large enough that
// a modest user base is fully checked every day.
const BATCH_SIZE = 40;

async function freeFamilySlot(sponsorUserId: string, memberUserId: string) {
  const invites = await storage.getPendingInvitesByInviter(sponsorUserId);
  const invite = invites.find(
    i => i.isFamilyInvite && i.joinedUserId === memberUserId && i.status === "JOINED"
  );
  if (invite) await storage.updatePendingInviteStatus(invite.id, "EXPIRED");
}

/** Expire a payer's row and, if they were covering a family, everyone on it. */
async function revoke(subscriptionId: string, userId: string, plan: string | null) {
  await storage.updateBillingSubscription(subscriptionId, { status: "EXPIRED" });

  if (plan === "FAMILY") {
    const members = await storage.getSubscriptionsByPayerId(userId);
    for (const member of members) {
      await storage.updateBillingSubscription(member.id, { status: "EXPIRED" });
      if (member.userId) await freeFamilySlot(userId, member.userId);
    }
    if (members.length > 0) {
      console.log(`[RECONCILE] Ended sponsored access for ${members.length} member(s) of ${userId}`);
    }
  }
}

export async function reconcileEntitlements(
  batchSize = BATCH_SIZE
): Promise<{ checked: number; revoked: number; skipped: number }> {
  // Without the secret key every lookup fails and logs, which would be dozens
  // of identical errors an hour. Bail once instead.
  if (!process.env.REVENUECAT_SECRET_KEY) {
    return { checked: 0, revoked: 0, skipped: 0 };
  }

  const candidates = await storage.getSubscriptionsForEntitlementCheck(batchSize);
  let checked = 0;
  let revoked = 0;
  let skipped = 0;

  for (const sub of candidates) {
    const userId = sub.beneficiaryUserId || sub.userId;
    if (!userId) {
      skipped++;
      continue;
    }

    const entitlement = await getSubscriberEntitlement(userId);

    // A null answer means we could not reach RevenueCat or it errored. That is
    // not evidence of anything, so leave the row alone and try again next pass.
    if (!entitlement) {
      skipped++;
      continue;
    }

    checked++;

    if (!entitlement.active) {
      await revoke(sub.id, userId, sub.plan);
      revoked++;
      console.log(`[RECONCILE] Expired ${userId}: RevenueCat reports no active entitlement`);
    } else {
      // Still good. Touch the row so the ordering moves on to the next person.
      await storage.updateBillingSubscription(sub.id, {});
    }
  }

  return { checked, revoked, skipped };
}
