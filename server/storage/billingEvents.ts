import { type BillingEvent, type InsertBillingEvent, type User, billingEvents, users } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

export const billingEventsStore = {
  // Billing: Events (for webhook idempotency)
  async createBillingEvent(event: InsertBillingEvent): Promise<BillingEvent> {
    const id = randomUUID();
    const [created] = await db.insert(billingEvents).values({
      id,
      ...event,
      processedAt: new Date(),
    }).returning();
    return created;
  },

  async getBillingEventByStripeId(stripeEventId: string): Promise<BillingEvent | undefined> {
    const [event] = await db.select().from(billingEvents)
      .where(eq(billingEvents.stripeEventId, stripeEventId));
    return event || undefined;
  },

  // Billing: Update user stripe customer
  async updateUserStripeCustomerId(userId: string, stripeCustomerId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ stripeCustomerId, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  },
};
