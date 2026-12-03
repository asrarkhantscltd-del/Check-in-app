import { type RevenuecatEvent, type InsertRevenuecatEvent, revenuecatEvents } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

export const revenuecatEventsStore = {
  async createRevenuecatEvent(event: InsertRevenuecatEvent): Promise<RevenuecatEvent> {
    const id = randomUUID();
    const [created] = await db.insert(revenuecatEvents).values({
      id,
      ...event,
    }).returning();
    return created;
  },

  async getRevenuecatEventById(eventId: string): Promise<RevenuecatEvent | undefined> {
    const [row] = await db.select().from(revenuecatEvents)
      .where(eq(revenuecatEvents.eventId, eventId));
    return row || undefined;
  },
};
