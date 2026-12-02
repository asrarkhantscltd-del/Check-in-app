import { type CheckIn, type InsertCheckIn, checkIns } from "@shared/schema";
import { db } from "../db";
import { eq, and, gte, desc, sql } from "drizzle-orm";
import { randomUUID } from "crypto";

// Moved out of DatabaseStorage in storage.ts, unchanged logic.
export const checkinsStore = {
  async getCheckIn(id: string): Promise<CheckIn | undefined> {
    const [checkIn] = await db.select().from(checkIns).where(eq(checkIns.id, id));
    return checkIn || undefined;
  },

  async getCheckInsByUser(userId: string): Promise<CheckIn[]> {
    return db.select().from(checkIns)
      .where(eq(checkIns.userId, userId))
      .orderBy(desc(checkIns.createdAt));
  },

  async getTodayCheckIn(userId: string): Promise<CheckIn | null> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [checkIn] = await db.select().from(checkIns)
      .where(and(
        eq(checkIns.userId, userId),
        gte(checkIns.createdAt, today)
      ))
      .orderBy(desc(checkIns.createdAt))
      .limit(1);

    return checkIn || null;
  },

  async getTodayCheckInCount(userId: string): Promise<number> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const result = await db.select({ count: sql<number>`count(*)` })
      .from(checkIns)
      .where(and(
        eq(checkIns.userId, userId),
        gte(checkIns.createdAt, today)
      ));

    return Number(result[0]?.count || 0);
  },

  async getLatestCheckIn(userId: string): Promise<CheckIn | null> {
    const [checkIn] = await db.select().from(checkIns)
      .where(eq(checkIns.userId, userId))
      .orderBy(desc(checkIns.createdAt))
      .limit(1);
    return checkIn || null;
  },

  async hasUserCheckedInSince(userId: string, sinceDate: Date): Promise<boolean> {
    const [checkIn] = await db.select().from(checkIns)
      .where(and(
        eq(checkIns.userId, userId),
        gte(checkIns.createdAt, sinceDate)
      ))
      .limit(1);
    return !!checkIn;
  },

  async createCheckIn(insertCheckIn: InsertCheckIn): Promise<CheckIn> {
    const id = randomUUID();
    const [checkIn] = await db.insert(checkIns).values({
      id,
      ...insertCheckIn,
      note: insertCheckIn.note || null,
      imageUrl: insertCheckIn.imageUrl || null,
      isAnonymous: insertCheckIn.isAnonymous ?? false,
      createdAt: new Date(),
    }).returning();
    return checkIn;
  },
};
