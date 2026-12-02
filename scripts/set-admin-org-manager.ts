import { db } from "../server/db";
import { users } from "../shared/schema";
import { eq } from "drizzle-orm";

const [admin] = await db.select().from(users).where(eq(users.username, "admin"));
await db.update(users).set({ role: "ORG_MANAGER" }).where(eq(users.id, admin.id));
console.log("Set admin role to ORG_MANAGER (org:", admin.organisationId, ")");
process.exit(0);
