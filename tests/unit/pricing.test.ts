// Migrated from tests/admin-fixes.test.ts (node:test) to Vitest — logic unchanged.
import { describe, it, expect } from "vitest";
import { estimateRevenue, annualPenceForPlan, PLAN_ANNUAL_PENCE } from "../../server/pricing";

describe("Revenue estimates", () => {
  it("uses the real price, not the retired £2 plan", () => {
    // The dashboard used to compute activeSubscriptions * 2.
    const { annual, monthly } = estimateRevenue([{ plan: "INDIVIDUAL" }]);
    expect(annual).toBe(24.99);
    expect(Number(monthly.toFixed(4))).toBe(2.0825);
  });

  it("costs each plan at what it actually bills", () => {
    const result = estimateRevenue([
      { plan: "INDIVIDUAL" },
      { plan: "INDIVIDUAL" },
      { plan: "FAMILY" },
      { plan: "ANNUAL_20" },
    ]);
    expect(result.annual).toBe((2499 * 2 + 4999 + 2000) / 100);
  });

  it("the per-plan breakdown adds up to the headline figure", () => {
    const result = estimateRevenue([
      { plan: "INDIVIDUAL" },
      { plan: "FAMILY" },
      { plan: "MONTHLY_2" },
    ]);
    const summed = result.byPlan.reduce((total, row) => total + row.annual, 0);
    expect(Number(summed.toFixed(2))).toBe(Number(result.annual.toFixed(2)));
  });

  it("a missing plan falls back rather than counting as zero", () => {
    expect(estimateRevenue([{ plan: null }]).annual).toBe(24.99);
    expect(estimateRevenue([{}]).annual).toBe(24.99);
    expect(annualPenceForPlan("SOMETHING_NEW")).toBe(PLAN_ANNUAL_PENCE.INDIVIDUAL);
  });

  it("no paying subscriptions means no revenue", () => {
    const result = estimateRevenue([]);
    expect(result.annual).toBe(0);
    expect(result.monthly).toBe(0);
    expect(result.byPlan).toEqual([]);
  });
});
