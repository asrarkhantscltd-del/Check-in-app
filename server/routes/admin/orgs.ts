import express from "express";
import { storage } from "../../storage";
import { requireAdmin } from "../../middleware/roles";

const router = express.Router();

// Organisation management routes (Admin only for creation)
router.get("/api/admin/organisations", requireAdmin, async (req, res) => {
  try {
    const orgs = await storage.getAllOrganisations();
    const orgsWithStats = await Promise.all(
      orgs.map(async (org) => {
        const stats = await storage.getOrganisationStats(org.id);
        const members = await storage.getOrganisationMembers(org.id);
        const managers = members
          .filter(m => m.role === "ORG_MANAGER")
          .map(({ password, ...rest }) => rest);
        return { ...org, stats, managers };
      })
    );
    res.json(orgsWithStats);
  } catch (error) {
    console.error("Admin get organisations error:", error);
    res.status(500).json({ error: "Failed to get organisations" });
  }
});

router.post("/api/admin/organisations", requireAdmin, async (req, res) => {
  try {
    const { name, type } = req.body;
    if (!name || !type) {
      return res.status(400).json({ error: "Name and type are required" });
    }
    const org = await storage.createOrganisation(name, type);
    res.json(org);
  } catch (error) {
    console.error("Admin create organisation error:", error);
    res.status(500).json({ error: "Failed to create organisation" });
  }
});

router.get("/api/admin/organisations/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const org = await storage.getOrganisation(id);
    if (!org) {
      return res.status(404).json({ error: "Organisation not found" });
    }
    const members = await storage.getOrganisationMembers(id);
    const stats = await storage.getOrganisationStats(id);
    const safeMem = members.map(({ password, ...rest }) => rest);
    res.json({ ...org, members: safeMem, stats });
  } catch (error) {
    console.error("Admin get organisation error:", error);
    res.status(500).json({ error: "Failed to get organisation" });
  }
});

router.post("/api/admin/organisations/:id/managers", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.body;

    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // The console can now offer a wider list of candidates than the old
    // "INDIVIDUAL with no organisation" filter, so guard here instead:
    // making a platform admin an org manager would silently strip their
    // admin role, since this overwrites role outright.
    if (user.role === "ADMIN") {
      return res.status(400).json({
        error: "A platform admin can't also be an organisation manager.",
      });
    }

    const organisation = await storage.getOrganisation(id);
    if (!organisation) {
      return res.status(404).json({ error: "Organisation not found" });
    }

    await storage.addUserToOrganisation(userId, id);
    const updated = await storage.updateUser(userId, { role: "ORG_MANAGER" });

    res.json({ success: true, user: updated });
  } catch (error) {
    console.error("Admin add org manager error:", error);
    res.status(500).json({ error: "Failed to add manager" });
  }
});

export default router;
