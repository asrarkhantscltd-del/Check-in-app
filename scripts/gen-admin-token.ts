import { createToken } from "../server/auth";
import { db } from "../server/db";
import { users } from "../shared/schema";
import { eq } from "drizzle-orm";

const [admin] = await db.select().from(users).where(eq(users.username, "admin"));
if (!admin) {
  console.error("No admin user found");
  process.exit(1);
}
console.log(createToken(admin.id));
process.exit(0);
