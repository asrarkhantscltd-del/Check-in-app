import { storage } from "../server/storage";
import { db } from "../server/db";
import { users } from "../shared/schema";
import { eq } from "drizzle-orm";

const [admin] = await db.select().from(users).where(eq(users.username, "admin"));

// createCommunity requires an organisationId (schema), so seed a parent org too.
const org = await storage.createOrganisation("Test Community Org", "BUSINESS");

const community = await storage.createCommunity({
  name: "Test Community",
  description: "Seeded for route verification",
  organisationId: org.id,
  ownerUserId: admin.id,
  visibilityMode: "ALL_SEE_ALL",
});

console.log(JSON.stringify({ orgId: org.id, community }));
process.exit(0);
