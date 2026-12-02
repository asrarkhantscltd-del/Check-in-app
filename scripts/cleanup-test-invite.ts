import { db } from "../server/db";
import { pendingInvites } from "../shared/schema";
import { eq } from "drizzle-orm";

const id = process.argv[2];
if (!id) {
  console.error("Usage: tsx scripts/cleanup-test-invite.ts <inviteId>");
  process.exit(1);
}
await db.delete(pendingInvites).where(eq(pendingInvites.id, id));
console.log("Deleted invite", id);
process.exit(0);
