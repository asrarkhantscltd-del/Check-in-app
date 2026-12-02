import { db } from "../server/db";
import { pendingRegistrations } from "../shared/schema";
import { desc } from "drizzle-orm";

const [latest] = await db.select().from(pendingRegistrations).orderBy(desc(pendingRegistrations.createdAt)).limit(1);
console.log(JSON.stringify({ mobile: latest?.mobile, code: latest?.verificationCode, id: latest?.id }));
process.exit(0);
