import express from "express";
import { storage } from "../../storage";
import { requireAdmin } from "../../middleware/roles";

const router = express.Router();

// ==================== MESSAGE TEMPLATES API ENDPOINTS ====================

// Get all message templates (admin only)
router.get("/api/admin/message-templates", requireAdmin, async (req, res) => {
  try {
    const templates = await storage.getAllMessageTemplates();
    res.json(templates);
  } catch (error) {
    console.error("Get message templates error:", error);
    res.status(500).json({ error: "Failed to get message templates" });
  }
});

// Get single message template by type (admin only)
router.get("/api/admin/message-templates/:type", requireAdmin, async (req, res) => {
  try {
    const { type } = req.params;
    const template = await storage.getMessageTemplate(type);

    if (!template) {
      return res.status(404).json({ error: "Template not found" });
    }

    res.json(template);
  } catch (error) {
    console.error("Get message template error:", error);
    res.status(500).json({ error: "Failed to get message template" });
  }
});

// Update message template (admin only)
router.patch("/api/admin/message-templates/:type", requireAdmin, async (req, res) => {
  try {
    const { type } = req.params;
    const userId = req.userId;
    const { template: templateText, isActive } = req.body;

    const existing = await storage.getMessageTemplate(type);
    if (!existing) {
      return res.status(404).json({ error: "Template not found" });
    }

    const updates: any = { updatedBy: userId };
    if (templateText !== undefined) updates.template = templateText;
    if (isActive !== undefined) updates.isActive = isActive;

    const updated = await storage.updateMessageTemplate(type, updates);
    res.json(updated);
  } catch (error) {
    console.error("Update message template error:", error);
    res.status(500).json({ error: "Failed to update message template" });
  }
});

// Reset template to default (admin only)
router.post("/api/admin/message-templates/:type/reset", requireAdmin, async (req, res) => {
  try {
    const { type } = req.params;
    const userId = req.userId;

    const existing = await storage.getMessageTemplate(type);
    if (!existing) {
      return res.status(404).json({ error: "Template not found" });
    }

    const updated = await storage.updateMessageTemplate(type, {
      template: existing.defaultTemplate,
      updatedBy: userId,
    });

    res.json(updated);
  } catch (error) {
    console.error("Reset message template error:", error);
    res.status(500).json({ error: "Failed to reset message template" });
  }
});

export default router;
