import { db } from "../server/db";
import { managerInvites } from "../shared/schema";
import { eq } from "drizzle-orm";

const communityId = process.argv[2];
const [invite] = await db
  .select()
  .from(managerInvites)
  .where(eq(managerInvites.communityId, communityId));
console.log(JSON.stringify(invite));
process.exit(0);
