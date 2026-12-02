import { db } from "../server/db";
import { users, subscriptions } from "../shared/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

const [admin] = await db.select().from(users).where(eq(users.username, "admin"));
const existing = await db.select().from(subscriptions).where(eq(subscriptions.userId, admin.id));

if (existing.length > 0) {
  await db.delete(subscriptions).where(eq(subscriptions.userId, admin.id));
}

await db.insert(subscriptions).values({
  id: randomUUID(),
  userId: admin.id,
  beneficiaryUserId: admin.id,
  plan: "FAMILY",
  status: "ACTIVE",
  payerType: "SELF",
  payerId: admin.id,
  payerUserId: admin.id,
  store: "PROMOTIONAL",
  createdAt: new Date(),
  updatedAt: new Date(),
});
console.log("Seeded FAMILY/ACTIVE/SELF subscription for admin:", admin.id);
process.exit(0);
