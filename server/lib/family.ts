import { FAMILY_PLAN_MAX_LINKED_USERS } from "../stripe";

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
