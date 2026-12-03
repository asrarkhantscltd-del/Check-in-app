import express from "express";
import { storage } from "../../storage";
import { requireAdmin } from "../../middleware/roles";

const router = express.Router();

// ==================== SYSTEM SETTINGS ROUTES ====================

// Admin: Get all system settings
router.get("/api/admin/system-settings", requireAdmin, async (req, res) => {
  try {
    const settings = await storage.getAllSystemSettings();
    res.json(settings);
  } catch (error) {
    console.error("Get system settings error:", error);
    res.status(500).json({ error: "Failed to get system settings" });
  }
});

// Admin: Update a system setting
router.put("/api/admin/system-settings/:key", requireAdmin, async (req, res) => {
  try {
    const { key } = req.params;
    const { value } = req.body;

    if (!value || typeof value !== "string") {
      return res.status(400).json({ error: "Value is required" });
    }

    // Validate specific settings
    if (key === "default_theme" && !["system", "light", "dark"].includes(value)) {
      return res.status(400).json({ error: "Invalid theme value. Must be system, light, or dark" });
    }

    await storage.setSystemSetting(key, value);
    res.json({ key, value });
  } catch (error) {
    console.error("Update system setting error:", error);
    res.status(500).json({ error: "Failed to update system setting" });
  }
});

export default router;
