import type { CheckIn } from "@shared/schema";

// What a workplace manager (or anyone viewing a colleague's check-in through an
// organisation/community lens) is allowed to see: the traffic-light status and
// when it was posted, never the note or the photo. Those are written for the
// person's own connections, not their employer. Used by server/routes/org.ts and
// by the not-yet-migrated community-feed code in server/routes-legacy.ts.
export function forOrgManager(checkIn: CheckIn) {
  const { note, imageUrl, ...safe } = checkIn;
  return safe;
}
