import { type Subscription, subscriptions } from "@shared/schema";
import { db } from "../db";
import { eq, or, desc } from "drizzle-orm";
import { randomUUID } from "crypto";

// A user can end up with more than one subscription row (e.g. a leftover
// trial row plus a Stripe-created one). Pick the primary one deterministically
// so the status can never flip between rows after a deploy: prefer the highest
// access status (a paid ACTIVE sub must never be masked by a stray TRIALING
// row), then a Stripe-linked row, then the most recently created. Shared with
// server/storage/billingSubscriptionsV2.ts, which reads the same table.
export function pickPrimarySubscription(subs: Subscription[]): Subscription | undefined {
  if (subs.length <= 1) return subs[0];
  const rank: Record<string, number> = { ACTIVE: 5, PAST_DUE: 4, TRIALING: 3, CANCELLED: 2, EXPIRED: 1 };
  return [...subs].sort((a, b) => {
    const byStatus = (rank[b.status] ?? 0) - (rank[a.status] ?? 0);
    if (byStatus !== 0) return byStatus;
    const byStripe = (b.stripeSubscriptionId ? 1 : 0) - (a.stripeSubscriptionId ? 1 : 0);
    if (byStripe !== 0) return byStripe;
    return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
  })[0];
}

export const legacySubscriptionsStore = {
  async getSubscriptionByUser(userId: string): Promise<Subscription | undefined> {
    // Match on either the legacy userId or the current beneficiaryUserId so no
    // row is missed, then choose the primary one deterministically.
    const subs = await db.select().from(subscriptions)
      .where(or(eq(subscriptions.userId, userId), eq(subscriptions.beneficiaryUserId, userId)));
    return pickPrimarySubscription(subs);
  },

  async createSubscription(userId: string, options?: {
    sponsorId?: string;
    plan?: string;
    status?: string;
    stripeSubscriptionId?: string;
    stripeCustomerId?: string;
  }): Promise<Subscription> {
    const existing = await this.getSubscriptionByUser(userId);
    if (existing) {
      console.log(`[SUBSCRIPTION] Duplicate prevented - user ${userId} already has subscription ${existing.id} (status: ${existing.status})`);
      return existing;
    }

    const id = randomUUID();
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 14);

    // For sponsored users (family plan members), link to sponsor
    const isSponsoredByFamily = options?.sponsorId;
    const payerId = isSponsoredByFamily ? options.sponsorId! : userId;
    const payerType = isSponsoredByFamily ? "SPONSOR" : "SELF";

    const [sub] = await db.insert(subscriptions).values({
      id,
      userId,
      beneficiaryUserId: userId,
      payerId,
      payerUserId: payerId,
      payerType,
      plan: options?.plan || "ANNUAL_20",
      status: options?.status || "TRIALING",
      trialEndAt: trialEnd,
      stripeSubscriptionId: options?.stripeSubscriptionId || null,
      stripeCustomerId: options?.stripeCustomerId || null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();
    return sub;
  },

  async updateSubscriptionStatus(userId: string, status: string): Promise<Subscription | undefined> {
    // Update the user's primary subscription by its id (same row the read side
    // returns), so the write can't silently miss a row whose id lives in
    // beneficiaryUserId rather than the legacy userId column.
    const target = await this.getSubscriptionByUser(userId);
    if (!target) return undefined;
    const [sub] = await db.update(subscriptions)
      .set({ status, updatedAt: new Date() })
      .where(eq(subscriptions.id, target.id))
      .returning();
    return sub || undefined;
  },

  async updateSubscriptionByUser(userId: string, updates: Partial<Subscription>): Promise<Subscription | undefined> {
    const target = await this.getSubscriptionByUser(userId);
    if (!target) return undefined;
    const [sub] = await db.update(subscriptions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(subscriptions.id, target.id))
      .returning();
    return sub || undefined;
  },

  async getAllSubscriptions(): Promise<Subscription[]> {
    return db.select().from(subscriptions).orderBy(desc(subscriptions.createdAt));
  },
};
