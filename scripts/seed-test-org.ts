import { db } from "../server/db";
import { organisations } from "../shared/schema";
import { randomUUID } from "crypto";

const [org] = await db.insert(organisations).values({
  id: randomUUID(),
  name: "Test Org",
  type: "BUSINESS",
  inviteCode: "TESTORG1",
}).returning();
console.log(JSON.stringify(org));
process.exit(0);
