import { storage } from "./storage";
import { processDailyReminders, processDailyRemindersForTime, processMissedCheckInAlerts } from "./notifications";
import { reconcileEntitlements } from "./reconcile";
import { getUkHourMinute, getUkDateString, getUkTimeZoneAbbreviation } from "./time";

const CHECK_INTERVAL_MS = 60 * 1000;

let schedulerInterval: NodeJS.Timeout | null = null;
let lastProcessedMinute: string | null = null;
let lastMissedCheckInRun: string | null = null;
let lastReconcileRun: string | null = null;

// Reminder times are stored as bare "HH:MM" strings entered by users and by the
// admin, who both mean their own clock. These used to be matched against the UTC
// hour, so from late March to late October every reminder fired an hour late.
// Everything below now resolves against Europe/London, which tracks the BST
// switch by itself. See server/time.ts.

async function checkAndRunDailyReminders(): Promise<void> {
  try {
    const rule = await storage.getNotificationRule("DAILY_REMINDER");
    if (!rule || !rule.enabled) {
      return;
    }
    
    const { hour, minute } = getUkHourMinute();
    const currentLocalTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const minuteKey = `${getUkDateString()}-${currentLocalTime}`;
    
    // Skip if we've already processed this minute
    if (lastProcessedMinute === minuteKey) {
      return;
    }
    lastProcessedMinute = minuteKey;
    
    // Process reminders for users whose reminder time matches the current UK
    // wall-clock time. Only on the hour, since times are stored as HH:00.
    //
    // The minuteKey guard above also covers the clocks-going-back hour, when
    // 01:00 local occurs twice: the second pass matches a key already seen and
    // is skipped, so nobody is reminded twice. Going forward, an 01:00 reminder
    // simply does not occur that day, because 01:00 local never happens.
    if (minute === 0) {
      const timeToCheck = `${String(hour).padStart(2, '0')}:00`;
      console.log(
        `[SCHEDULER] Checking for users with reminder time ${timeToCheck} ${getUkTimeZoneAbbreviation()}`
      );
      
      const result = await processDailyRemindersForTime(timeToCheck);
      if (result.processed > 0) {
        console.log(`[SCHEDULER] Daily reminders at ${timeToCheck}: processed ${result.processed}, sent ${result.sent}`);
      }
    }
  } catch (error) {
    console.error("[SCHEDULER] Error running daily reminders:", error);
  }
}

async function checkAndRunMissedCheckInAlerts(): Promise<void> {
  try {
    const rule = await storage.getNotificationRule("MISSED_CHECKIN");
    if (!rule || !rule.enabled) {
      return;
    }
    
    const hourKey = `${getUkDateString()}-${getUkHourMinute().hour}`;
    
    if (lastMissedCheckInRun === hourKey) {
      return;
    }
    
    console.log(`[SCHEDULER] Checking for missed check-ins...`);
    lastMissedCheckInRun = hourKey;
    
    const result = await processMissedCheckInAlerts();
    if (result.processed > 0) {
      console.log(`[SCHEDULER] Missed check-ins: processed ${result.processed}, sent ${result.sent}`);
    }
  } catch (error) {
    console.error("[SCHEDULER] Error running missed check-in alerts:", error);
  }
}

// Ask the stores whether the subscriptions we believe are live really are. A
// missed webhook otherwise leaves someone on premium indefinitely, since nothing
// else ever re-checks. Hourly, in small batches, so it works round everyone
// without leaning on RevenueCat's API.
async function checkAndRunEntitlementReconciliation(): Promise<void> {
  try {
    const hourKey = `${getUkDateString()}-${getUkHourMinute().hour}`;
    if (lastReconcileRun === hourKey) {
      return;
    }
    lastReconcileRun = hourKey;

    const result = await reconcileEntitlements();
    if (result.revoked > 0 || result.checked > 0) {
      console.log(
        `[SCHEDULER] Entitlement check: ${result.checked} verified, ${result.revoked} expired, ${result.skipped} skipped`
      );
    }
  } catch (error) {
    console.error("[SCHEDULER] Error reconciling entitlements:", error);
  }
}

async function runSchedulerTick(): Promise<void> {
  if (process.env.MAINTENANCE_MODE === "true") {
    return;
  }
  await checkAndRunDailyReminders();
  await checkAndRunMissedCheckInAlerts();
  await checkAndRunEntitlementReconciliation();
}

export function startScheduler(): void {
  if (schedulerInterval) {
    console.log("[SCHEDULER] Scheduler already running");
    return;
  }
  
  console.log("[SCHEDULER] Starting notification scheduler...");
  
  schedulerInterval = setInterval(() => {
    runSchedulerTick().catch(err => {
      console.error("[SCHEDULER] Tick error:", err);
    });
  }, CHECK_INTERVAL_MS);
  
  setTimeout(() => {
    runSchedulerTick().catch(err => {
      console.error("[SCHEDULER] Initial tick error:", err);
    });
  }, 5000);
  
  console.log("[SCHEDULER] Scheduler started, checking every minute");
}

export function stopScheduler(): void {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    console.log("[SCHEDULER] Scheduler stopped");
  }
}

export async function runManualDailyReminders(): Promise<{ processed: number; sent: number }> {
  // Really does mean all pending users. This used to filter to whoever had a
  // reminder set for the current hour on the hour, so the admin button almost
  // always reported 0 processed with no explanation.
  console.log("[SCHEDULER] Running manual daily reminders for all pending users...");
  return processDailyReminders();
}

export async function runManualMissedCheckInAlerts(): Promise<{ processed: number; sent: number }> {
  console.log("[SCHEDULER] Running manual missed check-in alerts...");
  return processMissedCheckInAlerts();
}
