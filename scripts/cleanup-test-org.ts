import { db } from "../server/db";
import { users, organisations } from "../shared/schema";
import { eq } from "drizzle-orm";

const [admin] = await db.select().from(users).where(eq(users.username, "admin"));
await db.update(users)
  .set({ role: "ADMIN", organisationId: null })
  .where(eq(users.id, admin.id));
await db.delete(organisations).where(eq(organisations.inviteCode, "TESTORG1"));
console.log("Restored admin role to ADMIN, cleared organisationId, deleted Test Org");
process.exit(0);
