import express from "express";
import { storage } from "../storage";
import { requireAuth } from "../auth";
import { estimateRevenue } from "../pricing";
import { freeFamilySlot } from "../lib/family";
import {
  stripe,
  getOrCreateStripeCustomer,
  hasPaymentMethod,
  createSetupSession,
  createSubscriptionCheckoutSession,
  createSponsoredSubscription,
  TRIAL_DAYS,
  getPlanDescription,
} from "../stripe";

const router = express.Router();

router.get("/api/subscription", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const subscription = await storage.getSubscriptionByUser(userId);
    res.json(subscription || null);
  } catch (error) {
    console.error("Get subscription error:", error);
    res.status(500).json({ error: "Failed to get subscription" });
  }
});

// Stripe checkout endpoints
router.post("/api/stripe/create-checkout-session", async (req, res) => {
  try {
    const { stripe } = await import("../stripe");
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    if (!stripe) {
      return res.status(500).json({ error: "Payment system not configured" });
    }

    const { priceType } = req.body; // 'monthly' or 'yearly'

    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const existingSub = await storage.getSubscriptionByUser(userId);
    if (existingSub && (existingSub.status === "ACTIVE" || existingSub.status === "TRIALING")) {
      return res.status(400).json({ error: "You already have an active subscription" });
    }

    // Get the base URL for redirects
    const baseUrl = process.env.APP_URL || `https://${req.get('host')}`;

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'gbp',
            product_data: {
              name: priceType === 'yearly' ? 'Check-In Yearly' : 'Check-In Monthly',
              description: 'Wellbeing check-in service',
            },
            unit_amount: priceType === 'yearly' ? 2000 : 200, // £20 or £2 in pence
            recurring: {
              interval: priceType === 'yearly' ? 'year' : 'month',
            },
          },
          quantity: 1,
        },
      ],
      subscription_data: {
        trial_period_days: 7,
        metadata: {
          userId: userId,
        },
      },
      customer_email: user.email || undefined,
      success_url: `${baseUrl}/check-in?payment=success`,
      cancel_url: `${baseUrl}/choose-plan?payment=cancelled`,
      metadata: {
        userId: userId,
      },
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error("Create checkout session error:", error);
    res.status(500).json({ error: "Failed to create checkout session" });
  }
});

// Stripe webhook for subscription updates (URL: /api/stripe/webhook)
router.post("/api/stripe/webhook", async (req, res) => {
  try {
    const { stripe, mapStripeStatusToDbStatus } = await import("../stripe");

    if (!stripe || !process.env.STRIPE_SECRET_KEY) {
      return res.status(503).json({ error: "Payment system not configured" });
    }

    const sig = req.headers['stripe-signature'] as string;
    if (!sig) {
      return res.status(400).json({ error: "Missing Stripe signature" });
    }

    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return res.status(503).json({ error: "Webhook secret not configured" });
    }

    let event;
    try {
      // Use raw body for signature verification (stored by express.json verify option)
      const rawBody = (req as any).rawBody;
      if (!rawBody) {
        console.error("Webhook error: Raw body not available");
        return res.status(400).send("Webhook Error: Raw body not available");
      }
      event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
    } catch (err: any) {
      console.error("Webhook signature verification failed:", err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    console.log(`[STRIPE] Received webhook event: ${event.type}, id: ${event.id}`);

    // Check for idempotency - skip if already processed
    const existingEvent = await storage.getBillingEventByStripeId(event.id);
    if (existingEvent) {
      console.log(`[STRIPE] Event ${event.id} already processed, skipping`);
      return res.json({ received: true, message: "Already processed" });
    }

    // Store billing event for idempotency
    await storage.createBillingEvent({
      stripeEventId: event.id,
      type: event.type,
      payloadJson: JSON.stringify(event.data),
      status: "PROCESSED",
    });

    // Handle the event
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as any;
        const userId = session.metadata?.userId;
        const stripeCustomerId = session.customer;
        const stripeSubscriptionId = session.subscription;

        console.log(`[STRIPE] Checkout completed for user ${userId}, subscription: ${stripeSubscriptionId}, customer: ${stripeCustomerId}`);

        if (userId) {
          // Save Stripe customer ID on the user record for future lookups
          if (stripeCustomerId) {
            try {
              await storage.updateUserStripeCustomerId(userId, stripeCustomerId);
              console.log(`[STRIPE] Saved stripe customer ID ${stripeCustomerId} on user ${userId}`);
            } catch (err) {
              console.error(`[STRIPE] Failed to save stripe customer ID on user:`, err);
            }
          }

          // Check if subscription exists, create if not
          const existingSub = await storage.getSubscriptionByUser(userId);
          if (existingSub) {
            // Update existing subscription with Stripe IDs and status
            await storage.updateBillingSubscription(existingSub.id, {
              status: "TRIALING",
              stripeSubscriptionId: stripeSubscriptionId || undefined,
              stripeCustomerId: stripeCustomerId || undefined,
            });
            console.log(`[STRIPE] Updated existing subscription for user ${userId}, stripeSubId: ${stripeSubscriptionId}`);
          } else {
            // Determine plan from session metadata or line items
            const plan = session.metadata?.plan || "INDIVIDUAL";
            await storage.createSubscription(userId, {
              status: "TRIALING",
              plan,
              stripeSubscriptionId: stripeSubscriptionId || undefined,
              stripeCustomerId: stripeCustomerId || undefined,
            });
            console.log(`[STRIPE] Created new subscription for user ${userId}, plan: ${plan}, stripeSubId: ${stripeSubscriptionId}`);
          }
        }

        // Increment discount code usage if a promotion was applied
        // Try multiple paths since Stripe may structure discount data differently
        let discountTracked = false;
        if (session.total_details?.breakdown?.discounts?.length > 0) {
          for (const discount of session.total_details.breakdown.discounts) {
            const promotionCodeId = discount.discount?.promotion_code;
            if (promotionCodeId) {
              const allCodes = await storage.getAllDiscountCodes();
              const matchingCode = allCodes.find(c => c.stripePromotionCodeId === promotionCodeId);
              if (matchingCode) {
                await storage.incrementDiscountCodeUsage(matchingCode.id);
                console.log(`[STRIPE] Incremented usage for discount code ${matchingCode.code}`);
                discountTracked = true;
              }
            }
          }
        }
        // Fallback: check session.discounts array
        if (!discountTracked && session.discounts?.length > 0) {
          for (const discountRef of session.discounts) {
            const promoId = typeof discountRef === 'string' ? discountRef : discountRef?.promotion_code;
            if (promoId) {
              const allCodes = await storage.getAllDiscountCodes();
              const matchingCode = allCodes.find(c => c.stripePromotionCodeId === promoId);
              if (matchingCode) {
                await storage.incrementDiscountCodeUsage(matchingCode.id);
                console.log(`[STRIPE] Incremented usage (fallback) for discount code ${matchingCode.code}`);
                discountTracked = true;
              }
            }
          }
        }
        if (!discountTracked) {
          console.log(`[STRIPE] No discount found in checkout session to track`);
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object as any;
        const newStatus = mapStripeStatusToDbStatus(subscription.status);
        const userId = subscription.metadata?.beneficiary_user_id;
        const planType = subscription.metadata?.plan_type || "INDIVIDUAL";
        const stripeCustomerId = subscription.customer;

        console.log(`[STRIPE] Subscription event for user ${userId}, stripe status: ${subscription.status}, our status: ${newStatus}`);

        // Try to find existing subscription by Stripe ID
        let dbSub = await storage.getSubscriptionByStripeId(subscription.id);

        if (dbSub) {
          // Update existing subscription
          await storage.updateBillingSubscription(dbSub.id, {
            status: newStatus,
            trialEndAt: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
            currentPeriodEndAt: subscription.current_period_end ? new Date(subscription.current_period_end * 1000) : null,
          });
          console.log(`[STRIPE] Subscription updated for ${dbSub.userId}: ${newStatus}`);

          // Cascade status to linked family members (if this is a FAMILY plan)
          if (dbSub.plan === "FAMILY" && dbSub.userId) {
            const linkedSubs = await storage.getSubscriptionsByPayerId(dbSub.userId);
            for (const linkedSub of linkedSubs) {
              await storage.updateBillingSubscription(linkedSub.id, { status: newStatus });
              console.log(`[STRIPE] Cascaded status ${newStatus} to family member ${linkedSub.userId}`);
            }
          }
        } else if (userId && event.type === 'customer.subscription.created') {
          // Create new subscription if we have user ID and this is a creation event
          const existingUserSub = await storage.getSubscriptionByUser(userId);
          if (!existingUserSub) {
            await storage.createSubscription(userId, {
              status: newStatus,
              plan: planType,
            });
            console.log(`[STRIPE] Created new subscription for user ${userId}, status: ${newStatus}, plan: ${planType}`);
          } else {
            // Update existing subscription with Stripe ID
            await storage.updateSubscriptionStatus(userId, newStatus);
            console.log(`[STRIPE] Updated existing subscription for user ${userId} to ${newStatus}`);
          }
        } else if (!userId && stripeCustomerId) {
          // No user ID in metadata - try to find user by Stripe customer ID
          const userByCustomer = await storage.getUserByStripeCustomerId(stripeCustomerId);
          if (userByCustomer) {
            console.log(`[STRIPE] Found user ${userByCustomer.id} by Stripe customer ID ${stripeCustomerId} (metadata was missing)`);
            const existingUserSub = await storage.getSubscriptionByUser(userByCustomer.id);
            if (existingUserSub) {
              await storage.updateBillingSubscription(existingUserSub.id, {
                status: newStatus,
                stripeSubscriptionId: subscription.id,
                stripeCustomerId: stripeCustomerId,
                trialEndAt: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
                currentPeriodEndAt: subscription.current_period_end ? new Date(subscription.current_period_end * 1000) : null,
              });
              console.log(`[STRIPE] Updated subscription for user ${userByCustomer.id} via customer ID lookup: ${newStatus}`);
            } else {
              console.log(`[STRIPE] User ${userByCustomer.id} found by customer ID but has no subscription record`);
            }
          } else {
            console.log(`[STRIPE] No user ID in metadata and no user found for Stripe customer ${stripeCustomerId}, skipping`);
          }
        } else {
          console.log(`[STRIPE] No user ID in subscription metadata and no customer ID, cannot process`);
        }
        break;
      }
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as any;
        const subUserId = subscription.metadata?.userId;

        // Try to find by Stripe subscription ID first
        const dbSub = await storage.getSubscriptionByStripeId(subscription.id);
        if (dbSub) {
          await storage.updateBillingSubscription(dbSub.id, { status: "CANCELLED" });

          // Cascade cancellation to linked family members (if this is a FAMILY plan)
          if (dbSub.plan === "FAMILY" && dbSub.userId) {
            const linkedSubs = await storage.getSubscriptionsByPayerId(dbSub.userId);
            for (const linkedSub of linkedSubs) {
              await storage.updateBillingSubscription(linkedSub.id, { status: "CANCELLED" });
              console.log(`[STRIPE] Cascaded CANCELLED to family member ${linkedSub.userId}`);
            }
          }

          // Update sponsorship if applicable
          if (dbSub.payerType === "SPONSOR" && dbSub.beneficiaryUserId) {
            const sponsorships = await storage.getSponsorshipsByDependent(dbSub.beneficiaryUserId);
            for (const s of sponsorships) {
              if (s.subscriptionId === dbSub.id) {
                await storage.updateSponsorshipStatus(s.id, "CANCELLED");
              }
            }
          }
          console.log(`[STRIPE] Subscription cancelled for user ${dbSub.userId}`);
        } else if (subUserId) {
          await storage.updateSubscriptionStatus(subUserId, "EXPIRED");
          console.log(`[STRIPE] Subscription expired for user ${subUserId}`);
        }
        break;
      }
      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as any;
        if (invoice.subscription) {
          const dbSub = await storage.getSubscriptionByStripeId(invoice.subscription);
          if (dbSub) {
            await storage.updateBillingSubscription(dbSub.id, { status: "ACTIVE" });
            console.log(`[STRIPE] Payment succeeded for subscription ${dbSub.id}`);
          }
        }
        break;
      }
      case 'invoice.payment_failed': {
        const invoice = event.data.object as any;
        if (invoice.subscription) {
          const dbSub = await storage.getSubscriptionByStripeId(invoice.subscription);
          if (dbSub) {
            await storage.updateBillingSubscription(dbSub.id, { status: "PAST_DUE" });
            console.log(`[STRIPE] Payment failed for subscription ${dbSub.id}`);
          }
        }
        break;
      }
      default:
        console.log(`[STRIPE] Unhandled event type ${event.type}`);
    }

    res.json({ received: true });
  } catch (error) {
    console.error("[STRIPE] Webhook error:", error);
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

// --- RevenueCat (in-app purchases) ---------------------------------------

// Cascade a status to a payer's linked family members.
// Members mirror the payer, including the grace window. Cascading the status
// alone locked all four members out the instant a card failed, while the
// payer themselves kept working for the whole store grace period, because
// computeAccountState reads PAST_DUE against graceEndAt and members had none.
async function cascadeToFamily(payerUserId: string, status: string, graceEndAt?: Date | null) {
  const linked = await storage.getSubscriptionsByPayerId(payerUserId);
  for (const s of linked) {
    await storage.updateBillingSubscription(s.id, { status, graceEndAt: graceEndAt ?? null });
    console.log(`[REVENUECAT] Cascaded ${status} to family member ${s.userId}`);
  }
}

// True when this row's access is paid for by somebody else's Family plan. An
// existing subscriber who joins a family keeps their old store subscription
// running until it lapses, and those store events are about the purchase they
// no longer need - they must not revoke the access the payer is providing.
function isSponsoredByAnother(sub: { payerType: string; payerId: string | null }, appUserId: string) {
  return sub.payerType === "SPONSOR" && !!sub.payerId && sub.payerId !== appUserId;
}

// Upsert an active (or trialing) IAP grant for a user, then cascade if Family.
// The purchaser always pays for themselves, so an active self-purchase detaches
// a previously-sponsored user from their Family plan and frees that slot (rule 10).
async function upsertActiveGrant(opts: {
  userId: string;
  plan: "INDIVIDUAL" | "FAMILY";
  store: string;
  productId: string | null;
  status: "ACTIVE" | "TRIALING";
  expiresAt: Date | null;
  entitlement: string;
}) {
  const isTrial = opts.status === "TRIALING";
  const existing = await storage.getSubscriptionByUser(opts.userId);
  const priorSponsorId =
    existing && existing.payerType === "SPONSOR" && existing.payerId && existing.payerId !== opts.userId
      ? existing.payerId
      : null;

  const updates: Partial<import("@shared/schema").Subscription> = {
    status: opts.status,
    plan: opts.plan,
    store: opts.store,
    productId: opts.productId,
    entitlement: opts.entitlement,
    revenuecatUserId: opts.userId,
    currentPeriodEndAt: opts.expiresAt,
    trialEndAt: isTrial ? opts.expiresAt : null,
    graceEndAt: null,
    // The buyer now pays for themselves.
    payerType: "SELF",
    payerId: opts.userId,
    payerUserId: opts.userId,
  };
  if (existing) {
    await storage.updateBillingSubscription(existing.id, updates);
  } else {
    await storage.createBillingSubscription({
      userId: opts.userId,
      beneficiaryUserId: opts.userId,
      ...updates,
    } as any);
  }

  // Rule 10: a linked member bought their own plan — free the sponsor's slot.
  if (priorSponsorId) {
    await freeFamilySlot(priorSponsorId, opts.userId);
    console.log(`[REVENUECAT] Detached ${opts.userId} from ${priorSponsorId}'s Family plan (self-purchase)`);
  }

  if (opts.plan === "FAMILY") {
    await cascadeToFamily(opts.userId, opts.status);
  } else {
    // Payer is no longer on Family (e.g. downgraded Family -> Individual): any
    // members they were covering lose their sponsored access and their slots
    // free. A brand-new Individual buyer simply has no members, so this no-ops.
    const members = await storage.getSubscriptionsByPayerId(opts.userId);
    for (const m of members) {
      await storage.updateBillingSubscription(m.id, { status: "EXPIRED" });
      if (m.userId) await freeFamilySlot(opts.userId, m.userId);
      console.log(`[REVENUECAT] Ended sponsored access for ${m.userId}: payer no longer on Family`);
    }
  }
}

// RevenueCat webhook. Authenticated by a shared secret in the Authorization
// header (set in the RevenueCat dashboard), NOT by our user session.
router.post("/api/revenuecat/webhook", async (req, res) => {
  try {
    const rc = await import("../revenuecat");

    if (!rc.verifyWebhookAuth(req.headers["authorization"] as string | undefined)) {
      console.warn("[REVENUECAT] Rejected webhook with bad Authorization header");
      return res.status(401).json({ error: "Unauthorized" });
    }

    const event = (req.body as import("../revenuecat").RevenueCatEventBody)?.event;
    if (!event || !event.id || !event.app_user_id || !event.type) {
      return res.status(400).json({ error: "Malformed event" });
    }

    // Idempotency.
    const seen = await storage.getRevenuecatEventById(event.id);
    if (seen) {
      return res.json({ received: true, message: "Already processed" });
    }
    await storage.createRevenuecatEvent({
      eventId: event.id,
      type: event.type,
      appUserId: event.app_user_id,
      payloadJson: JSON.stringify(event),
      status: "PROCESSED",
    });

    console.log(`[REVENUECAT] Event ${event.type} for ${event.app_user_id} (${event.environment || "?"})`);

    const appUserId = event.app_user_id;
    if (appUserId.startsWith("$RCAnonymousID")) {
      // Purchase made before the user logged in; a SUBSCRIBER_ALIAS/TRANSFER
      // event will follow with the real id, or the client sync will pick it up.
      return res.json({ received: true, message: "Anonymous user ignored" });
    }

    const user = await storage.getUser(appUserId);
    if (!user) {
      console.warn(`[REVENUECAT] No user for app_user_id ${appUserId}`);
      return res.json({ received: true, message: "Unknown user" });
    }

    const plan = rc.planForProduct(event.product_id);
    const store = rc.normaliseStore(event.store);
    const expiresAt = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null;

    switch (event.type) {
      case "INITIAL_PURCHASE":
      case "RENEWAL":
      case "UNCANCELLATION":
      case "PRODUCT_CHANGE":
      case "NON_RENEWING_PURCHASE": {
        await upsertActiveGrant({
          userId: appUserId,
          plan,
          store,
          productId: event.product_id || null,
          status: rc.statusForActiveGrant(event),
          expiresAt,
          entitlement: rc.REVENUECAT_ENTITLEMENT,
        });
        break;
      }
      case "BILLING_ISSUE": {
        const existing = await storage.getSubscriptionByUser(appUserId);
        if (existing && isSponsoredByAnother(existing, appUserId)) {
          console.log(`[REVENUECAT] Ignoring ${event.type} for ${appUserId}: covered by ${existing.payerId}'s Family plan`);
          break;
        }
        if (existing) {
          const graceEnd = event.grace_period_expiration_at_ms
            ? new Date(event.grace_period_expiration_at_ms)
            : expiresAt;
          await storage.updateBillingSubscription(existing.id, {
            status: "PAST_DUE",
            graceEndAt: graceEnd,
          });
          if (existing.plan === "FAMILY") await cascadeToFamily(appUserId, "PAST_DUE", graceEnd);
        }
        break;
      }
      case "CANCELLATION": {
        // A plain cancellation just turns auto-renew off; the user keeps access
        // until the period ends (rule 8). Only a refund revokes immediately (rule 13).
        if (rc.isRefund(event)) {
          const existing = await storage.getSubscriptionByUser(appUserId);
          if (existing && isSponsoredByAnother(existing, appUserId)) {
            console.log(`[REVENUECAT] Ignoring refund for ${appUserId}: covered by ${existing.payerId}'s Family plan`);
          } else if (existing) {
            await storage.updateBillingSubscription(existing.id, { status: "EXPIRED" });
            if (existing.plan === "FAMILY") await cascadeToFamily(appUserId, "EXPIRED");
          }
        } else {
          console.log(`[REVENUECAT] Auto-renew off for ${appUserId}; access retained until expiry`);
        }
        break;
      }
      case "REFUND":
      case "EXPIRATION": {
        const existing = await storage.getSubscriptionByUser(appUserId);
        if (existing && isSponsoredByAnother(existing, appUserId)) {
          console.log(`[REVENUECAT] Ignoring ${event.type} for ${appUserId}: covered by ${existing.payerId}'s Family plan`);
          break;
        }
        if (existing) {
          await storage.updateBillingSubscription(existing.id, { status: "EXPIRED" });
          if (existing.plan === "FAMILY") await cascadeToFamily(appUserId, "EXPIRED");
        }
        break;
      }
      default:
        console.log(`[REVENUECAT] No-op event type ${event.type}`);
    }

    res.json({ received: true });
  } catch (error) {
    console.error("[REVENUECAT] Webhook error:", error);
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

// Client calls this right after a purchase/restore. We verify the entitlement
// server-side against RevenueCat (never trusting the client) and unlock
// immediately rather than waiting for the webhook.
router.post("/api/revenuecat/sync", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });

    const rc = await import("../revenuecat");
    const ent = await rc.getSubscriberEntitlement(userId);
    if (!ent) return res.status(502).json({ error: "Could not verify with RevenueCat" });

    if (ent.active) {
      const plan = rc.planForProduct(ent.productId);
      const p = (ent.periodType || "").toLowerCase();
      const status = p === "trial" || p === "intro" ? "TRIALING" : "ACTIVE";
      await upsertActiveGrant({
        userId,
        plan,
        store: ent.store || "APP_STORE",
        productId: ent.productId,
        status,
        expiresAt: ent.expiresAt,
        entitlement: rc.REVENUECAT_ENTITLEMENT,
      });
    } else {
      // The store says there is no entitlement. This used to be ignored
      // entirely, so a row that missed its expiry webhook stayed live for
      // good. Someone else's Family plan is left alone: this call is about
      // the caller's own purchase, not the access they were given.
      const existing = await storage.getSubscriptionByUser(userId);
      if (
        existing &&
        !isSponsoredByAnother(existing, userId) &&
        (existing.store === "APP_STORE" || existing.store === "PLAY_STORE") &&
        ["ACTIVE", "TRIALING", "PAST_DUE"].includes(existing.status)
      ) {
        await storage.updateBillingSubscription(existing.id, { status: "EXPIRED" });
        if (existing.plan === "FAMILY") await cascadeToFamily(userId, "EXPIRED");
        console.log(`[REVENUECAT] Sync expired ${userId}: no active entitlement at the store`);
      }
    }

    const subscription = await storage.getSubscriptionByUser(userId);
    res.json({
      entitled: ent.active,
      subscription: subscription
        ? { status: subscription.status, plan: subscription.plan }
        : null,
    });
  } catch (error) {
    console.error("[REVENUECAT] Sync error:", error);
    res.status(500).json({ error: "Sync failed" });
  }
});

// Validate a discount code (any authenticated user)
router.post("/api/billing/validate-discount", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ error: "Discount code is required" });
    }

    const discountCode = await storage.getDiscountCodeByCode(code);
    if (!discountCode) {
      return res.status(404).json({ error: "Invalid discount code", valid: false });
    }

    // Check if code is active
    if (!discountCode.isActive) {
      return res.status(400).json({ error: "This discount code is no longer active", valid: false });
    }

    // Check if code has reached max uses
    if (discountCode.maxUses && discountCode.usedCount >= discountCode.maxUses) {
      return res.status(400).json({ error: "This discount code has reached its usage limit", valid: false });
    }

    // Check if code is within valid date range
    const now = new Date();
    if (discountCode.validFrom && new Date(discountCode.validFrom) > now) {
      return res.status(400).json({ error: "This discount code is not yet valid", valid: false });
    }
    if (discountCode.validUntil && new Date(discountCode.validUntil) < now) {
      return res.status(400).json({ error: "This discount code has expired", valid: false });
    }

    res.json({
      valid: true,
      percentOff: discountCode.percentOff,
      code: discountCode.code,
      stripePromotionCodeId: discountCode.stripePromotionCodeId,
    });
  } catch (error) {
    console.error("Validate discount code error:", error);
    res.status(500).json({ error: "Failed to validate discount code" });
  }
});

// ==================== BILLING API ENDPOINTS ====================

// Helper to check if Stripe is configured
const isStripeConfigured = () => {
  return !!process.env.STRIPE_SECRET_KEY && !!stripe;
};

// Sponsor billing setup - create setup session for payment method
router.post("/api/billing/sponsor/setup-session", async (req, res) => {
  try {
    if (!isStripeConfigured()) {
      return res.status(503).json({ error: "Billing is not configured. Please contact support." });
    }

    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // Get or create Stripe customer
    const customerId = await getOrCreateStripeCustomer(
      user.stripeCustomerId,
      user.email,
      `${user.firstName} ${user.lastName}`,
      userId
    );

    if (!customerId) {
      return res.status(500).json({ error: "Failed to create Stripe customer" });
    }

    // Update user with Stripe customer ID if needed
    if (!user.stripeCustomerId) {
      await storage.updateUserStripeCustomerId(userId, customerId);
    }

    const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
    const session = await createSetupSession(
      customerId,
      `${baseUrl}/invite?billing_setup=success`,
      `${baseUrl}/invite?billing_setup=cancelled`
    );

    if (!session) {
      return res.status(500).json({ error: "Failed to create setup session" });
    }

    res.json({ checkout_url: session.url });
  } catch (error) {
    console.error("[BILLING] Sponsor setup session error:", error);
    res.status(500).json({ error: "Failed to create billing setup session" });
  }
});

// Check if sponsor has payment method on file
router.get("/api/billing/sponsor/has-payment-method", async (req, res) => {
  try {
    if (!isStripeConfigured()) {
      return res.json({ hasPaymentMethod: false });
    }

    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const user = await storage.getUser(userId);
    if (!user?.stripeCustomerId) {
      return res.json({ hasPaymentMethod: false });
    }

    const hasMethod = await hasPaymentMethod(user.stripeCustomerId);
    res.json({ hasPaymentMethod: hasMethod });
  } catch (error) {
    console.error("[BILLING] Check payment method error:", error);
    res.status(500).json({ error: "Failed to check payment method" });
  }
});

// Self-paid checkout session
router.post("/api/billing/self/checkout-session", async (req, res) => {
  console.log("[BILLING] Checkout session request received");
  try {
    if (!isStripeConfigured()) {
      console.log("[BILLING] Stripe not configured");
      return res.status(503).json({ error: "Billing is not configured. Please contact support." });
    }

    const userId = req.userId;
    if (!userId) {
      console.log("[BILLING] No user ID provided");
      return res.status(401).json({ error: "Authentication required" });
    }

    const { plan, discountCode } = req.body;
    console.log(`[BILLING] Creating checkout for user ${userId}, plan: ${plan}, discountCode: ${discountCode || 'none'}`);
    const validPlans = ["INDIVIDUAL", "FAMILY", "MONTHLY_2", "ANNUAL_20"];
    if (!validPlans.includes(plan)) {
      console.log(`[BILLING] Invalid plan: ${plan}`);
      return res.status(400).json({ error: "Invalid plan. Must be INDIVIDUAL or FAMILY" });
    }

    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const existingSubCheck = await storage.getSubscriptionByUser(userId);
    if (existingSubCheck && (existingSubCheck.status === "ACTIVE" || existingSubCheck.status === "TRIALING")) {
      console.log(`[BILLING] User ${userId} already has active subscription ${existingSubCheck.id}, blocking duplicate checkout`);
      return res.status(400).json({ error: "You already have an active subscription" });
    }

    // Validate and get promotion code ID if discount code provided
    let promotionCodeId: string | undefined;
    let discountCodeId: string | undefined;
    if (discountCode) {
      console.log(`[BILLING] Looking up discount code: ${discountCode}`);
      const discountCodeRecord = await storage.getDiscountCodeByCode(discountCode);
      console.log(`[BILLING] Discount code record:`, discountCodeRecord ? {
        code: discountCodeRecord.code,
        stripePromotionCodeId: discountCodeRecord.stripePromotionCodeId,
        isActive: discountCodeRecord.isActive
      } : 'not found');
      if (discountCodeRecord && discountCodeRecord.isActive) {
        // Check usage limits
        if (discountCodeRecord.maxUses && discountCodeRecord.usedCount >= discountCodeRecord.maxUses) {
          return res.status(400).json({ error: "This discount code has reached its usage limit" });
        }
        // Check date validity
        const now = new Date();
        if (discountCodeRecord.validFrom && new Date(discountCodeRecord.validFrom) > now) {
          return res.status(400).json({ error: "This discount code is not yet valid" });
        }
        if (discountCodeRecord.validUntil && new Date(discountCodeRecord.validUntil) < now) {
          return res.status(400).json({ error: "This discount code has expired" });
        }

        // If Stripe promotion code doesn't exist, create it on the fly
        if (!discountCodeRecord.stripePromotionCodeId) {
          console.log(`[BILLING] No Stripe promotion code found, creating one for ${discountCode}`);
          try {
            const { stripe } = await import("../stripe");
            if (stripe) {
              const coupon = await stripe.coupons.create({
                percent_off: discountCodeRecord.percentOff,
                duration: 'forever',
                metadata: { code: discountCodeRecord.code }
              });

              // Create promotion code using new API format
              const promoParams: any = {
                promotion: {
                  type: 'coupon',
                  coupon: coupon.id
                },
                code: discountCodeRecord.code,
                active: true,
              };
              if (discountCodeRecord.maxUses) {
                promoParams.max_redemptions = discountCodeRecord.maxUses;
              }
              if (discountCodeRecord.validUntil) {
                promoParams.expires_at = Math.floor(new Date(discountCodeRecord.validUntil).getTime() / 1000);
              }
              const promoCode = await stripe.promotionCodes.create(promoParams);

              // Update the discount code record with Stripe IDs
              await storage.updateDiscountCode(discountCodeRecord.id, {
                stripeCouponId: coupon.id,
                stripePromotionCodeId: promoCode.id
              });

              promotionCodeId = promoCode.id;
              console.log(`[BILLING] Created Stripe promotion code ${promoCode.id} for ${discountCode}`);
            }
          } catch (stripeError) {
            console.error("[BILLING] Failed to create Stripe coupon on the fly:", stripeError);
          }
        } else {
          promotionCodeId = discountCodeRecord.stripePromotionCodeId;

          // Verify existing coupon has duration 'forever' - fix if it's 'once'
          if (discountCodeRecord.stripeCouponId) {
            try {
              const { stripe } = await import("../stripe");
              if (stripe) {
                const existingCoupon = await stripe.coupons.retrieve(discountCodeRecord.stripeCouponId);
                if (existingCoupon.duration !== 'forever') {
                  console.log(`[BILLING] WARNING: Coupon ${discountCodeRecord.stripeCouponId} has duration '${existingCoupon.duration}', recreating as 'forever'`);
                  const newCoupon = await stripe.coupons.create({
                    percent_off: discountCodeRecord.percentOff,
                    duration: 'forever',
                    metadata: { code: discountCodeRecord.code }
                  });
                  const newPromo = await stripe.promotionCodes.create({
                    coupon: newCoupon.id,
                    code: discountCodeRecord.code + '_V2',
                    active: true,
                  } as any);
                  await storage.updateDiscountCode(discountCodeRecord.id, {
                    stripeCouponId: newCoupon.id,
                    stripePromotionCodeId: newPromo.id,
                  });
                  promotionCodeId = newPromo.id;
                  console.log(`[BILLING] Recreated coupon as 'forever': ${newCoupon.id}, promo: ${newPromo.id}`);
                  // Deactivate old promotion code
                  try {
                    await stripe.promotionCodes.update(discountCodeRecord.stripePromotionCodeId!, { active: false });
                  } catch (e) {
                    console.log(`[BILLING] Could not deactivate old promo code`);
                  }
                }
              }
            } catch (couponErr) {
              console.error(`[BILLING] Could not verify coupon duration:`, couponErr);
            }
          }
        }

        discountCodeId = discountCodeRecord.id;
        console.log(`[BILLING] Applying discount code ${discountCode}, promotion ID: ${promotionCodeId}`);
      }
    }

    // Get or create Stripe customer
    const customerId = await getOrCreateStripeCustomer(
      user.stripeCustomerId,
      user.email,
      `${user.firstName} ${user.lastName}`,
      userId
    );

    if (!customerId) {
      return res.status(500).json({ error: "Failed to create Stripe customer" });
    }

    // Update user with Stripe customer ID if needed
    if (!user.stripeCustomerId) {
      await storage.updateUserStripeCustomerId(userId, customerId);
    }

    const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
    const session = await createSubscriptionCheckoutSession(
      customerId,
      plan,
      userId,
      `${baseUrl}/check-in?payment=success`,
      `${baseUrl}/choose-plan?payment=cancelled`,
      promotionCodeId
    );

    if (!session) {
      console.log("[BILLING] Session creation returned null");
      return res.status(500).json({ error: "Failed to create checkout session" });
    }

    console.log(`[BILLING] Checkout session created: ${session.id}, URL: ${session.url}`);
    res.json({ checkout_url: session.url });
  } catch (error) {
    console.error("[BILLING] Self checkout session error:", error);
    res.status(500).json({ error: "Failed to create checkout session" });
  }
});

// Invite lookup during signup (get invite details by token/ID)
router.get("/api/invites/:inviteId/billing", async (req, res) => {
  try {
    const inviteId = req.params.inviteId;
    const invite = await storage.getPendingInvite(inviteId);

    if (!invite) {
      return res.status(404).json({ error: "Invite not found" });
    }

    if (invite.status !== "PENDING") {
      return res.status(400).json({ error: "Invite has already been used or expired" });
    }

    // Check if this is a sponsored invite
    const commitment = await storage.getSponsorshipCommitmentByInvite(inviteId);
    const sponsor = commitment ? await storage.getUser(commitment.sponsorUserId) : null;

    res.json({
      token: inviteId,
      target_mobile_e164: invite.targetMobileE164,
      status: invite.status,
      expires_at: invite.expiresAt,
      sponsored: !!commitment,
      sponsor_display_name: sponsor ? `${sponsor.firstName}` : null,
      plan: commitment?.plan || "ANNUAL_20",
      trial_days: TRIAL_DAYS,
    });
  } catch (error) {
    console.error("[BILLING] Invite lookup error:", error);
    res.status(500).json({ error: "Failed to lookup invite" });
  }
});

// Complete signup with billing (handles both self-paid and sponsored)
router.post("/api/signup/complete", async (req, res) => {
  try {
    if (!isStripeConfigured()) {
      return res.status(503).json({ error: "Billing is not configured. Please contact support." });
    }

    const { invite_token, first_name, last_name, email, plan } = req.body;
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // Check if user already has an active subscription
    const existingSub = await storage.getSubscriptionByUserId(userId);
    if (existingSub && (existingSub.status === "ACTIVE" || existingSub.status === "TRIALING")) {
      return res.status(400).json({
        error: "You already have an active subscription",
        payer_type: existingSub.payerType,
        status: existingSub.status,
      });
    }

    // If no invite token, this is a self-paid signup
    if (!invite_token) {
      const selectedPlan = (plan === "MONTHLY_2" || plan === "ANNUAL_20") ? plan : "ANNUAL_20";

      // Get or create Stripe customer
      const customerId = await getOrCreateStripeCustomer(
        user.stripeCustomerId,
        email || user.email,
        `${first_name || user.firstName} ${last_name || user.lastName}`,
        userId
      );

      if (!customerId) {
        return res.status(500).json({ error: "Failed to create Stripe customer" });
      }

      // Update user with email and stripe customer ID
      await storage.updateUser(userId, {
        stripeCustomerId: customerId,
        email: email || user.email,
      });

      const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
      const session = await createSubscriptionCheckoutSession(
        customerId,
        selectedPlan,
        userId,
        `${baseUrl}/home?subscription=success`,
        `${baseUrl}/home?subscription=cancelled`
      );

      return res.json({
        payer_type: "SELF",
        requires_payment: true,
        checkout_url: session?.url,
        plan_options: ["MONTHLY_2", "ANNUAL_20"],
        trial_days: TRIAL_DAYS,
      });
    }

    // This is an invite-based signup
    const invite = await storage.getPendingInvite(invite_token);
    if (!invite) {
      return res.status(404).json({ error: "Invite not found" });
    }

    if (invite.status !== "PENDING") {
      return res.status(400).json({ error: "Invite has already been used" });
    }

    // Check for sponsorship commitment
    const commitment = await storage.getSponsorshipCommitmentByInvite(invite_token);

    if (!commitment) {
      // No sponsorship - self-paid flow
      const selectedPlan = (plan === "MONTHLY_2" || plan === "ANNUAL_20") ? plan : "ANNUAL_20";

      const customerId = await getOrCreateStripeCustomer(
        user.stripeCustomerId,
        email || user.email,
        `${first_name || user.firstName} ${last_name || user.lastName}`,
        userId
      );

      if (!customerId) {
        return res.status(500).json({ error: "Failed to create Stripe customer" });
      }

      await storage.updateUser(userId, {
        stripeCustomerId: customerId,
        email: email || user.email,
      });

      const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
      const session = await createSubscriptionCheckoutSession(
        customerId,
        selectedPlan,
        userId,
        `${baseUrl}/home?subscription=success`,
        `${baseUrl}/home?subscription=cancelled`
      );

      return res.json({
        payer_type: "SELF",
        requires_payment: true,
        checkout_url: session?.url,
        plan_options: ["MONTHLY_2", "ANNUAL_20"],
        trial_days: TRIAL_DAYS,
      });
    }

    // Sponsored flow - create subscription under sponsor's customer
    const sponsor = await storage.getUser(commitment.sponsorUserId);
    if (!sponsor?.stripeCustomerId) {
      return res.status(400).json({ error: "Sponsor has no payment method on file" });
    }

    // Create Stripe subscription under sponsor's customer
    const stripeSub = await createSponsoredSubscription(
      sponsor.stripeCustomerId,
      commitment.plan as "MONTHLY_2" | "ANNUAL_20",
      sponsor.id,
      userId,
      invite_token
    );

    if (!stripeSub) {
      return res.status(500).json({ error: "Failed to create sponsored subscription" });
    }

    // Create subscription record in database
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + TRIAL_DAYS);

    const subscription = await storage.createBillingSubscription({
      userId,
      beneficiaryUserId: userId,
      payerId: sponsor.id,
      payerType: "SPONSOR",
      payerUserId: sponsor.id,
      plan: commitment.plan,
      status: "TRIALING",
      trialEndAt: trialEnd,
      stripeSubscriptionId: stripeSub.id,
      stripeCustomerId: sponsor.stripeCustomerId,
    });

    // Create sponsorship record
    await storage.createSponsorship({
      sponsorUserId: sponsor.id,
      dependentUserId: userId,
      inviteId: invite_token,
      commitmentId: commitment.id,
      subscriptionId: subscription.id,
      status: "TRIALING",
    });

    // Mark commitment as consumed
    await storage.updateSponsorshipCommitmentStatus(commitment.id, "CONSUMED");

    res.json({
      payer_type: "SPONSOR",
      requires_payment: false,
      plan: commitment.plan,
      trial_days: TRIAL_DAYS,
      message: `You're covered — ${sponsor.firstName} will pay for your subscription.`,
    });
  } catch (error) {
    console.error("[BILLING] Signup complete error:", error);
    res.status(500).json({ error: "Failed to complete signup" });
  }
});

// Get current user's subscription status
router.get("/api/billing/subscription", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const subscription = await storage.getSubscriptionByUserId(userId);
    if (!subscription) {
      return res.json({ hasSubscription: false });
    }

    let sponsorName = null;
    if (subscription.payerType === "SPONSOR" && subscription.payerUserId) {
      const sponsor = await storage.getUser(subscription.payerUserId);
      sponsorName = sponsor ? `${sponsor.firstName}` : null;
    }

    res.json({
      hasSubscription: true,
      plan: subscription.plan,
      status: subscription.status,
      payerType: subscription.payerType,
      sponsorName,
      trialEndAt: subscription.trialEndAt,
      currentPeriodEndAt: subscription.currentPeriodEndAt,
      planDescription: getPlanDescription(subscription.plan as "MONTHLY_2" | "ANNUAL_20"),
    });
  } catch (error) {
    console.error("[BILLING] Get subscription error:", error);
    res.status(500).json({ error: "Failed to get subscription" });
  }
});

export default router;
