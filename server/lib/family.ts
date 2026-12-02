import { FAMILY_PLAN_MAX_LINKED_USERS } from "../stripe";
import { storage } from "../storage";

export { FAMILY_PLAN_MAX_LINKED_USERS };

// A slot is taken the moment an invite goes out, not when it is accepted.
// Counting only accepted members let a payer send unlimited invites and end
// up covering more than four people once they all joined.
//
// Used by both the registration flow (server/routes/auth.ts, counting a
// sponsor's slots before granting a family-sponsored signup) and the family
// management routes (server/routes-legacy.ts for now) — previously duplicated
// as two separate local copies inside one giant function, now one function.
export function takesFamilySlot(invite: { isFamilyInvite: boolean; status: string | null }) {
  return invite.isFamilyInvite && (invite.status === "PENDING" || invite.status === "JOINED");
}

// Free a sponsor's family slot for a member who has left (self-purchased or removed).
// Used by both the family routes (server/routes/family.ts) and the billing/RevenueCat
// webhook handling (still in server/routes-legacy.ts) — previously a single local
// closure shared by both only because they lived in the same giant function.
export async function freeFamilySlot(sponsorUserId: string, memberUserId: string) {
  const invites = await storage.getPendingInvitesByInviter(sponsorUserId);
  const inv = invites.find(
    i => i.isFamilyInvite && i.joinedUserId === memberUserId && i.status === "JOINED"
  );
  if (inv) await storage.updatePendingInviteStatus(inv.id, "EXPIRED");
}
