import { type ActivityEvent, activityEvents } from "@shared/schema";
import { db } from "../db";
import { eq, desc } from "drizzle-orm";
import { randomUUID } from "crypto";

export const activityEventsStore = {
  async createActivityEvent(event: {
    type: string;
    actorUserId: string;
    targetUserId: string;
    relatedUserId?: string;
    message?: string;
  }): Promise<ActivityEvent> {
    const id = randomUUID();
    const [activityEvent] = await db.insert(activityEvents).values({
      id,
      type: event.type,
      actorUserId: event.actorUserId,
      targetUserId: event.targetUserId,
      relatedUserId: event.relatedUserId || null,
      message: event.message || null,
      seen: false,
    }).returning();
    return activityEvent;
  },

  async getActivityEventsForUser(userId: string, limit: number = 20): Promise<ActivityEvent[]> {
    return db.select().from(activityEvents)
      .where(eq(activityEvents.targetUserId, userId))
      .orderBy(desc(activityEvents.createdAt))
      .limit(limit);
  },
};
