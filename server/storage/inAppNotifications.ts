import { type InAppNotification, type InsertInAppNotification, inAppNotifications } from "@shared/schema";
import { db } from "../db";
import { eq, and, desc, sql } from "drizzle-orm";
import { randomUUID } from "crypto";

export const inAppNotificationsStore = {
  async createInAppNotification(notification: InsertInAppNotification): Promise<InAppNotification> {
    const id = randomUUID();
    const [created] = await db.insert(inAppNotifications).values({
      id,
      ...notification,
    }).returning();
    return created;
  },

  async getInAppNotificationsForUser(userId: string, limit: number = 50): Promise<InAppNotification[]> {
    return db.select().from(inAppNotifications)
      .where(eq(inAppNotifications.userId, userId))
      .orderBy(desc(inAppNotifications.createdAt))
      .limit(limit);
  },

  async getUnreadNotificationCount(userId: string): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(inAppNotifications)
      .where(and(
        eq(inAppNotifications.userId, userId),
        eq(inAppNotifications.read, false)
      ));
    return Number(result[0]?.count || 0);
  },

  // Scoped by user as well as id: an id on its own is not proof of ownership.
  async markNotificationAsRead(id: string, userId: string): Promise<InAppNotification | undefined> {
    const [updated] = await db.update(inAppNotifications)
      .set({ read: true, readAt: new Date() })
      .where(and(eq(inAppNotifications.id, id), eq(inAppNotifications.userId, userId)))
      .returning();
    return updated || undefined;
  },

  async markAllNotificationsAsRead(userId: string): Promise<void> {
    await db.update(inAppNotifications)
      .set({ read: true, readAt: new Date() })
      .where(and(
        eq(inAppNotifications.userId, userId),
        eq(inAppNotifications.read, false)
      ));
  },

  async deleteInAppNotification(id: string, userId: string): Promise<void> {
    await db.delete(inAppNotifications)
      .where(and(eq(inAppNotifications.id, id), eq(inAppNotifications.userId, userId)));
  },
};
