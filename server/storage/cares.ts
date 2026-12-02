import { cares } from "@shared/schema";
import { db } from "../db";
import { eq, and, desc, sql } from "drizzle-orm";
import { randomUUID } from "crypto";

// Moved out of DatabaseStorage in storage.ts, unchanged logic.
export const caresStore = {
  async addCare(checkInId: string, userId: string): Promise<void> {
    const existing = await db.select().from(cares)
      .where(and(eq(cares.checkInId, checkInId), eq(cares.userId, userId)));

    if (existing.length === 0) {
      await db.insert(cares).values({
        id: randomUUID(),
        checkInId,
        userId,
      });
    }
  },

  async removeCare(checkInId: string, userId: string): Promise<void> {
    await db.delete(cares)
      .where(and(eq(cares.checkInId, checkInId), eq(cares.userId, userId)));
  },

  async hasCared(checkInId: string, userId: string): Promise<boolean> {
    const [existing] = await db.select().from(cares)
      .where(and(eq(cares.checkInId, checkInId), eq(cares.userId, userId)));
    return !!existing;
  },

  async getCareCount(checkInId: string): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(cares)
      .where(eq(cares.checkInId, checkInId));
    return result[0]?.count || 0;
  },

  async getCaresForCheckIn(checkInId: string): Promise<{ userId: string; createdAt: Date }[]> {
    const result = await db.select({
      userId: cares.userId,
      createdAt: cares.createdAt,
    }).from(cares)
      .where(eq(cares.checkInId, checkInId))
      .orderBy(desc(cares.createdAt));
    return result;
  },
};
