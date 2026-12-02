import { db } from "../server/db";
import { users, personalConnections } from "../shared/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

const admin = (await db.select().from(users).where(eq(users.username, "admin")))[0];
const asrar = (await db.select().from(users).where(eq(users.username, "asrarkhan")))[0];
console.log("admin:", admin.id, "asrar:", asrar.id);

await db.insert(personalConnections).values({
  id: randomUUID(),
  userAId: admin.id,
  userBId: asrar.id,
  status: "ACCEPTED",
  createdAt: new Date(),
  acceptedAt: new Date(),
});
console.log("connection created");
process.exit(0);
