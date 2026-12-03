import { type InsertFamilyMemberAction, familyMemberActions } from "@shared/schema";
import { db } from "../db";
import { eq, and, gte } from "drizzle-orm";
import { randomUUID } from "crypto";

export const familyActionsStore = {
  async recordFamilyMemberAction(action: InsertFamilyMemberAction): Promise<void> {
    await db.insert(familyMemberActions).values({
      id: randomUUID(),
      ...action,
    });
  },

  async countFamilyMemberActionsSince(sponsorUserId: string, since: Date): Promise<number> {
    const rows = await db.select().from(familyMemberActions).where(
      and(
        eq(familyMemberActions.sponsorUserId, sponsorUserId),
        gte(familyMemberActions.createdAt, since),
      )
    );
    return rows.length;
  },
};
