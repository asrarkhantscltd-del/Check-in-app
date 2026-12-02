// Migrated from tests/admin-fixes.test.ts (node:test) to Vitest — logic unchanged.
import { describe, it, expect } from "vitest";
import {
  getUkHourMinute,
  getUkDateString,
  getUkTimeString,
  getUkStartOfDay,
  getUkEndOfDay,
  isUkSummerTime,
  getUkTimeZoneAbbreviation,
} from "../../server/time";

describe("UK time helpers (scheduled reminders)", () => {
  it("winter times are unchanged — GMT is UTC", () => {
    const at = new Date("2026-01-15T09:00:00Z");
    expect(getUkTimeString(at)).toBe("09:00");
    expect(getUkDateString(at)).toBe("2026-01-15");
    expect(isUkSummerTime(at)).toBe(false);
    expect(getUkTimeZoneAbbreviation(at)).toBe("GMT");
  });

  it("summer times shift by an hour — this is the bug being fixed", () => {
    // The scheduler used to compare a user's "09:00" against the UTC hour, so
    // it fired when UTC said 09:00 — which is 10:00 on a UK clock in summer.
    const at = new Date("2026-07-15T09:00:00Z");
    expect(getUkTimeString(at)).toBe("10:00");
    expect(isUkSummerTime(at)).toBe(true);
    expect(getUkTimeZoneAbbreviation(at)).toBe("BST");
  });

  it("a 09:00 BST reminder now fires at 08:00 UTC", () => {
    const at = new Date("2026-07-15T08:00:00Z");
    expect(getUkTimeString(at)).toBe("09:00");
  });

  it("midnight is 00, never 24", () => {
    // Some runtimes render midnight as "24" under hour12:false, which would
    // silently break every 00:00 comparison.
    const at = new Date("2026-01-15T00:00:00Z");
    expect(getUkHourMinute(at).hour).toBe(0);
    expect(getUkTimeString(at)).toBe("00:00");
  });

  it("late-evening UTC in summer already belongs to the next UK day", () => {
    const at = new Date("2026-07-14T23:30:00Z"); // 00:30 BST on the 15th
    expect(getUkDateString(at)).toBe("2026-07-15");
    expect(getUkTimeString(at)).toBe("00:30");
  });

  it("start of day in summer is 23:00 UTC the previous day", () => {
    const at = new Date("2026-07-15T12:00:00Z");
    expect(getUkStartOfDay(at).toISOString()).toBe("2026-07-14T23:00:00.000Z");
  });

  it("start of day in winter is plain UTC midnight", () => {
    const at = new Date("2026-01-15T12:00:00Z");
    expect(getUkStartOfDay(at).toISOString()).toBe("2026-01-15T00:00:00.000Z");
  });

  it("the spring-forward day is 23 hours long", () => {
    // 29 March 2026: clocks go forward at 01:00 GMT.
    const at = new Date("2026-03-29T12:00:00Z");
    const start = getUkStartOfDay(at);
    const end = getUkEndOfDay(at);
    expect(start.toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect((end.getTime() - start.getTime()) / 3600000).toBe(23);
  });

  it("the clocks-go-back day is 25 hours long", () => {
    // 25 October 2026: clocks go back at 02:00 BST.
    const at = new Date("2026-10-25T12:00:00Z");
    const start = getUkStartOfDay(at);
    const end = getUkEndOfDay(at);
    expect(start.toISOString()).toBe("2026-10-24T23:00:00.000Z");
    expect((end.getTime() - start.getTime()) / 3600000).toBe(25);
  });

  it("a day always starts before, and ends after, the instant inside it", () => {
    for (const iso of [
      "2026-01-01T00:00:00Z",
      "2026-03-29T00:30:00Z",
      "2026-03-29T01:30:00Z",
      "2026-06-15T12:00:00Z",
      "2026-10-25T00:30:00Z",
      "2026-10-25T01:30:00Z",
      "2026-12-31T23:59:59Z",
    ]) {
      const at = new Date(iso);
      expect(getUkStartOfDay(at).getTime()).toBeLessThanOrEqual(at.getTime());
      expect(getUkEndOfDay(at).getTime()).toBeGreaterThan(at.getTime());
    }
  });
});
