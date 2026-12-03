import express from "express";
import { storage } from "../../storage";
import { requireAdmin } from "../../middleware/roles";
import { hashPassword, verifyPassword, isHashed } from "../../password";

const router = express.Router();

// ==================== PLATFORM ADMIN ACCOUNTS ====================
//
// Admin accounts are deliberately filtered out of /api/admin/users so they
// don't skew the statistics, which previously left the console with no view
// of who holds admin at all. These three routes are that view: list, demote,
// and change your own password.

router.get("/api/admin/admins", requireAdmin, async (req, res) => {
  try {
    const allUsers = await storage.getAllUsersIncludingAdmins();
    const admins = allUsers
      .filter(u => u.role === "ADMIN")
      .map(({ password, ...safe }) => ({
        ...safe,
        isCurrentUser: safe.id === req.userId,
        // Flags the account that still has the password that used to be
        // reseeded on every boot, so the console can nag about it.
        usingLegacyDefaultPassword: false as boolean,
      }));

    // Checked per account rather than trusted from the log line at boot.
    for (const admin of admins) {
      const full = allUsers.find(u => u.id === admin.id);
      if (!full) continue;
      admin.usingLegacyDefaultPassword = isHashed(full.password)
        ? await verifyPassword("Admin123!", full.password)
        : full.password === "Admin123!";
    }

    res.json(admins);
  } catch (error) {
    console.error("Get admins error:", error);
    res.status(500).json({ error: "Failed to get admin accounts" });
  }
});

// Change your own admin password. Requires the current password, so a stolen
// session alone can't lock the real owner out.
router.post("/api/admin/change-password", requireAdmin, async (req, res) => {
  try {
    const userId = req.userId!;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ error: "Both the current and the new password are required" });
    }
    if (typeof newPassword !== "string" || newPassword.length < 12) {
      return res
        .status(400)
        .json({ error: "The new password must be at least 12 characters" });
    }
    if (newPassword === currentPassword) {
      return res
        .status(400)
        .json({ error: "The new password must be different from the current one" });
    }
    if (newPassword === "Admin123!") {
      return res
        .status(400)
        .json({ error: "That password was published in the repository. Choose another." });
    }

    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const currentValid = isHashed(user.password)
      ? await verifyPassword(currentPassword, user.password)
      : user.password === currentPassword;
    if (!currentValid) {
      return res.status(401).json({ error: "Your current password isn't right" });
    }

    await storage.updateUserPassword(user.id, await hashPassword(newPassword));
    console.log(`[ADMIN] Admin ${user.id} changed their own password`);
    res.json({ success: true });
  } catch (error) {
    console.error("Admin change password error:", error);
    res.status(500).json({ error: "Failed to change password" });
  }
});

// Demote another admin back to a normal account. The generic user PATCH
// refuses to touch admin accounts, so without this a promotion would be
// irreversible from the console.
router.post("/api/admin/admins/:id/demote", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (id === req.userId) {
      return res.status(400).json({
        error: "You can't remove your own admin access. Ask another admin to do it.",
      });
    }

    const target = await storage.getUser(id);
    if (!target || target.role !== "ADMIN") {
      return res.status(404).json({ error: "Admin account not found" });
    }

    // The bootstrap account is what ensureAdminUser recreates and what the
    // recovery path via ADMIN_PASSWORD targets. Demoting it strands that path.
    if (target.username === "admin") {
      return res.status(400).json({
        error:
          "The built-in 'admin' account can't be demoted — it's the recovery account. " +
          "Change its password instead.",
      });
    }

    const allUsers = await storage.getAllUsersIncludingAdmins();
    if (allUsers.filter(u => u.role === "ADMIN").length <= 1) {
      return res.status(400).json({ error: "You can't remove the last platform admin" });
    }

    const updated = await storage.updateUser(id, { role: "INDIVIDUAL" });
    if (!updated) {
      return res.status(500).json({ error: "Failed to update user" });
    }
    console.warn(`[ADMIN] User ${id} demoted from platform admin by ${req.userId}`);
    res.json({ success: true });
  } catch (error) {
    console.error("Demote admin error:", error);
    res.status(500).json({ error: "Failed to remove admin access" });
  }
});

export default router;
