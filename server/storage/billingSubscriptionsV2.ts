import { type Subscription, type InsertSubscription, subscriptions } from "@shared/schema";
import { db } from "../db";
import { eq, and, or, inArray, ne, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { pickPrimarySubscription } from "./legacySubscriptions";

export const billingSubscriptionsV2Store = {
  async getSubscriptionByUserId(userId: string): Promise<Subscription | undefined> {
    const subs = await db.select().from(subscriptions)
      .where(or(eq(subscriptions.userId, userId), eq(subscriptions.beneficiaryUserId, userId)));
    return pickPrimarySubscription(subs);
  },

  async getSubscriptionByStripeId(stripeSubscriptionId: string): Promise<Subscription | undefined> {
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId));
    return sub || undefined;
  },

  async getSubscriptionByRevenueCatUserId(appUserId: string): Promise<Subscription | undefined> {
    const [sub] = await db.select().from(subscriptions)
      .where(eq(subscriptions.revenuecatUserId, appUserId));
    return sub || undefined;
  },

  // Rows we believe are live and that the stores are the source of truth for,
  // least-recently-checked first so a capped batch works its way round everyone.
  // Sponsored rows are excluded: they mirror their payer, who is checked here.
  async getSubscriptionsForEntitlementCheck(limit: number): Promise<Subscription[]> {
    return db.select().from(subscriptions)
      .where(and(
        inArray(subscriptions.status, ["ACTIVE", "TRIALING", "PAST_DUE"]),
        eq(subscriptions.payerType, "SELF"),
        inArray(subscriptions.store, ["APP_STORE", "PLAY_STORE"]),
      ))
      .orderBy(sql`${subscriptions.updatedAt} ASC NULLS FIRST`)
      .limit(limit);
  },

  async getSubscriptionsByPayerId(payerId: string): Promise<Subscription[]> {
    return db.select().from(subscriptions).where(
      and(
        eq(subscriptions.payerId, payerId),
        ne(subscriptions.userId, payerId) // Exclude the payer's own subscription
      )
    );
  },

  async createBillingSubscription(subscription: InsertSubscription): Promise<Subscription> {
    if (subscription.userId) {
      const existing = await this.getSubscriptionByUserId(subscription.userId);
      if (existing) {
        console.log(`[SUBSCRIPTION] Duplicate billing subscription prevented - user ${subscription.userId} already has subscription ${existing.id}`);
        return existing;
      }
    }
    const id = randomUUID();
    const now = new Date();
    const [created] = await db.insert(subscriptions).values({
      id,
      ...subscription,
      createdAt: now,
      updatedAt: now,
    }).returning();
    return created;
  },

  async updateBillingSubscription(id: string, updates: Partial<Subscription>): Promise<Subscription | undefined> {
    const [updated] = await db.update(subscriptions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(subscriptions.id, id))
      .returning();
    return updated || undefined;
  },
};
