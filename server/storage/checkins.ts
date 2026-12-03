import { type CheckIn, type InsertCheckIn, checkIns, users } from "@shared/schema";
import { db } from "../db";
import { eq, and, gte, lt, desc, sql } from "drizzle-orm";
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

  async getAllCheckIns(): Promise<CheckIn[]> {
    return db.select().from(checkIns).orderBy(desc(checkIns.createdAt));
  },

  /**
   * Filtered, paged check-in search backing the admin activity feed, which was
   * previously a hard-coded slice of the 100 most recent check-ins with no way
   * to search, filter or page. Filtering happens in SQL so this stays usable
   * once the table is large.
   */
  async searchCheckIns(options: {
    search?: string;
    status?: string;
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
  }): Promise<{ items: (CheckIn & { userName: string; userMobile: string })[]; total: number }> {
    const conditions = [];

    if (options.status) {
      conditions.push(eq(checkIns.status, options.status));
    }
    if (options.from) {
      conditions.push(gte(checkIns.createdAt, options.from));
    }
    if (options.to) {
      conditions.push(lt(checkIns.createdAt, options.to));
    }
    if (options.search) {
      // Match the person or the note. ILIKE keeps it case-insensitive without
      // forcing the caller to guess at capitalisation.
      const term = `%${options.search.trim()}%`;
      conditions.push(
        sql`(${users.firstName} ILIKE ${term}
          OR ${users.lastName} ILIKE ${term}
          OR (${users.firstName} || ' ' || ${users.lastName}) ILIKE ${term}
          OR ${users.mobile} ILIKE ${term}
          OR ${checkIns.note} ILIKE ${term})`
      );
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(checkIns)
      .leftJoin(users, eq(checkIns.userId, users.id))
      .where(where);

    const rows = await db
      .select({ checkIn: checkIns, user: users })
      .from(checkIns)
      .leftJoin(users, eq(checkIns.userId, users.id))
      .where(where)
      .orderBy(desc(checkIns.createdAt))
      .limit(options.limit ?? 100)
      .offset(options.offset ?? 0);

    return {
      total: Number(count || 0),
      items: rows.map(row => ({
        ...row.checkIn,
        userName: row.user ? `${row.user.firstName} ${row.user.lastName}` : "Unknown",
        userMobile: row.user?.mobile || "Unknown",
      })),
    };
  },
};
