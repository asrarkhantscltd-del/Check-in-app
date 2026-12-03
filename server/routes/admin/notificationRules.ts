import express from "express";
import { z } from "zod";
import { notificationRuleUpdateSchema } from "@shared/schema";
import { storage } from "../../storage";
import { requireAdmin } from "../../middleware/roles";
import { runManualDailyReminders, runManualMissedCheckInAlerts } from "../../scheduler";
import { previewDailyReminders, previewMissedCheckInAlerts } from "../../notifications";

const router = express.Router();

// ==================== ADMIN NOTIFICATION RULES ROUTES ====================

router.get("/api/admin/notification-rules", requireAdmin, async (req, res) => {
  try {
    const rules = await storage.getNotificationRules();
    res.json(rules);
  } catch (error) {
    console.error("Get notification rules error:", error);
    res.status(500).json({ error: "Failed to get notification rules" });
  }
});

// Get a specific notification rule
router.get("/api/admin/notification-rules/:alertType", requireAdmin, async (req, res) => {
  try {
    const rule = await storage.getNotificationRule(req.params.alertType);
    if (!rule) {
      return res.status(404).json({ error: "Rule not found" });
    }

    res.json(rule);
  } catch (error) {
    console.error("Get notification rule error:", error);
    res.status(500).json({ error: "Failed to get notification rule" });
  }
});

// Update a notification rule (admin only)
router.patch("/api/admin/notification-rules/:alertType", requireAdmin, async (req, res) => {
  try {
    const userId = req.userId;
    const updates = notificationRuleUpdateSchema.parse(req.body);
    const rule = await storage.upsertNotificationRule(req.params.alertType, {
      ...updates,
      updatedByAdminId: userId,
    });

    res.json(rule);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error("Update notification rule error:", error);
    res.status(500).json({ error: "Failed to update notification rule" });
  }
});

// Manually trigger daily reminders (admin only)
router.post("/api/admin/trigger-daily-reminders", requireAdmin, async (req, res) => {
  try {
    // Dry run by default is not possible without breaking older admin builds
    // that POST with no body, so the live send stays the default and the
    // preview is opt-in. The console always previews first.
    if (req.body?.dryRun === true) {
      const preview = await previewDailyReminders();
      return res.json({ success: true, ...preview });
    }

    const result = await runManualDailyReminders();
    console.warn(
      `[ADMIN] Live daily reminders triggered by ${req.userId}: ` +
        `processed ${result.processed}, sent ${result.sent}`
    );
    res.json({ success: true, dryRun: false, ...result });
  } catch (error) {
    console.error("Trigger daily reminders error:", error);
    res.status(500).json({ error: "Failed to trigger daily reminders" });
  }
});

// Manually trigger missed check-in alerts (admin only)
router.post("/api/admin/trigger-missed-checkin-alerts", requireAdmin, async (req, res) => {
  try {
    if (req.body?.dryRun === true) {
      const preview = await previewMissedCheckInAlerts();
      return res.json({ success: true, ...preview });
    }

    const result = await runManualMissedCheckInAlerts();
    console.warn(
      `[ADMIN] Live missed check-in alerts triggered by ${req.userId}: ` +
        `processed ${result.processed}, sent ${result.sent}`
    );
    res.json({ success: true, dryRun: false, ...result });
  } catch (error) {
    console.error("Trigger missed check-in alerts error:", error);
    res.status(500).json({ error: "Failed to trigger missed check-in alerts" });
  }
});

export default router;
