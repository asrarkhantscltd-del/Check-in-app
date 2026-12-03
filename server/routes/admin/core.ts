import express from "express";
import type { User, Subscription } from "@shared/schema";
import { storage } from "../../storage";
import { requireAdmin } from "../../middleware/roles";
import { estimateRevenue } from "../../pricing";
import {
  toCsv,
  buildDatasetCsv,
  buildBackupArchive,
  exportTimestamp,
  isExportableDataset,
  EXPORTABLE_DATASETS,
} from "../../export";
import { getUkTimeZoneAbbreviation, getUkTimeString, isUkSummerTime } from "../../time";

const router = express.Router();

router.get("/api/admin/stats", requireAdmin, async (req, res) => {
  try {
    const allUsers = await storage.getAllUsers();
    const checkIns = await storage.getAllCheckIns();
    const subscriptions = await storage.getAllSubscriptions();

    // Filter out admin users - only count regular users
    const users = allUsers.filter(u => u.role !== "ADMIN");

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const activeUsers = users.filter(u =>
      checkIns.some(c => c.userId === u.id && new Date(c.createdAt) > sevenDaysAgo)
    ).length;

    // The app writes "TRIALING"; this used to look for "TRIAL", which the app
    // has never written, so the trial count was permanently zero and dragged
    // the conversion figure down with it. Both spellings are accepted so any
    // historical rows using the schema's older enum value still count.
    const trialingSubs = subscriptions.filter(
      s => s.status === "TRIALING" || s.status === "TRIAL"
    );
    const activeSubsList = subscriptions.filter(s => s.status === "ACTIVE");
    const trialSubs = trialingSubs.length;
    const activeSubs = activeSubsList.length;

    const recentCheckIns = checkIns.filter(c => new Date(c.createdAt) > thirtyDaysAgo);
    const greenCount = recentCheckIns.filter(c => c.status === "GREEN").length;
    const amberCount = recentCheckIns.filter(c => c.status === "AMBER").length;
    const redCount = recentCheckIns.filter(c => c.status === "RED").length;

    // Was `activeSubs * 2`, from the retired £2/month web plan. Revenue is now
    // derived from each subscription's actual plan, so legacy subscribers are
    // costed at what they really pay rather than at a single flat rate.
    const revenue = estimateRevenue(activeSubsList);

    // Trial-to-paid, which is what "conversion rate" should mean. The old
    // paying ÷ total-users figure is kept as signupConversionRate so the
    // existing bar has something to render.
    const conversionBase = activeSubs + trialSubs;
    const trialConversionRate = conversionBase > 0 ? (activeSubs / conversionBase) * 100 : 0;

    res.json({
      totalUsers: users.length,
      activeUsers,
      totalCheckIns: checkIns.length,
      trialSubscriptions: trialSubs,
      activeSubscriptions: activeSubs,
      checkInBreakdown: { green: greenCount, amber: amberCount, red: redCount },
      estimatedMonthlyRevenue: revenue.monthly,
      estimatedAnnualRevenue: revenue.annual,
      revenueByPlan: revenue.byPlan,
      trialConversionRate,
      signupConversionRate: users.length > 0 ? (activeSubs / users.length) * 100 : 0,
    });
  } catch (error) {
    console.error("Admin stats error:", error);
    res.status(500).json({ error: "Failed to get admin stats" });
  }
});

router.get("/api/admin/users", requireAdmin, async (req, res) => {
  try {
    const users = await storage.getAllUsers();
    const subscriptions = await storage.getAllSubscriptions();
    const checkIns = await storage.getAllCheckIns();

    // Filter out admin users - only show regular users
    const regularUsers = users.filter(user => user.role !== "ADMIN");

    const usersWithData = regularUsers.map(user => {
      const { password, ...safeUser } = user;
      const subscription = subscriptions.find(s => s.userId === user.id);
      const userCheckIns = checkIns.filter(c => c.userId === user.id);
      const latestCheckIn = userCheckIns[0] || null;

      return {
        ...safeUser,
        subscription,
        latestCheckIn,
        totalCheckIns: userCheckIns.length,
      };
    });

    res.json(usersWithData);
  } catch (error) {
    console.error("Admin get users error:", error);
    res.status(500).json({ error: "Failed to get users" });
  }
});

router.get("/api/admin/activity", requireAdmin, async (req, res) => {
  try {
    const checkIns = await storage.getAllCheckIns();
    const users = await storage.getAllUsers();

    const activityWithUsers = checkIns.slice(0, 100).map(checkIn => {
      const user = users.find(u => u.id === checkIn.userId);
      return {
        ...checkIn,
        userName: user ? `${user.firstName} ${user.lastName}` : "Unknown",
        userMobile: user?.mobile || "Unknown",
      };
    });

    res.json(activityWithUsers);
  } catch (error) {
    console.error("Admin get activity error:", error);
    res.status(500).json({ error: "Failed to get activity" });
  }
});

// Searchable, filterable, paged activity.
//
// Deliberately a separate route rather than a change to /api/admin/activity
// above: that one returns a bare array and is called by admin console builds
// already shipped inside the iOS and Android binaries. Changing its response
// shape would break the activity tab for anyone on an older app version, so it
// stays exactly as it was and new capability lands here.
router.get("/api/admin/activity/search", requireAdmin, async (req, res) => {
  try {
    const parseDate = (value: unknown): Date | undefined => {
      if (typeof value !== "string" || !value.trim()) return undefined;
      const parsed = new Date(value);
      return isNaN(parsed.getTime()) ? undefined : parsed;
    };

    const status =
      typeof req.query.status === "string" &&
      ["GREEN", "AMBER", "RED"].includes(req.query.status)
        ? req.query.status
        : undefined;

    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "50"), 10) || 50, 1), 500);
    const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);

    // `to` is treated as inclusive of the whole day the caller named, which is
    // what a date picker implies — otherwise "to 20 Aug" silently excludes
    // everything that happened on the 20th.
    const to = parseDate(req.query.to);
    if (to) {
      to.setHours(23, 59, 59, 999);
    }

    const result = await storage.searchCheckIns({
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      status,
      from: parseDate(req.query.from),
      to,
      limit,
      offset,
    });

    res.json({ items: result.items, total: result.total, limit, offset });
  } catch (error) {
    console.error("Admin search activity error:", error);
    res.status(500).json({ error: "Failed to search activity" });
  }
});

// The current activity view as CSV, honouring the same filters, so what you
// see on screen is what lands in the file.
router.get("/api/admin/activity/export.csv", requireAdmin, async (req, res) => {
  try {
    const parseDate = (value: unknown): Date | undefined => {
      if (typeof value !== "string" || !value.trim()) return undefined;
      const parsed = new Date(value);
      return isNaN(parsed.getTime()) ? undefined : parsed;
    };

    const status =
      typeof req.query.status === "string" &&
      ["GREEN", "AMBER", "RED"].includes(req.query.status)
        ? req.query.status
        : undefined;

    const to = parseDate(req.query.to);
    if (to) {
      to.setHours(23, 59, 59, 999);
    }

    const { items } = await storage.searchCheckIns({
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      status,
      from: parseDate(req.query.from),
      to,
      // Generous but bounded: enough for any realistic filtered view without
      // letting one request try to serialise the entire table into memory.
      limit: 20000,
      offset: 0,
    });

    const csv = toCsv(items, [
      { header: "created_at", value: r => r.createdAt },
      { header: "user_name", value: r => r.userName },
      { header: "user_mobile", value: r => r.userMobile },
      { header: "status", value: r => r.status },
      { header: "note", value: r => r.note },
      { header: "is_anonymous", value: r => r.isAnonymous },
      { header: "check_in_id", value: r => r.id },
      { header: "user_id", value: r => r.userId },
    ]);

    console.log(`[ADMIN] Activity export by ${req.userId}: ${items.length} rows`);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="check-in-activity-${exportTimestamp()}.csv"`
    );
    res.send(csv);
  } catch (error) {
    console.error("Admin export activity error:", error);
    res.status(500).json({ error: "Failed to export activity" });
  }
});

// ==================== DATA EXPORT ====================
//
// Every extraction used to need a developer with a database client. These two
// routes cover the console side of that: a CSV per dataset for day-to-day
// questions, and a full JSON backup that also acts as the safety net for the
// Clear All User Data button.

router.get("/api/admin/export/datasets", requireAdmin, async (_req, res) => {
  res.json({ datasets: EXPORTABLE_DATASETS });
});

router.get("/api/admin/export/:dataset.csv", requireAdmin, async (req, res) => {
  try {
    const dataset = req.params.dataset;
    if (!isExportableDataset(dataset)) {
      return res.status(404).json({ error: "Unknown dataset" });
    }

    const csv = await buildDatasetCsv(dataset);
    // Exports carry names, numbers and check-in notes, so every one is logged.
    console.log(`[ADMIN] Dataset export "${dataset}" by ${req.userId}`);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="check-in-${dataset}-${exportTimestamp()}.csv"`
    );
    res.send(csv);
  } catch (error) {
    console.error("Admin dataset export error:", error);
    res.status(500).json({ error: "Failed to export data" });
  }
});

router.get("/api/admin/export/backup.json", requireAdmin, async (req, res) => {
  try {
    const archive = await buildBackupArchive();

    // Recorded so Clear All User Data can tell whether a backup was actually
    // taken, and refuse to wipe if one wasn't.
    await storage.setSystemSetting("last_backup_at", archive.exportedAt);
    await storage.setSystemSetting("last_backup_by", req.userId || "unknown");

    console.log(
      `[ADMIN] Full backup by ${req.userId}: ` +
        Object.entries(archive.counts)
          .map(([k, v]) => `${k}=${v}`)
          .join(" ")
    );

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="check-in-backup-${exportTimestamp()}.json"`
    );
    res.send(JSON.stringify(archive, null, 2));
  } catch (error) {
    console.error("Admin backup error:", error);
    res.status(500).json({ error: "Failed to build backup" });
  }
});

router.delete("/api/admin/users/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await storage.deleteUser(id);
    res.json({ success: true });
  } catch (error) {
    console.error("Admin delete user error:", error);
    res.status(500).json({ error: "Failed to delete user" });
  }
});

// Admin: edit a user's profile and subscription
router.patch("/api/admin/users/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const target = await storage.getUser(id);
    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }
    if (target.role === "ADMIN") {
      return res.status(403).json({ error: "Cannot edit an admin account" });
    }

    const { firstName, lastName, email, mobile, country, role, mobileVerified, subscription } = req.body;

    // --- User field updates ---
    const userUpdates: Partial<User> = {};

    if (firstName !== undefined) {
      if (typeof firstName !== "string" || !firstName.trim()) {
        return res.status(400).json({ error: "First name cannot be empty" });
      }
      userUpdates.firstName = firstName.trim();
    }
    if (lastName !== undefined) {
      if (typeof lastName !== "string" || !lastName.trim()) {
        return res.status(400).json({ error: "Last name cannot be empty" });
      }
      userUpdates.lastName = lastName.trim();
    }
    if (email !== undefined) {
      userUpdates.email = email === "" || email === null ? null : String(email).trim();
    }
    if (country !== undefined) {
      if (typeof country !== "string" || !country.trim()) {
        return res.status(400).json({ error: "Country cannot be empty" });
      }
      userUpdates.country = country.trim();
    }
    if (mobileVerified !== undefined) {
      userUpdates.mobileVerified = !!mobileVerified;
    }
    if (role !== undefined) {
      // ADMIN is now grantable from the console. Without it there was no way
      // to create a second platform admin, which in turn meant there was
      // nowhere to rotate the shared admin account to — it needed a developer
      // with direct database access.
      const allowedRoles = ["INDIVIDUAL", "ORG_MEMBER", "ORG_ADMIN", "ADMIN"];
      if (!allowedRoles.includes(role)) {
        return res.status(400).json({ error: "Invalid role" });
      }
      if (role === "ADMIN") {
        // Promoting someone hands them every check-in, note and phone number
        // in the system, so require the account to be a usable, verified login
        // rather than a half-finished registration.
        const willBeVerified =
          mobileVerified !== undefined ? !!mobileVerified : target.mobileVerified;
        if (!willBeVerified) {
          return res.status(400).json({
            error:
              "Only a user with a verified mobile number can be made a platform admin. " +
              "Verify their number first, or tick 'Mobile verified' in this dialog.",
          });
        }
        console.warn(
          `[ADMIN] User ${target.id} (${target.mobile}) promoted to platform admin by ${req.userId}`
        );
      }
      userUpdates.role = role;
    }
    if (mobile !== undefined) {
      const trimmed = String(mobile).trim();
      if (!trimmed) {
        return res.status(400).json({ error: "Mobile cannot be empty" });
      }
      if (trimmed !== target.mobile) {
        const existing = await storage.getUserByMobile(trimmed);
        if (existing && existing.id !== id) {
          return res.status(409).json({ error: "Another user already has that mobile number" });
        }
      }
      userUpdates.mobile = trimmed;
    }

    if (Object.keys(userUpdates).length > 0) {
      await storage.updateUser(id, userUpdates);
    }

    // --- Subscription updates (update existing or create if missing) ---
    if (subscription && typeof subscription === "object") {
      const allowedStatuses = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED"];
      // INDIVIDUAL and FAMILY are the current plans; the other two are
      // legacy Stripe ones. Without them an admin could not change the
      // status of any post-migration subscriber, because the modal always
      // sends the plan alongside it.
      const allowedPlans = ["INDIVIDUAL", "FAMILY", "MONTHLY_2", "ANNUAL_20"];
      const { status, plan, trialEndAt, currentPeriodEndAt } = subscription;

      if (status !== undefined && !allowedStatuses.includes(status)) {
        return res.status(400).json({ error: "Invalid subscription status" });
      }
      if (plan !== undefined && plan !== null && !allowedPlans.includes(plan)) {
        return res.status(400).json({ error: "Invalid subscription plan" });
      }

      const subUpdates: Partial<Subscription> = {};
      if (status !== undefined) subUpdates.status = status;
      if (plan !== undefined) subUpdates.plan = plan;
      if (trialEndAt !== undefined) {
        if (trialEndAt === null || trialEndAt === "") {
          subUpdates.trialEndAt = null;
        } else {
          const d = new Date(trialEndAt);
          if (isNaN(d.getTime())) return res.status(400).json({ error: "Invalid trial end date" });
          subUpdates.trialEndAt = d;
        }
      }
      if (currentPeriodEndAt !== undefined) {
        if (currentPeriodEndAt === null || currentPeriodEndAt === "") {
          subUpdates.currentPeriodEndAt = null;
        } else {
          const d = new Date(currentPeriodEndAt);
          if (isNaN(d.getTime())) return res.status(400).json({ error: "Invalid period end date" });
          subUpdates.currentPeriodEndAt = d;
        }
      }

      const existingSub = await storage.getSubscriptionByUser(id);
      if (existingSub) {
        if (Object.keys(subUpdates).length > 0) {
          await storage.updateSubscriptionByUser(id, subUpdates);
        }
      } else {
        // Create if missing, then apply any date fields
        await storage.createSubscription(id, {
          plan: subUpdates.plan ?? undefined,
          status: subUpdates.status ?? undefined,
        });
        const dateUpdates: Partial<Subscription> = {};
        if (subUpdates.trialEndAt !== undefined) dateUpdates.trialEndAt = subUpdates.trialEndAt;
        if (subUpdates.currentPeriodEndAt !== undefined) dateUpdates.currentPeriodEndAt = subUpdates.currentPeriodEndAt;
        if (Object.keys(dateUpdates).length > 0) {
          await storage.updateSubscriptionByUser(id, dateUpdates);
        }
      }
    }

    // Return updated user data mirroring GET /api/admin/users shape
    const updated = await storage.getUser(id);
    if (!updated) {
      return res.status(404).json({ error: "User not found" });
    }
    const { password, ...safeUser } = updated;
    const sub = await storage.getSubscriptionByUser(id);
    res.json({ ...safeUser, subscription: sub || undefined });
  } catch (error) {
    console.error("Admin update user error:", error);
    res.status(500).json({ error: "Failed to update user" });
  }
});

// SMS Logs endpoint for admin
router.get("/api/admin/sms-logs", requireAdmin, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 100;
    const logs = await storage.getSmsLogs(limit);

    // Enrich with user info where available
    const allUsers = await storage.getAllUsers();
    const userMap = new Map(allUsers.map(u => [u.id, u]));

    const enrichedLogs = logs.map(log => {
      const user = log.userId ? userMap.get(log.userId) : null;
      return {
        ...log,
        userName: user ? `${user.firstName} ${user.lastName}` : null,
      };
    });

    res.json(enrichedLogs);
  } catch (error) {
    console.error("Admin get SMS logs error:", error);
    res.status(500).json({ error: "Failed to get SMS logs" });
  }
});

// What the server thinks the time is, so the console can label scheduled
// times with the zone actually in force instead of hard-coding "GMT".
router.get("/api/admin/server-time", requireAdmin, async (_req, res) => {
  res.json({
    ukTime: getUkTimeString(),
    timeZone: "Europe/London",
    abbreviation: getUkTimeZoneAbbreviation(),
    isSummerTime: isUkSummerTime(),
    utcTime: new Date().toISOString(),
  });
});

// Admin: Clear all user data (except admin)
// How recent a backup has to be for the wipe to accept it. Long enough to
// download the file and read the confirmation dialog, short enough that a
// backup from last month doesn't authorise today's deletion.
const BACKUP_FRESHNESS_MS = 60 * 60 * 1000; // 1 hour

// Tells the console whether a backup exists and how old it is, so the danger
// zone can show the state before anything is typed.
router.get("/api/admin/backup-status", requireAdmin, async (_req, res) => {
  try {
    const lastBackupAt = await storage.getSystemSetting("last_backup_at");
    const lastBackupBy = await storage.getSystemSetting("last_backup_by");

    const ageMs = lastBackupAt ? Date.now() - new Date(lastBackupAt).getTime() : null;
    res.json({
      lastBackupAt,
      lastBackupBy,
      ageMs,
      isFresh: ageMs !== null && ageMs >= 0 && ageMs < BACKUP_FRESHNESS_MS,
      freshnessWindowMs: BACKUP_FRESHNESS_MS,
    });
  } catch (error) {
    console.error("Backup status error:", error);
    res.status(500).json({ error: "Failed to read backup status" });
  }
});

router.post("/api/admin/clear-user-data", requireAdmin, async (req, res) => {
  try {
    // This deletes every account, every check-in and every subscription, and
    // it used to do so with no backup, no export and no recovery — two taps
    // from the daily statistics screen. It now refuses unless a full backup
    // was downloaded in the last hour.
    //
    // `skipBackup` is the deliberate override for wiping a test database that
    // has nothing worth keeping. It has to be sent explicitly; the console
    // makes you tick a separate box for it.
    const skipBackup = req.body?.skipBackup === true;

    if (!skipBackup) {
      const lastBackupAt = await storage.getSystemSetting("last_backup_at");
      const ageMs = lastBackupAt ? Date.now() - new Date(lastBackupAt).getTime() : null;
      const isFresh = ageMs !== null && ageMs >= 0 && ageMs < BACKUP_FRESHNESS_MS;

      if (!isFresh) {
        return res.status(412).json({
          error: lastBackupAt
            ? "The last backup is too old to cover this wipe. Download a fresh backup first."
            : "No backup has ever been taken. Download a backup before wiping user data.",
          code: "BACKUP_REQUIRED",
          lastBackupAt,
        });
      }
    }

    const result = await storage.clearAllUserData();
    console.warn(
      `[ADMIN] Clear user data by ${req.userId}: deleted ${result.deletedUsers} users` +
        (skipBackup ? " (backup requirement explicitly skipped)" : "")
    );

    // A backup taken before this wipe describes a database that no longer
    // exists, so it must not also authorise the next one.
    await storage.setSystemSetting("last_backup_at", "");

    res.json({ success: true, deletedUsers: result.deletedUsers });
  } catch (error) {
    console.error("Clear user data error:", error);
    res.status(500).json({ error: "Failed to clear user data" });
  }
});

export default router;
