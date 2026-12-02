import Stripe from 'stripe';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;

if (!STRIPE_SECRET_KEY) {
  console.warn("[STRIPE] Warning: STRIPE_SECRET_KEY not configured");
}

export const stripe = STRIPE_SECRET_KEY
  ? new Stripe(STRIPE_SECRET_KEY)
  : null;

// V1 Plans: Individual (£24/year) and Family (£49.99/year for up to 5 users)
export const STRIPE_PRICES = {
  INDIVIDUAL: process.env.STRIPE_PRICE_INDIVIDUAL || "price_individual_24_gbp",
  FAMILY: process.env.STRIPE_PRICE_FAMILY || "price_family_49_gbp",
  // Legacy plans (deprecated)
  MONTHLY_2: process.env.STRIPE_PRICE_MONTHLY || "price_monthly_2_gbp",
  ANNUAL_20: process.env.STRIPE_PRICE_ANNUAL || "price_annual_20_gbp",
};

export const TRIAL_DAYS = 14;
export const FAMILY_PLAN_MAX_LINKED_USERS = 4; // Payer + up to 4 linked users

// V1 Plan types
export type V1Plan = "INDIVIDUAL" | "FAMILY";
export type LegacyPlan = "MONTHLY_2" | "ANNUAL_20";
export type BillingPlan = V1Plan | LegacyPlan;

export function getPriceId(plan: BillingPlan): string {
  return STRIPE_PRICES[plan];
}

export function getPlanAmount(plan: BillingPlan): number {
  switch (plan) {
    case "INDIVIDUAL":
      return 2400; // £24
    case "FAMILY":
      return 4999; // £49.99
    case "MONTHLY_2":
      return 200;
    case "ANNUAL_20":
      return 2000;
    default:
      return 2400;
  }
}

export function getPlanDescription(plan: BillingPlan): string {
  switch (plan) {
    case "INDIVIDUAL":
      return "£24/year";
    case "FAMILY":
      return "£49.99/year (up to 5 users)";
    case "MONTHLY_2":
      return "£2/month";
    case "ANNUAL_20":
      return "£20/year";
    default:
      return "£24/year";
  }
}

export async function createStripeCustomer(
  email: string | null,
  name: string,
  userId: string
): Promise<Stripe.Customer | null> {
  if (!stripe) {
    console.error("[STRIPE] Stripe not configured");
    return null;
  }

  try {
    const customer = await stripe.customers.create({
      email: email || undefined,
      name,
      metadata: {
        user_id: userId,
      },
    });
    console.log(`[STRIPE] Created customer ${customer.id} for user ${userId}`);
    return customer;
  } catch (error) {
    console.error("[STRIPE] Error creating customer:", error);
    throw error;
  }
}

export async function getOrCreateStripeCustomer(
  existingCustomerId: string | null,
  email: string | null,
  name: string,
  userId: string
): Promise<string | null> {
  if (!stripe) {
    return null;
  }

  if (existingCustomerId) {
    return existingCustomerId;
  }

  if (email) {
    try {
      const existing = await stripe.customers.list({ email, limit: 1 });
      if (existing.data.length > 0) {
        const found = existing.data[0];
        console.log(`[STRIPE] Found existing customer ${found.id} by email ${email} for user ${userId}`);
        if (!found.metadata?.user_id) {
          await stripe.customers.update(found.id, {
            metadata: { user_id: userId },
          });
        }
        return found.id;
      }
    } catch (err) {
      console.error("[STRIPE] Error searching for existing customer by email:", err);
    }
  }

  const customer = await createStripeCustomer(email, name, userId);
  return customer?.id || null;
}

export async function hasPaymentMethod(customerId: string): Promise<boolean> {
  if (!stripe) return false;

  try {
    const paymentMethods = await stripe.paymentMethods.list({
      customer: customerId,
      type: "card",
      limit: 1,
    });
    return paymentMethods.data.length > 0;
  } catch (error) {
    console.error("[STRIPE] Error checking payment methods:", error);
    return false;
  }
}

export async function createSetupSession(
  customerId: string,
  successUrl: string,
  cancelUrl: string
): Promise<Stripe.Checkout.Session | null> {
  if (!stripe) return null;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "setup",
      customer: customerId,
      success_url: successUrl,
      cancel_url: cancelUrl,
      payment_method_types: ["card"],
    });
    return session;
  } catch (error) {
    console.error("[STRIPE] Error creating setup session:", error);
    throw error;
  }
}

export async function createSubscriptionCheckoutSession(
  customerId: string,
  plan: BillingPlan,
  userId: string,
  successUrl: string,
  cancelUrl: string,
  promotionCodeId?: string
): Promise<Stripe.Checkout.Session | null> {
  if (!stripe) return null;

  try {
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: "subscription",
      customer: customerId,
      success_url: successUrl,
      cancel_url: cancelUrl,
      payment_method_types: ["card"],
      payment_method_collection: "always", // Require card even during trial
      line_items: [
        {
          price: getPriceId(plan),
          quantity: 1,
        },
      ],
      metadata: {
        userId: userId,
        plan: plan,
      },
      subscription_data: {
        trial_period_days: TRIAL_DAYS,
        metadata: {
          beneficiary_user_id: userId,
          payer_type: "SELF",
          plan_type: plan,
        },
      },
    };

    // Apply discount if promotion code provided
    if (promotionCodeId) {
      sessionParams.discounts = [{ promotion_code: promotionCodeId }];
    }

    const session = await stripe.checkout.sessions.create(sessionParams);
    return session;
  } catch (error) {
    console.error("[STRIPE] Error creating checkout session:", error);
    throw error;
  }
}

export async function createSponsoredSubscription(
  sponsorCustomerId: string,
  plan: "MONTHLY_2" | "ANNUAL_20",
  sponsorUserId: string,
  dependentUserId: string,
  inviteId: string
): Promise<Stripe.Subscription | null> {
  if (!stripe) return null;

  try {
    const subscription = await stripe.subscriptions.create({
      customer: sponsorCustomerId,
      items: [
        {
          price: getPriceId(plan),
        },
      ],
      trial_period_days: TRIAL_DAYS,
      metadata: {
        sponsor_user_id: sponsorUserId,
        dependent_user_id: dependentUserId,
        invite_id: inviteId,
        payer_type: "SPONSOR",
      },
    });
    console.log(
      `[STRIPE] Created sponsored subscription ${subscription.id} for dependent ${dependentUserId}`
    );
    return subscription;
  } catch (error) {
    console.error("[STRIPE] Error creating sponsored subscription:", error);
    throw error;
  }
}

export async function cancelSubscription(
  subscriptionId: string
): Promise<Stripe.Subscription | null> {
  if (!stripe) return null;

  try {
    const subscription = await stripe.subscriptions.cancel(subscriptionId);
    console.log(`[STRIPE] Cancelled subscription ${subscriptionId}`);
    return subscription;
  } catch (error) {
    console.error("[STRIPE] Error cancelling subscription:", error);
    throw error;
  }
}

export async function getSubscription(
  subscriptionId: string
): Promise<Stripe.Subscription | null> {
  if (!stripe) return null;

  try {
    return await stripe.subscriptions.retrieve(subscriptionId);
  } catch (error) {
    console.error("[STRIPE] Error retrieving subscription:", error);
    return null;
  }
}

export function mapStripeStatusToDbStatus(
  stripeStatus: Stripe.Subscription.Status
): string {
  switch (stripeStatus) {
    case "trialing":
      return "TRIALING";
    case "active":
      return "ACTIVE";
    case "past_due":
    case "unpaid":
      return "PAST_DUE";
    case "canceled":
      return "CANCELLED";
    case "incomplete":
    case "incomplete_expired":
      return "EXPIRED";
    default:
      return "EXPIRED";
  }
}

export function verifyWebhookSignature(
  payload: string | Buffer,
  signature: string
): Stripe.Event | null {
  if (!stripe) return null;

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("[STRIPE] Webhook secret not configured");
    return null;
  }

  try {
    return stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch (error) {
    console.error("[STRIPE] Webhook signature verification failed:", error);
    return null;
  }
}
