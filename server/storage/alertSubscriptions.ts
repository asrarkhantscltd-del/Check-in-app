import { type AlertSubscription, type InsertAlertSubscription, alertSubscriptions, personalConnections } from "@shared/schema";
import { db } from "../db";
import { eq, or, and } from "drizzle-orm";
import { randomUUID } from "crypto";

// Moved out of DatabaseStorage in storage.ts, unchanged logic. Kept as object-literal
// method shorthand (not standalone functions) so `this` still resolves to the full
// composed `storage` singleton once spread into it in storage/index.ts — several of
// these methods call sibling methods via `this.*`, exactly as they did as class methods.
export const alertSubscriptionsStore = {
  async getAlertSubscriptionsByTarget(targetUserId: string): Promise<AlertSubscription[]> {
    return db.select().from(alertSubscriptions)
      .where(and(
        eq(alertSubscriptions.targetUserId, targetUserId),
        eq(alertSubscriptions.active, true)
      ));
  },

  async getAlertSubscriptionsBySubscriber(subscriberUserId: string): Promise<AlertSubscription[]> {
    return db.select().from(alertSubscriptions)
      .where(eq(alertSubscriptions.subscriberUserId, subscriberUserId));
  },

  async ensureAlertSubscriptionsForUser(userId: string): Promise<AlertSubscription[]> {
    // Get all accepted connections for this user
    const connections = await db.select().from(personalConnections)
      .where(and(
        or(
          eq(personalConnections.userAId, userId),
          eq(personalConnections.userBId, userId)
        ),
        eq(personalConnections.status, "ACCEPTED")
      ));

    // Get existing subscriptions for this user
    const existingSubs = await this.getAlertSubscriptionsBySubscriber(userId);
    const existingTargetIds = new Set(existingSubs.map(s => s.targetUserId));

    // Create missing subscriptions (default to active=true)
    for (const conn of connections) {
      const targetId = conn.userAId === userId ? conn.userBId : conn.userAId;
      if (!existingTargetIds.has(targetId)) {
        await this.createAlertSubscription({
          subscriberUserId: userId,
          targetUserId: targetId,
          channel: "SMS",
          active: true,
        });
      }
    }

    // Return all subscriptions (including newly created ones)
    return this.getAlertSubscriptionsBySubscriber(userId);
  },

  async createAlertSubscription(insertSub: InsertAlertSubscription): Promise<AlertSubscription> {
    // Check if subscription already exists (idempotent)
    const [existing] = await db.select().from(alertSubscriptions)
      .where(and(
        eq(alertSubscriptions.subscriberUserId, insertSub.subscriberUserId),
        eq(alertSubscriptions.targetUserId, insertSub.targetUserId)
      ));

    if (existing) {
      // Update to active if it exists
      const [updated] = await db.update(alertSubscriptions)
        .set({ active: insertSub.active ?? true })
        .where(eq(alertSubscriptions.id, existing.id))
        .returning();
      return updated || existing;
    }

    const id = randomUUID();
    const [sub] = await db.insert(alertSubscriptions).values({
      id,
      ...insertSub,
      active: insertSub.active ?? true,
      channel: insertSub.channel || "SMS",
      createdAt: new Date(),
    }).returning();
    return sub;
  },

  // Scoped to the subscriber: turning an alert off is safety-critical, so it
  // must only ever be possible for the person who receives it.
  async toggleAlertSubscription(id: string, subscriberUserId: string, active: boolean): Promise<AlertSubscription | undefined> {
    const [sub] = await db.update(alertSubscriptions)
      .set({ active })
      .where(and(
        eq(alertSubscriptions.id, id),
        eq(alertSubscriptions.subscriberUserId, subscriberUserId),
      ))
      .returning();
    return sub || undefined;
  },

  async setAlertSubscriptionActive(subscriberId: string, targetUserId: string, active: boolean): Promise<AlertSubscription | undefined> {
    // First try to update existing subscription
    const [existing] = await db.select().from(alertSubscriptions)
      .where(and(
        eq(alertSubscriptions.subscriberUserId, subscriberId),
        eq(alertSubscriptions.targetUserId, targetUserId)
      ));

    if (existing) {
      const [updated] = await db.update(alertSubscriptions)
        .set({ active })
        .where(eq(alertSubscriptions.id, existing.id))
        .returning();
      return updated || undefined;
    }

    // If no existing subscription, create one with the specified active state
    const sub = await this.createAlertSubscription({
      subscriberUserId: subscriberId,
      targetUserId: targetUserId,
      channel: "SMS",
      active: active,
    });
    return sub;
  },
};
