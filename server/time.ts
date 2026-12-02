// UK wall-clock time helpers.
//
// Scheduled times (a user's daily reminder, the admin's global default) are
// entered and displayed as plain "HH:MM" strings with no zone attached. Users
// mean their own clock when they type 09:00. The scheduler used to match those
// strings against the UTC hour, so from late March to late October — roughly
// seven months a year — every reminder fired an hour late.
//
// Everything scheduling-related now goes through here and is resolved against
// Europe/London, which handles the BST/GMT switch on its own.

export const UK_TIME_ZONE = "Europe/London";

const ukParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: UK_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  // h23 rather than hour12:false — some runtimes render midnight as "24" under
  // hour12:false, which would silently break every 00:00 comparison.
  hourCycle: "h23",
});

interface WallClock {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function readWallClock(at: Date): WallClock {
  const parts = ukParts.formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((p) => p.type === type);
    return part ? parseInt(part.value, 10) : 0;
  };
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Minutes London is ahead of UTC at this instant: 0 in winter, 60 during BST. */
function ukOffsetMinutes(at: Date): number {
  const wall = readWallClock(at);
  const asIfUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second
  );
  // Round to the minute: the formatter drops milliseconds, so the raw
  // difference is otherwise off by up to 999ms.
  return Math.round((asIfUtc - at.getTime()) / 60000);
}

/** The hour and minute showing on a UK clock right now. */
export function getUkHourMinute(at: Date = new Date()): { hour: number; minute: number } {
  const wall = readWallClock(at);
  return { hour: wall.hour, minute: wall.minute };
}

/** UK calendar date as YYYY-MM-DD. Used for per-day dedupe keys. */
export function getUkDateString(at: Date = new Date()): string {
  const wall = readWallClock(at);
  return `${wall.year}-${String(wall.month).padStart(2, "0")}-${String(wall.day).padStart(2, "0")}`;
}

/** UK wall-clock time as HH:MM, the format reminder times are stored in. */
export function getUkTimeString(at: Date = new Date()): string {
  const { hour, minute } = getUkHourMinute(at);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * The instant at which the current UK day began — i.e. 00:00 London time on
 * whichever local date `at` falls on. During BST that is 23:00 UTC the day
 * before, which is exactly why this can't be `setUTCHours(0,0,0,0)`.
 */
export function getUkStartOfDay(at: Date = new Date()): Date {
  const wall = readWallClock(at);
  const localMidnightAsUtc = Date.UTC(wall.year, wall.month - 1, wall.day, 0, 0, 0, 0);
  // First pass uses the offset in force at `at`. On a clock-change day the
  // offset at midnight can differ, so resolve again from the candidate instant.
  const firstPass = new Date(localMidnightAsUtc - ukOffsetMinutes(at) * 60000);
  return new Date(localMidnightAsUtc - ukOffsetMinutes(firstPass) * 60000);
}

/** The instant the current UK day ends (start of the next local day). */
export function getUkEndOfDay(at: Date = new Date()): Date {
  const startOfToday = getUkStartOfDay(at);
  // 26 hours clears the longest possible local day (25h when clocks go back)
  // and lands inside tomorrow whatever the offset did.
  return getUkStartOfDay(new Date(startOfToday.getTime() + 26 * 60 * 60 * 1000));
}

/** True when BST is in force — surfaced in the admin console so the offset is visible. */
export function isUkSummerTime(at: Date = new Date()): boolean {
  return ukOffsetMinutes(at) !== 0;
}

/** "BST" or "GMT", for labelling times in the admin console. */
export function getUkTimeZoneAbbreviation(at: Date = new Date()): string {
  return isUkSummerTime(at) ? "BST" : "GMT";
}
