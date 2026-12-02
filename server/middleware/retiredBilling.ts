import type { Request, Response, NextFunction } from "express";

// Moved out of routes-legacy.ts's registerRoutes(), unchanged. Web purchasing is
// retired: subscriptions are sold only via in-app purchase (RevenueCat) on iOS/Android.
// These legacy Stripe selling endpoints are disabled. The Stripe webhook and read-only
// status endpoint stay live so existing (grandfathered) Stripe subscribers keep working
// until they lapse. A global /api gate, not owned by any single feature area.
const RETIRED_BILLING_PATHS = new Set([
  "/stripe/create-checkout-session",
  "/billing/validate-discount",
  "/billing/sponsor/setup-session",
  "/billing/sponsor/has-payment-method",
  "/billing/self/checkout-session",
  "/signup/complete",
]);

export function retiredBillingGate(req: Request, res: Response, next: NextFunction) {
  if (RETIRED_BILLING_PATHS.has(req.path)) {
    return res.status(410).json({
      error: "Subscriptions are now purchased in the Check-In mobile app.",
      code: "WEB_BILLING_RETIRED",
    });
  }
  next();
}
