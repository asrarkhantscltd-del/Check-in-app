import { type NotificationEvent, type InsertNotificationEvent, notificationEvents } from "@shared/schema";
import { db } from "../db";
import { eq, and, or, lt, sql } from "drizzle-orm";
import { randomUUID } from "crypto";

export const notificationEventsStore = {
  async createNotificationEvent(event: InsertNotificationEvent): Promise<NotificationEvent> {
    const id = randomUUID();
    const [created] = await db.insert(notificationEvents).values({
      id,
      ...event,
    }).returning();
    return created;
  },

  async getNotificationEventByDedupeKey(dedupeKey: string): Promise<NotificationEvent | undefined> {
    const [event] = await db.select().from(notificationEvents)
      .where(eq(notificationEvents.dedupeKey, dedupeKey));
    return event || undefined;
  },

  async getPendingNotificationEvents(): Promise<NotificationEvent[]> {
    return db.select().from(notificationEvents)
      .where(and(
        eq(notificationEvents.status, "PENDING"),
        sql`${notificationEvents.scheduledFor} IS NULL OR ${notificationEvents.scheduledFor} <= NOW()`
      ))
      .orderBy(notificationEvents.triggeredAt);
  },

  async getScheduledNotificationEvents(beforeTime: Date): Promise<NotificationEvent[]> {
    return db.select().from(notificationEvents)
      .where(and(
        eq(notificationEvents.status, "SCHEDULED"),
        lt(notificationEvents.scheduledFor, beforeTime)
      ))
      .orderBy(notificationEvents.scheduledFor);
  },

  async updateNotificationEventStatus(id: string, status: string, processedAt?: Date): Promise<NotificationEvent | undefined> {
    const [updated] = await db.update(notificationEvents)
      .set({ status, processedAt: processedAt || null })
      .where(eq(notificationEvents.id, id))
      .returning();
    return updated || undefined;
  },

  async cancelNotificationEventsForUser(userId: string, alertType: string): Promise<void> {
    await db.update(notificationEvents)
      .set({ status: "CANCELLED", processedAt: new Date() })
      .where(and(
        eq(notificationEvents.subjectUserId, userId),
        eq(notificationEvents.alertType, alertType),
        or(eq(notificationEvents.status, "PENDING"), eq(notificationEvents.status, "SCHEDULED"))
      ));
  },
};
