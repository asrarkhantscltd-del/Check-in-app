import { type NotificationDelivery, type InsertNotificationDelivery, notificationDeliveries } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

export const notificationDeliveriesStore = {
  async createNotificationDelivery(delivery: InsertNotificationDelivery): Promise<NotificationDelivery> {
    const id = randomUUID();
    const [created] = await db.insert(notificationDeliveries).values({
      id,
      ...delivery,
    }).returning();
    return created;
  },

  async updateNotificationDeliveryStatus(id: string, status: string, errorMessage?: string): Promise<NotificationDelivery | undefined> {
    const updates: Partial<NotificationDelivery> = { status };
    if (status === "SENT") {
      updates.sentAt = new Date();
    } else if (status === "FAILED") {
      updates.errorMessage = errorMessage || null;
    }

    const [updated] = await db.update(notificationDeliveries)
      .set(updates)
      .where(eq(notificationDeliveries.id, id))
      .returning();
    return updated || undefined;
  },

  async getDeliveriesForEvent(eventId: string): Promise<NotificationDelivery[]> {
    return db.select().from(notificationDeliveries)
      .where(eq(notificationDeliveries.eventId, eventId))
      .orderBy(notificationDeliveries.createdAt);
  },
};
