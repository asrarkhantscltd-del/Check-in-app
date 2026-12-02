/**
 * RevenueCat integration (in-app purchases).
 *
 * Replaces new Stripe checkouts as the way subscriptions are sold. The store
 * (Apple / Google) is the source of truth; RevenueCat aggregates it and tells
 * us who is entitled via webhooks (POST /api/revenuecat/webhook) and its REST
 * API. We never trust an entitlement claim coming from the client.
 *
 * Env:
 *   REVENUECAT_WEBHOOK_AUTH   Shared secret we set in the RevenueCat dashboard
 *                             webhook "Authorization header value". We reject any
 *                             webhook whose Authorization header does not match.
 *   REVENUECAT_SECRET_KEY     RevenueCat secret API key (v1 REST), for server-side
 *                             verification of a subscriber's entitlements.
 *   REVENUECAT_ENTITLEMENT    Entitlement identifier that gates premium. Default "premium".
 *   RC_PRODUCT_INDIVIDUAL     Product id for the Individual plan.
 *                             Default "checkin_individual_annual".
 *   RC_PRODUCT_FAMILY         Product id for the Family plan.
 *                             Default "checkin_family_annual".
 */

export const REVENUECAT_ENTITLEMENT =
  process.env.REVENUECAT_ENTITLEMENT || "premium";

const PRODUCT_INDIVIDUAL =
  process.env.RC_PRODUCT_INDIVIDUAL || "checkin_individual_annual";
const PRODUCT_FAMILY =
  process.env.RC_PRODUCT_FAMILY || "checkin_family_annual";

const SECRET_KEY = process.env.REVENUECAT_SECRET_KEY;
const WEBHOOK_AUTH = process.env.REVENUECAT_WEBHOOK_AUTH;

if (!WEBHOOK_AUTH) {
  console.warn("[REVENUECAT] Warning: REVENUECAT_WEBHOOK_AUTH not configured; webhooks will be rejected");
}

export type BillingPlan = "INDIVIDUAL" | "FAMILY";

/** Map a store product identifier to one of our plans. Falls back to INDIVIDUAL. */
export function planForProduct(productId: string | undefined | null): BillingPlan {
  if (!productId) return "INDIVIDUAL";
  if (productId === PRODUCT_FAMILY) return "FAMILY";
  if (productId === PRODUCT_INDIVIDUAL) return "INDIVIDUAL";
  // Defensive substring match so a store suffix (e.g. ":annual") still resolves.
  if (productId.toLowerCase().includes("family")) return "FAMILY";
  return "INDIVIDUAL";
}

/** Normalise RevenueCat's store value onto our subscriptions.store vocabulary. */
export function normaliseStore(store: string | undefined | null): string {
  switch ((store || "").toUpperCase()) {
    case "APP_STORE":
    case "MAC_APP_STORE":
      return "APP_STORE";
    case "PLAY_STORE":
      return "PLAY_STORE";
    case "STRIPE":
    case "RC_BILLING":
      return "STRIPE";
    case "PROMOTIONAL":
      return "PROMOTIONAL";
    default:
      return store || "APP_STORE";
  }
}

/**
 * Verify the Authorization header on an incoming RevenueCat webhook.
 * RevenueCat sends exactly the string we configured (no scheme), but we accept
 * an optional "Bearer " prefix too.
 */
export function verifyWebhookAuth(authHeader: string | undefined): boolean {
  if (!WEBHOOK_AUTH) return false;
  if (!authHeader) return false;
  const provided = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : authHeader;
  // Constant-time-ish compare.
  if (provided.length !== WEBHOOK_AUTH.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ WEBHOOK_AUTH.charCodeAt(i);
  }
  return diff === 0;
}

export interface RevenueCatEventBody {
  api_version?: string;
  event?: RevenueCatEvent;
}

export interface RevenueCatEvent {
  id: string;
  type: string; // INITIAL_PURCHASE, RENEWAL, CANCELLATION, EXPIRATION, BILLING_ISSUE, PRODUCT_CHANGE, ...
  app_user_id: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  entitlement_ids?: string[] | null;
  period_type?: string; // TRIAL, INTRO, NORMAL, PROMOTIONAL
  purchased_at_ms?: number;
  expiration_at_ms?: number | null;
  grace_period_expiration_at_ms?: number | null;
  cancel_reason?: string; // UNSUBSCRIBE, BILLING_ERROR, DEVELOPER_INITIATED, PRICE_INCREASE, CUSTOMER_SUPPORT, ...
  expiration_reason?: string; // UNSUBSCRIBE, BILLING_ERROR, ..., REFUND
  store?: string;
  environment?: string; // SANDBOX, PRODUCTION
  transferred_from?: string[];
  transferred_to?: string[];
}

/** True when the event represents a refund/chargeback (revoke access immediately). */
export function isRefund(event: RevenueCatEvent): boolean {
  if (event.type === "REFUND") return true;
  if (event.expiration_reason === "REFUND") return true;
  // Legacy: refunds surfaced as CANCELLATION with a support cancel_reason.
  if (event.type === "CANCELLATION" && event.cancel_reason === "CUSTOMER_SUPPORT") return true;
  return false;
}

/** Our subscription status implied by an active grant, honouring the trial period. */
export function statusForActiveGrant(event: RevenueCatEvent): "TRIALING" | "ACTIVE" {
  const p = (event.period_type || "").toUpperCase();
  return p === "TRIAL" || p === "INTRO" ? "TRIALING" : "ACTIVE";
}

export interface SubscriberEntitlement {
  active: boolean;
  productId: string | null;
  store: string | null;
  expiresAt: Date | null;
  periodType: string | null;
}

/**
 * Server-side verification: ask RevenueCat directly whether this app user holds
 * the premium entitlement. Used to confirm a purchase/restore without waiting
 * for the webhook, and to re-sync on demand. Returns null on error.
 */
export async function getSubscriberEntitlement(
  appUserId: string
): Promise<SubscriberEntitlement | null> {
  if (!SECRET_KEY) {
    console.error("[REVENUECAT] REVENUECAT_SECRET_KEY not configured");
    return null;
  }
  try {
    const res = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${SECRET_KEY}`,
          "Content-Type": "application/json",
        },
      }
    );
    if (!res.ok) {
      console.error(`[REVENUECAT] Subscriber fetch failed: ${res.status}`);
      return null;
    }
    const data = (await res.json()) as any;
    const ent = data?.subscriber?.entitlements?.[REVENUECAT_ENTITLEMENT];
    if (!ent) {
      return { active: false, productId: null, store: null, expiresAt: null, periodType: null };
    }
    const expiresAt = ent.expires_date ? new Date(ent.expires_date) : null;
    const active = !expiresAt || expiresAt.getTime() > Date.now();
    // Resolve store + period from the matching subscription record.
    const productId: string | null = ent.product_identifier || null;
    const subRecord = productId ? data?.subscriber?.subscriptions?.[productId] : null;
    return {
      active,
      productId,
      store: subRecord?.store ? normaliseStore(subRecord.store) : null,
      expiresAt,
      periodType: subRecord?.period_type || null,
    };
  } catch (err) {
    console.error("[REVENUECAT] getSubscriberEntitlement error:", err);
    return null;
  }
}
