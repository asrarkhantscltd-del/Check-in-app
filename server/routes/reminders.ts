import express from "express";
import { z } from "zod";
import { reminderUpdateSchema, alertSubscriptionCreateSchema, privacySettingsUpdateSchema } from "@shared/schema";
import { storage } from "../storage";
import { requireAuth } from "../auth";

const router = express.Router();

// Reminder preferences routes
router.get("/api/reminders", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const preference = await storage.getReminderPreference(userId);
    res.json(preference || { enabled: true, time: "09:00" });
  } catch (error) {
    console.error("Get reminders error:", error);
    res.status(500).json({ error: "Failed to get reminder preferences" });
  }
});

router.put("/api/reminders", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const data = reminderUpdateSchema.parse(req.body);

    const preference = await storage.upsertReminderPreference(
      userId,
      data.enabled,
      data.time
    );
    res.json(preference);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error("Update reminders error:", error);
    res.status(500).json({ error: "Failed to update reminder preferences" });
  }
});

// V1: Notification preferences routes (spec section 8)
router.get("/api/notification-preferences", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const prefs = await storage.getUserNotificationPreferences(userId);
    // Default to red SMS OFF
    res.json(prefs || { redSmsEnabled: false });
  } catch (error) {
    console.error("Get notification preferences error:", error);
    res.status(500).json({ error: "Failed to get notification preferences" });
  }
});

router.put("/api/notification-preferences", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { redSmsEnabled } = req.body;
    const prefs = await storage.upsertUserNotificationPreferences(userId, { redSmsEnabled });
    res.json(prefs);
  } catch (error) {
    console.error("Update notification preferences error:", error);
    res.status(500).json({ error: "Failed to update notification preferences" });
  }
});

// V1: Helplines API (data-driven, spec section 7)
router.get("/api/helplines", async (req, res) => {
  try {
    const helplines = await storage.getHelplines();
    res.json(helplines);
  } catch (error) {
    console.error("Get helplines error:", error);
    res.status(500).json({ error: "Failed to get helplines" });
  }
});

// Alert subscriptions routes (legacy /api/alerts path — distinct from the newer
// /api/alert-subscriptions resource in routes/alertSubscriptions.ts; both call
// the same storage/alertSubscriptions.ts methods)
router.get("/api/alerts", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    // Ensure all connections have subscriptions (backfill missing ones with active=true)
    const alerts = await storage.ensureAlertSubscriptionsForUser(userId);
    res.json(alerts);
  } catch (error) {
    console.error("Get alerts error:", error);
    res.status(500).json({ error: "Failed to get alert subscriptions" });
  }
});

router.post("/api/alerts", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const data = alertSubscriptionCreateSchema.parse(req.body);

    const alert = await storage.createAlertSubscription({
      subscriberUserId: userId,
      targetUserId: data.targetUserId,
      channel: "SMS",
      active: true,
    });
    res.status(201).json(alert);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error("Create alert error:", error);
    res.status(500).json({ error: "Failed to create alert subscription" });
  }
});

router.put("/api/alerts/:id", requireAuth, async (req, res) => {
  try {
    const { active } = req.body;
    const alert = await storage.toggleAlertSubscription(req.params.id, req.userId!, active);

    if (!alert) {
      return res.status(404).json({ error: "Alert subscription not found" });
    }

    res.json(alert);
  } catch (error) {
    console.error("Update alert error:", error);
    res.status(500).json({ error: "Failed to update alert subscription" });
  }
});

// Privacy settings routes
router.get("/api/privacy", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const settings = await storage.getPrivacySettings(userId);
    if (!settings) {
      // Return default settings
      const defaultSettings = await storage.upsertPrivacySettings(userId, {});
      return res.json(defaultSettings);
    }
    res.json(settings);
  } catch (error) {
    console.error("Get privacy settings error:", error);
    res.status(500).json({ error: "Failed to get privacy settings" });
  }
});

router.put("/api/privacy", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const data = privacySettingsUpdateSchema.parse(req.body);
    const settings = await storage.upsertPrivacySettings(userId, data);
    res.json(settings);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error("Update privacy settings error:", error);
    res.status(500).json({ error: "Failed to update privacy settings" });
  }
});

// Reminder trigger endpoint (for scheduled cron jobs)
router.post("/api/reminders/trigger", async (req, res) => {
  try {
    // This endpoint would be called by a scheduled job
    // For now, just acknowledge the request
    // In production, this would iterate through all users with reminders enabled for the current time
    const { time } = req.body;

    if (!time || !/^\d{2}:\d{2}$/.test(time)) {
      return res.status(400).json({ error: "Valid time in HH:mm format required" });
    }

    console.log(`Reminder trigger called for time: ${time}`);
    // TODO: In production, query users with this reminder time and send SMS

    res.json({
      success: true,
      message: `Reminder trigger processed for ${time}`,
      note: "SMS reminders would be sent to users with this time configured"
    });
  } catch (error) {
    console.error("Reminder trigger error:", error);
    res.status(500).json({ error: "Failed to process reminder trigger" });
  }
});

export default router;
