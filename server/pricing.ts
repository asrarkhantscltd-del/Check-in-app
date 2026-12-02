// Single source of truth for what a subscription is worth, used by the admin
// dashboard's revenue estimates.
//
// This replaces a bare `activeSubs * 2` in the stats endpoint, which dated from
// the retired £2/month web plan and was still being rendered on both the header
// card and the Revenue tab. Rather than swap one stale constant for another,
// revenue is now derived from the actual plan mix, so a subscriber on a legacy
// plan is counted at what they actually pay.
//
// Real money still lives in App Store Connect, Play Console and RevenueCat —
// these figures are an in-console estimate and are labelled as such.

/** What each plan bills per year, in pence. */
export const PLAN_ANNUAL_PENCE: Record<string, number> = {
  // Current plans, sold as in-app purchases via RevenueCat.
  INDIVIDUAL: 2499, // £24.99/year
  FAMILY: 4999, // £49.99/year, up to 5 users
  // Legacy Stripe plans, kept so grandfathered subscribers are costed correctly.
  ANNUAL_20: 2000, // £20/year
  MONTHLY_2: 2400, // £2/month
};

/** Plan used when a subscription row has no plan recorded. */
export const DEFAULT_PLAN = "INDIVIDUAL";

export function annualPenceForPlan(plan: string | null | undefined): number {
  if (!plan) return PLAN_ANNUAL_PENCE[DEFAULT_PLAN];
  return PLAN_ANNUAL_PENCE[plan] ?? PLAN_ANNUAL_PENCE[DEFAULT_PLAN];
}

export interface RevenueEstimate {
  /** Annualised recurring revenue in pounds. */
  annual: number;
  /** Annual divided by 12, in pounds — what the dashboard calls monthly revenue. */
  monthly: number;
  /** Per-plan breakdown so the Revenue tab can show where the money comes from. */
  byPlan: { plan: string; count: number; annual: number }[];
}

/**
 * Estimates recurring revenue from the plans of currently-paying subscriptions.
 * Pass only subscriptions you consider active — this does no status filtering.
 */
export function estimateRevenue(
  activeSubscriptions: { plan?: string | null }[]
): RevenueEstimate {
  const counts = new Map<string, number>();
  for (const sub of activeSubscriptions) {
    const plan = sub.plan || DEFAULT_PLAN;
    counts.set(plan, (counts.get(plan) ?? 0) + 1);
  }

  let annualPence = 0;
  const byPlan: { plan: string; count: number; annual: number }[] = [];
  for (const [plan, count] of Array.from(counts.entries())) {
    const planTotal = annualPenceForPlan(plan) * count;
    annualPence += planTotal;
    byPlan.push({ plan, count, annual: planTotal / 100 });
  }

  byPlan.sort((a, b) => b.annual - a.annual);

  return {
    annual: annualPence / 100,
    monthly: annualPence / 12 / 100,
    byPlan,
  };
}

/** e.g. "£24.99/year" — for labelling figures in the console. */
export function formatPlanPrice(plan: string): string {
  const pence = annualPenceForPlan(plan);
  return `£${(pence / 100).toFixed(2)}/year`;
}
