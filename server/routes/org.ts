import express from "express";
import { storage } from "../storage";
import { requireOrgManager } from "../middleware/roles";
import { forOrgManager } from "../lib/orgVisibility";

const router = express.Router();

router.get("/api/org/dashboard", requireOrgManager, async (req: any, res) => {
  try {
    const user = req.user;
    if (!user.organisationId) {
      return res.status(400).json({ error: "Not assigned to an organisation" });
    }

    const org = await storage.getOrganisation(user.organisationId);
    const stats = await storage.getOrganisationStats(user.organisationId);

    res.json({ organisation: org, stats });
  } catch (error) {
    console.error("Org dashboard error:", error);
    res.status(500).json({ error: "Failed to get dashboard" });
  }
});

router.get("/api/org/members", requireOrgManager, async (req: any, res) => {
  try {
    const user = req.user;
    if (!user.organisationId) {
      return res.status(400).json({ error: "Not assigned to an organisation" });
    }

    const members = await storage.getOrganisationMembers(user.organisationId);
    const checkIns = await storage.getOrganisationCheckIns(user.organisationId);

    const membersWithStatus = members.map(m => {
      const latestCheckIn = checkIns.find(c => c.userId === m.id);
      const { password, ...safeMember } = m;
      return {
        ...safeMember,
        latestCheckIn: latestCheckIn ? forOrgManager(latestCheckIn) : null,
      };
    });

    res.json(membersWithStatus);
  } catch (error) {
    console.error("Org members error:", error);
    res.status(500).json({ error: "Failed to get members" });
  }
});

router.get("/api/org/checkins", requireOrgManager, async (req: any, res) => {
  try {
    const user = req.user;
    if (!user.organisationId) {
      return res.status(400).json({ error: "Not assigned to an organisation" });
    }

    const checkIns = await storage.getOrganisationCheckIns(user.organisationId);
    const members = await storage.getOrganisationMembers(user.organisationId);

    const checkInsWithUser = checkIns.map(c => {
      const member = members.find(m => m.id === c.userId);
      return {
        ...forOrgManager(c),
        userName: member ? `${member.firstName} ${member.lastName}` : "Unknown",
      };
    });

    res.json(checkInsWithUser);
  } catch (error) {
    console.error("Org checkins error:", error);
    res.status(500).json({ error: "Failed to get check-ins" });
  }
});

router.delete("/api/org/members/:memberId", requireOrgManager, async (req: any, res) => {
  try {
    const user = req.user;
    const { memberId } = req.params;

    if (!user.organisationId) {
      return res.status(400).json({ error: "Not assigned to an organisation" });
    }

    const member = await storage.getUser(memberId);
    if (!member || member.organisationId !== user.organisationId) {
      return res.status(404).json({ error: "Member not found in your organisation" });
    }

    await storage.removeUserFromOrganisation(memberId);
    res.json({ success: true });
  } catch (error) {
    console.error("Remove member error:", error);
    res.status(500).json({ error: "Failed to remove member" });
  }
});

// Get current user's organisation
router.get("/api/user/organisation", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const user = await storage.getUser(userId);
    if (!user || !user.organisationId) {
      return res.json(null);
    }

    const org = await storage.getOrganisation(user.organisationId);
    if (!org) {
      return res.json(null);
    }

    res.json({ id: org.id, name: org.name, type: org.type });
  } catch (error) {
    console.error("Get user org error:", error);
    res.status(500).json({ error: "Failed to get organisation" });
  }
});

// Join organisation by invite code (for members)
router.post("/api/org/join", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { inviteCode } = req.body;
    if (!inviteCode) {
      return res.status(400).json({ error: "Invite code required" });
    }

    const org = await storage.getOrganisationByInviteCode(inviteCode.toUpperCase());
    if (!org) {
      return res.status(404).json({ error: "Invalid invite code" });
    }

    const user = await storage.getUser(userId);
    if (user?.organisationId) {
      return res.status(400).json({ error: "Already a member of an organisation" });
    }

    const updated = await storage.addUserToOrganisation(userId, org.id);
    res.json({
      success: true,
      organisationId: org.id,
      organisationName: org.name
    });
  } catch (error) {
    console.error("Join org error:", error);
    res.status(500).json({ error: "Failed to join organisation" });
  }
});

// Leave organisation (for members)
router.post("/api/org/leave", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const user = await storage.getUser(userId);
    if (!user?.organisationId) {
      return res.status(400).json({ error: "Not a member of any organisation" });
    }

    if (user.role === "ORG_MANAGER") {
      return res.status(400).json({ error: "Managers cannot leave their organisation" });
    }

    await storage.removeUserFromOrganisation(userId);
    res.json({ success: true });
  } catch (error) {
    console.error("Leave org error:", error);
    res.status(500).json({ error: "Failed to leave organisation" });
  }
});

export default router;
