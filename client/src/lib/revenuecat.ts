/**
 * RevenueCat (in-app purchases) client wrapper.
 *
 * Native only. On web these are no-ops / guarded, because subscriptions are sold
 * exclusively through the App Store / Play Store now. The server is the source of
 * truth for entitlement (see /api/revenuecat/webhook and /api/revenuecat/sync);
 * this layer just drives the store purchase sheet and hands the result back.
 *
 * Vite env (set at build time):
 *   VITE_REVENUECAT_IOS_KEY       RevenueCat public SDK key for Apple
 *   VITE_REVENUECAT_ANDROID_KEY   RevenueCat public SDK key for Google
 *   VITE_REVENUECAT_ENTITLEMENT   Entitlement id gating premium (default "premium")
 *   VITE_RC_PRODUCT_INDIVIDUAL    Individual product id (default checkin_individual_annual)
 *   VITE_RC_PRODUCT_FAMILY        Family product id (default checkin_family_annual)
 */
import {
  Purchases,
  LOG_LEVEL,
  type PurchasesPackage,
  type CustomerInfo,
} from "@revenuecat/purchases-capacitor";
import { isNativePlatform, getPlatform } from "./capacitor";

const IOS_KEY = import.meta.env.VITE_REVENUECAT_IOS_KEY as string | undefined;
const ANDROID_KEY = import.meta.env.VITE_REVENUECAT_ANDROID_KEY as string | undefined;
export const ENTITLEMENT_ID =
  (import.meta.env.VITE_REVENUECAT_ENTITLEMENT as string | undefined) || "premium";
const PRODUCT_INDIVIDUAL =
  (import.meta.env.VITE_RC_PRODUCT_INDIVIDUAL as string | undefined) ||
  "checkin_individual_annual";
const PRODUCT_FAMILY =
  (import.meta.env.VITE_RC_PRODUCT_FAMILY as string | undefined) ||
  "checkin_family_annual";

export type PlanKey = "INDIVIDUAL" | "FAMILY";

export interface DisplayPlan {
  planKey: PlanKey;
  title: string;
  priceString: string; // localised, e.g. "£24.00"
  productId: string;
  aPackage: PurchasesPackage;
}

let configurePromise: Promise<boolean> | null = null;

function apiKeyForPlatform(): string | undefined {
  return getPlatform() === "ios" ? IOS_KEY : ANDROID_KEY;
}

/** True once the SDK has a usable API key and we're on a device. */
export function isRevenueCatAvailable(): boolean {
  return isNativePlatform() && !!apiKeyForPlatform();
}

async function doConfigure(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  const apiKey = apiKeyForPlatform();
  if (!apiKey) {
    console.warn("[REVENUECAT] No SDK key for this platform; purchases disabled");
    return false;
  }
  try {
    await Purchases.setLogLevel({ level: LOG_LEVEL.WARN });
    await Purchases.configure({ apiKey });
    return true;
  } catch (err) {
    console.error("[REVENUECAT] configure failed:", err);
    return false;
  }
}

/**
 * Configure the SDK. Memoised, so it runs exactly once however many callers
 * await it. Safe to call on web (no-op). Configure with no user; identify()
 * links the account afterwards.
 */
export function configureRevenueCat(): Promise<boolean> {
  if (!configurePromise) configurePromise = doConfigure();
  return configurePromise;
}

/** Link the RevenueCat account to our user id, so entitlements map to the account. */
export async function identifyRevenueCat(userId: string): Promise<void> {
  if (!(await configureRevenueCat())) return;
  try {
    await Purchases.logIn({ appUserID: userId });
  } catch (err) {
    console.error("[REVENUECAT] logIn failed:", err);
  }
}

/** Detach on logout so the next user doesn't inherit entitlements. */
export async function logoutRevenueCat(): Promise<void> {
  if (!isNativePlatform() || !configurePromise) return;
  if (!(await configurePromise)) return;
  try {
    await Purchases.logOut();
  } catch (err) {
    // logOut throws if the current user is anonymous; ignore.
    console.warn("[REVENUECAT] logOut skipped:", err);
  }
}

function planForProduct(productId: string): PlanKey | null {
  if (productId === PRODUCT_FAMILY) return "FAMILY";
  if (productId === PRODUCT_INDIVIDUAL) return "INDIVIDUAL";
  if (productId.toLowerCase().includes("family")) return "FAMILY";
  if (productId.toLowerCase().includes("individual")) return "INDIVIDUAL";
  return null;
}

/**
 * Fetch the current offering and map its packages to our two plans, ordered
 * Individual then Family. Returns [] if unavailable.
 */
export async function getPlans(): Promise<DisplayPlan[]> {
  if (!(await configureRevenueCat())) {
    if (isNativePlatform()) {
      console.warn("[REVENUECAT] No plans: SDK could not configure (no key in this build)");
    }
    return [];
  }
  try {
    const offerings = await Purchases.getOfferings();
    const current = offerings.current;
    if (!current) {
      // Nearly always a store-side problem rather than a code one: no Current
      // offering set, the Paid Applications agreement isn't Active, or the
      // products haven't propagated yet.
      const allCount = Object.keys(offerings.all || {}).length;
      console.warn(`[REVENUECAT] No plans: no current offering (${allCount} offering(s) visible)`);
      return [];
    }

    const pkgCount = current.availablePackages.length;
    const plans: DisplayPlan[] = [];
    for (const pkg of current.availablePackages) {
      const productId = pkg.product.identifier;
      const planKey = planForProduct(productId);
      if (!planKey) continue;
      if (plans.some(p => p.planKey === planKey)) continue; // one package per plan
      plans.push({
        planKey,
        title: planKey === "FAMILY" ? "Family" : "Individual",
        priceString: pkg.product.priceString,
        productId,
        aPackage: pkg,
      });
    }
    plans.sort((a, b) => (a.planKey === "INDIVIDUAL" ? -1 : 1) - (b.planKey === "INDIVIDUAL" ? -1 : 1));

    if (plans.length === 0) {
      console.warn(
        `[REVENUECAT] No plans: offering "${current.identifier}" returned ${pkgCount} package(s), none matching our product ids`
      );
    }
    return plans;
  } catch (err) {
    console.error("[REVENUECAT] getOfferings failed:", err);
    return [];
  }
}

export function isPremiumActive(info: CustomerInfo): boolean {
  return !!info.entitlements.active[ENTITLEMENT_ID];
}

export interface PurchaseOutcome {
  success: boolean;
  cancelled: boolean;
  entitled: boolean;
  error?: string;
}

/** Drive the store purchase sheet for a plan. */
export async function purchasePlan(aPackage: PurchasesPackage): Promise<PurchaseOutcome> {
  if (!(await configureRevenueCat())) {
    return { success: false, cancelled: false, entitled: false, error: "Purchases unavailable" };
  }
  try {
    const result = await Purchases.purchasePackage({ aPackage });
    return {
      success: true,
      cancelled: false,
      entitled: isPremiumActive(result.customerInfo),
    };
  } catch (err: any) {
    // The SDK sets userCancelled on the error when the user dismisses the sheet.
    if (err?.userCancelled || err?.code === "1" || err?.message?.includes("cancel")) {
      return { success: false, cancelled: true, entitled: false };
    }
    console.error("[REVENUECAT] purchase failed:", err);
    return {
      success: false,
      cancelled: false,
      entitled: false,
      error: err?.message || "Purchase failed",
    };
  }
}

/** Restore previous purchases (e.g. new device / reinstall). */
export async function restorePurchases(): Promise<PurchaseOutcome> {
  if (!(await configureRevenueCat())) {
    return { success: false, cancelled: false, entitled: false, error: "Purchases unavailable" };
  }
  try {
    const { customerInfo } = await Purchases.restorePurchases();
    return { success: true, cancelled: false, entitled: isPremiumActive(customerInfo) };
  } catch (err: any) {
    console.error("[REVENUECAT] restore failed:", err);
    return {
      success: false,
      cancelled: false,
      entitled: false,
      error: err?.message || "Restore failed",
    };
  }
}

/** The store's native "manage subscription" URL, if RevenueCat knows one. */
// Every store has a subscriptions page, so we can always send someone
// somewhere useful even when RevenueCat has no specific link for them.
function storeSubscriptionsUrl(): string {
  return getPlatform() === "android"
    ? "https://play.google.com/store/account/subscriptions"
    : "https://apps.apple.com/account/subscriptions";
}

/**
 * Where the user manages their subscription. RevenueCat gives a precise link
 * when it knows the purchase, but `managementURL` is null more often than you
 * would think: sandbox accounts, promotional or backend-granted access, and any
 * failure to reach the store. Falling back to the store's own subscriptions
 * page means this never leaves the user with nowhere to go.
 */
export async function getManagementUrl(): Promise<string> {
  if (!(await configureRevenueCat())) return storeSubscriptionsUrl();
  try {
    const { customerInfo } = await Purchases.getCustomerInfo();
    return customerInfo.managementURL ?? storeSubscriptionsUrl();
  } catch (err) {
    console.error("[REVENUECAT] getCustomerInfo failed:", err);
    return storeSubscriptionsUrl();
  }
}
