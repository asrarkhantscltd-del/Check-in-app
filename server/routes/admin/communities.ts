import express from "express";
import type { Community } from "@shared/schema";
import { storage, normalizeMobile, toE164 } from "../../storage";
import { requireAdmin } from "../../middleware/roles";
import { sendInviteSMS } from "../../sms";

const router = express.Router();

// Create community for an organisation (Admin only)
router.post("/api/admin/communities", requireAdmin, async (req, res) => {
  try {
    const { name, description, organisationId, visibilityMode, managerMobile } = req.body;

    if (!name || !organisationId || !visibilityMode) {
      return res.status(400).json({ error: "Name, organisationId, and visibilityMode are required" });
    }

    if (!["ALL_SEE_ALL", "ADMIN_ONLY"].includes(visibilityMode)) {
      return res.status(400).json({ error: "visibilityMode must be ALL_SEE_ALL or ADMIN_ONLY" });
    }

    // Verify organisation exists
    const org = await storage.getOrganisation(organisationId);
    if (!org) {
      return res.status(404).json({ error: "Organisation not found" });
    }

    // Get admin user ID for owner
    const adminUser = await storage.getUserByUsername("admin");
    if (!adminUser) {
      return res.status(500).json({ error: "Admin user not found" });
    }

    const community = await storage.createCommunity({
      name,
      description,
      organisationId,
      ownerUserId: adminUser.id,
      visibilityMode,
    });

    // If manager mobile provided, send manager invite
    if (managerMobile) {
      const normalizedMobile = normalizeMobile(managerMobile);
      const invite = await storage.createManagerInvite(community.id, normalizedMobile);

      // Send SMS with manager claim link
      const appUrl = process.env.APP_URL || "https://app.check-inapp.com";
      const claimLink = `${appUrl}/claim-manager/${invite.token}`;
      await sendInviteSMS(
        toE164(normalizedMobile),
        `You've been invited to manage "${community.name}" on Check-In. Claim your manager role: ${claimLink}`
      );
    }

    res.status(201).json(community);
  } catch (error) {
    console.error("Admin create community error:", error);
    res.status(500).json({ error: "Failed to create community" });
  }
});

// Get all communities (Admin only)
router.get("/api/admin/communities", requireAdmin, async (req, res) => {
  try {
    const orgs = await storage.getAllOrganisations();
    const allCommunities = [];

    for (const org of orgs) {
      const orgCommunities = await storage.getCommunitiesByOrganisation(org.id);

      for (const community of orgCommunities) {
        const members = await storage.getCommunityMembers(community.id);
        const managers = members
          .filter(m => m.role === "MANAGER")
          .map(m => ({
            id: m.user.id,
            firstName: m.user.firstName,
            lastName: m.user.lastName,
            mobile: m.user.mobile,
          }));
        allCommunities.push({
          ...community,
          organisationName: org.name,
          memberCount: members.length,
          managers,
        });
      }
    }

    res.json(allCommunities);
  } catch (error) {
    console.error("Admin get communities error:", error);
    res.status(500).json({ error: "Failed to get communities" });
  }
});

// Get community details (Admin only)
router.get("/api/admin/communities/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const community = await storage.getCommunity(id);

    if (!community) {
      return res.status(404).json({ error: "Community not found" });
    }

    const members = await storage.getCommunityMembers(id);
    const org = community.organisationId ? await storage.getOrganisation(community.organisationId) : null;

    res.json({
      ...community,
      organisationName: org?.name || null,
      members: members.map(m => ({
        id: m.user.id,
        firstName: m.user.firstName,
        lastName: m.user.lastName,
        mobile: m.user.mobile,
        role: m.role,
        joinedAt: m.createdAt,
      })),
    });
  } catch (error) {
    console.error("Admin get community error:", error);
    res.status(500).json({ error: "Failed to get community" });
  }
});

// Update community (Admin only)
router.patch("/api/admin/communities/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, visibilityMode, isActive } = req.body;

    const updates: Partial<Community> = {};
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (visibilityMode !== undefined) {
      if (!["ALL_SEE_ALL", "ADMIN_ONLY"].includes(visibilityMode)) {
        return res.status(400).json({ error: "Invalid visibility mode" });
      }
      updates.visibilityMode = visibilityMode;
    }
    if (isActive !== undefined) updates.isActive = isActive;

    const community = await storage.updateCommunity(id, updates);
    res.json(community);
  } catch (error) {
    console.error("Admin update community error:", error);
    res.status(500).json({ error: "Failed to update community" });
  }
});

// Rotate community invite (Admin only)
router.post("/api/admin/communities/:id/rotate-invite", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const community = await storage.rotateCommunityInvite(id);

    if (!community) {
      return res.status(404).json({ error: "Community not found" });
    }

    res.json({
      success: true,
      inviteCode: community.inviteCode,
      inviteLinkToken: community.inviteLinkToken
    });
  } catch (error) {
    console.error("Admin rotate invite error:", error);
    res.status(500).json({ error: "Failed to rotate invite" });
  }
});

// Send manager invite (Admin only)
router.post("/api/admin/communities/:id/manager-invites", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { mobile } = req.body;

    if (!mobile) {
      return res.status(400).json({ error: "Mobile number is required" });
    }

    const community = await storage.getCommunity(id);
    if (!community) {
      return res.status(404).json({ error: "Community not found" });
    }

    const normalizedMobile = normalizeMobile(mobile);
    const invite = await storage.createManagerInvite(id, normalizedMobile);

    // Send SMS with manager claim link
    const appUrl = process.env.APP_URL || "https://app.check-inapp.com";
    const claimLink = `${appUrl}/claim-manager/${invite.token}`;
    await sendInviteSMS(
      toE164(normalizedMobile),
      `You've been invited to manage "${community.name}" on Check-In. Claim your manager role: ${claimLink}`
    );

    res.status(201).json({
      success: true,
      message: `Manager invite sent to ${mobile}`,
      expiresAt: invite.expiresAt
    });
  } catch (error) {
    console.error("Admin send manager invite error:", error);
    res.status(500).json({ error: "Failed to send manager invite" });
  }
});

// Remove community member (Admin only)
router.delete("/api/admin/communities/:id/members/:userId", requireAdmin, async (req, res) => {
  try {
    const { id, userId: memberId } = req.params;
    const adminUserId = req.userId;

    await storage.removeCommunityMember(id, memberId, adminUserId || "admin");
    res.json({ success: true });
  } catch (error) {
    console.error("Admin remove member error:", error);
    res.status(500).json({ error: "Failed to remove member" });
  }
});

export default router;
