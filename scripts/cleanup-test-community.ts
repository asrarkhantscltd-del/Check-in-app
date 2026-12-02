import { db } from "../server/db";
import { communities, organisations, checkIns, communityMemberships } from "../shared/schema";
import { eq } from "drizzle-orm";

const communityId = process.argv[2];
const orgId = process.argv[3];
if (!communityId || !orgId) {
  console.error("Usage: tsx scripts/cleanup-test-community.ts <communityId> <orgId>");
  process.exit(1);
}

await db.delete(checkIns).where(eq(checkIns.communityId, communityId));
await db.delete(communityMemberships).where(eq(communityMemberships.communityId, communityId));
await db.delete(communities).where(eq(communities.id, communityId));
await db.delete(organisations).where(eq(organisations.id, orgId));
console.log("Deleted test community, its check-ins/memberships, and its parent org");
process.exit(0);
