import { db } from "../server/db";
import { users, subscriptions } from "../shared/schema";
import { eq } from "drizzle-orm";

const [admin] = await db.select().from(users).where(eq(users.username, "admin"));
await db.delete(subscriptions).where(eq(subscriptions.userId, admin.id));
console.log("Removed test subscription for admin:", admin.id);
process.exit(0);
