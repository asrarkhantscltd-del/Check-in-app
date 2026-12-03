import express from "express";
import { storage, normalizeMobile } from "../storage";
import { triggerRedAlert } from "../notifications";
import { forOrgManager } from "../lib/orgVisibility";

const router = express.Router();

// Communities routes
router.get("/api/communities", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    // Get communities the user is a member of
    const communities = await storage.getUserMemberCommunities(userId);

    // Also check if user belongs to an organisation and include it
    const user = await storage.getUser(userId);
    if (user?.organisationId) {
      const org = await storage.getOrganisation(user.organisationId);
      if (org) {
        // Get member count for the organisation
        const orgMembers = await storage.getOrganisationMembers(org.id);
        // Add org as a "community" entry if not already in list
        const orgAsCommunity = {
          id: org.id,
          name: org.name,
          description: null,
          organisationId: org.id,
          inviteCode: org.inviteCode,
          inviteLinkToken: null,
          visibilityMode: "ADMIN_ONLY",
          isActive: true,
          createdAt: org.createdAt,
          memberCount: orgMembers.length,
          role: user.role === "ORG_MANAGER" ? "MANAGER" : "MEMBER",
          isOrganisation: true
        };
        // Only add if not already present
        if (!communities.find(c => c.id === org.id)) {
          communities.unshift(orgAsCommunity as any);
        }
      }
    }

    res.json(communities);
  } catch (error) {
    console.error("Get communities error:", error);
    res.status(500).json({ error: "Failed to get communities" });
  }
});

// Get communities where user is a manager
router.get("/api/communities/managed", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const managedCommunities = await storage.getUserManagedCommunities(userId);
    res.json(managedCommunities);
  } catch (error) {
    console.error("Get managed communities error:", error);
    res.status(500).json({ error: "Failed to get managed communities" });
  }
});

// Join community via invite code (checks both communities and organisations)
router.post("/api/communities/join", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { inviteCode } = req.body;
    if (!inviteCode || typeof inviteCode !== "string") {
      return res.status(400).json({ error: "Invite code is required" });
    }

    // First try to find a community with this invite code
    const community = await storage.getCommunityByInviteCode(inviteCode);
    if (community) {
      const alreadyMember = await storage.isUserInCommunity(userId, community.id);
      if (alreadyMember) {
        return res.status(400).json({ error: "You're already a member of this community" });
      }

      try {
        await storage.joinCommunity(userId, community.id);
      } catch (joinError) {
        if (joinError instanceof Error && joinError.message === "REMOVED_FROM_COMMUNITY") {
          return res.status(403).json({
            error: "You've been removed from this community. Ask a manager to add you back.",
            code: "REMOVED_FROM_COMMUNITY",
          });
        }
        throw joinError;
      }

      const updatedCommunities = await storage.getUserMemberCommunities(userId);
      return res.status(201).json({
        success: true,
        message: `You've joined ${community.name}`,
        community,
        communities: updatedCommunities,
        visibilityMode: community.visibilityMode,
        visibilityExplanation: community.visibilityMode === "ALL_SEE_ALL"
          ? "Your check-ins are visible to all members of this community"
          : "Your check-ins are only visible to community managers"
      });
    }

    // If no community found, try organisation invite code
    const organisation = await storage.getOrganisationByInviteCode(inviteCode);
    if (organisation) {
      const user = await storage.getUser(userId);
      if (user?.organisationId === organisation.id) {
        return res.status(400).json({ error: "You're already a member of this community" });
      }

      await storage.addUserToOrganisation(userId, organisation.id);

      return res.status(201).json({
        success: true,
        message: `You've joined ${organisation.name}`,
        organisation,
        visibilityMode: "ADMIN_ONLY",
        visibilityExplanation: "Your check-ins are visible to community managers"
      });
    }

    return res.status(404).json({ error: "Invalid invite code. Please check and try again." });
  } catch (error) {
    console.error("Join community error:", error);
    res.status(500).json({ error: "Failed to join community" });
  }
});

// Join community via invite link token
router.get("/api/communities/join/:token", async (req, res) => {
  try {
    const { token } = req.params;
    const community = await storage.getCommunityByLinkToken(token);

    if (!community || !community.isActive) {
      return res.status(404).json({ error: "Invalid or expired invite link" });
    }

    res.json({
      community: {
        id: community.id,
        name: community.name,
        description: community.description,
        visibilityMode: community.visibilityMode,
        visibilityExplanation: community.visibilityMode === "ALL_SEE_ALL"
          ? "Your check-ins will be visible to all members of this community"
          : "Your check-ins will only be visible to community managers"
      }
    });
  } catch (error) {
    console.error("Get community by link token error:", error);
    res.status(500).json({ error: "Failed to get community info" });
  }
});

// Get community details
router.get("/api/communities/:id", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { id } = req.params;
    const community = await storage.getCommunity(id);

    // If not found as community, check if it's an organisation
    if (!community) {
      const org = await storage.getOrganisation(id);
      if (org) {
        // Check if user is a member of this organisation
        const user = await storage.getUser(userId);
        if (!user || user.organisationId !== id) {
          return res.status(403).json({ error: "You are not a member of this organisation" });
        }

        const orgMembers = await storage.getOrganisationMembers(id);
        return res.json({
          id: org.id,
          name: org.name,
          description: null,
          organisationId: org.id,
          inviteCode: org.inviteCode,
          inviteLinkToken: null,
          visibilityMode: "ADMIN_ONLY",
          isActive: true,
          createdAt: org.createdAt,
          memberCount: orgMembers.length,
          role: user.role === "ORG_MANAGER" ? "MANAGER" : "MEMBER",
          isOrganisation: true,
          visibilityExplanation: "Only managers can see members' check-ins"
        });
      }
      return res.status(404).json({ error: "Community not found" });
    }

    const membership = await storage.getCommunityMembership(userId, id);
    if (!membership) {
      return res.status(403).json({ error: "You are not a member of this community" });
    }

    const members = await storage.getCommunityMembers(id);

    res.json({
      ...community,
      memberCount: members.length,
      role: membership.role,
      visibilityExplanation: community.visibilityMode === "ALL_SEE_ALL"
        ? "All members can see each other's check-ins"
        : "Only managers can see members' check-ins"
    });
  } catch (error) {
    console.error("Get community error:", error);
    res.status(500).json({ error: "Failed to get community" });
  }
});

// Get community feed
router.get("/api/communities/:id/feed", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { id } = req.params;

    // Check if user is a member (community or organisation)
    const membership = await storage.getCommunityMembership(userId, id);
    if (!membership) {
      // Check if it's an organisation
      const user = await storage.getUser(userId);
      if (!user || user.organisationId !== id) {
        return res.status(403).json({ error: "You are not a member of this community" });
      }
      // User is in the organisation - get organisation feed. A manager sees
      // other people's rows here, so those are stripped to status only.
      const orgFeed = await storage.getOrganisationFeed(id, userId);
      const enrichedFeed = await Promise.all(orgFeed.map(async (checkIn) => {
        const checkInUser = await storage.getUser(checkIn.userId);
        const visible = checkIn.userId === userId ? checkIn : forOrgManager(checkIn);
        return {
          ...visible,
          userName: checkInUser ? `${checkInUser.firstName} ${checkInUser.lastName}` : "Unknown",
          userAvatar: checkInUser?.avatarUrl || null,
        };
      }));
      return res.json(enrichedFeed);
    }

    const feed = await storage.getCommunityFeed(id, userId);

    // Enrich with user info
    const enrichedFeed = await Promise.all(feed.map(async (checkIn) => {
      const user = await storage.getUser(checkIn.userId);
      return {
        ...checkIn,
        userName: user ? `${user.firstName} ${user.lastName}` : "Unknown",
        userAvatar: user?.avatarUrl || null,
      };
    }));

    res.json(enrichedFeed);
  } catch (error) {
    console.error("Get community feed error:", error);
    res.status(500).json({ error: "Failed to get community feed" });
  }
});

// Get community members
router.get("/api/communities/:id/members", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { id } = req.params;
    const community = await storage.getCommunity(id);

    // If not found as community, check if it's an organisation
    if (!community) {
      const org = await storage.getOrganisation(id);
      if (org) {
        const user = await storage.getUser(userId);
        if (!user || user.organisationId !== id) {
          return res.status(403).json({ error: "You are not a member of this organisation" });
        }

        // Organisations use ADMIN_ONLY visibility - non-managers see empty list
        if (user.role !== "ORG_MANAGER") {
          return res.json([]);
        }

        const orgMembers = await storage.getOrganisationMembers(id);
        const safeMembers = orgMembers.map(m => ({
          id: m.id,
          firstName: m.firstName,
          lastName: m.lastName,
          avatarUrl: m.avatarUrl,
          role: m.role === "ORG_MANAGER" ? "MANAGER" : "MEMBER",
          joinedAt: m.createdAt,
        }));
        return res.json(safeMembers);
      }
      return res.status(404).json({ error: "Community not found" });
    }

    const membership = await storage.getCommunityMembership(userId, id);
    if (!membership) {
      return res.status(403).json({ error: "You are not a member of this community" });
    }

    // If visibility mode is ADMIN_ONLY and user is not a manager, return limited info
    if (community.visibilityMode === "ADMIN_ONLY" && membership.role !== "MANAGER") {
      return res.json([]);
    }

    const members = await storage.getCommunityMembers(id);

    const safeMembers = members.map(m => ({
      id: m.user.id,
      firstName: m.user.firstName,
      lastName: m.user.lastName,
      avatarUrl: m.user.avatarUrl,
      role: m.role,
      joinedAt: m.createdAt,
    }));

    res.json(safeMembers);
  } catch (error) {
    console.error("Get community members error:", error);
    res.status(500).json({ error: "Failed to get community members" });
  }
});

// Create community check-in
router.post("/api/communities/:id/checkins", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { id } = req.params;
    const { status, note, imageUrl } = req.body;

    if (!status || !["GREEN", "AMBER", "RED"].includes(status)) {
      return res.status(400).json({ error: "Valid status (GREEN, AMBER, RED) is required" });
    }

    const membership = await storage.getCommunityMembership(userId, id);
    if (!membership) {
      return res.status(403).json({ error: "You are not a member of this community" });
    }

    const checkIn = await storage.createCheckIn({
      userId,
      communityId: id,
      status,
      note: note || null,
      imageUrl: imageUrl || null,
      isAnonymous: false,
    });

    // A check-in is a check-in wherever it was made. This path did neither of
    // these, so pressing the red button inside a community alerted nobody and
    // still left the person marked as having missed their check-in.
    if (status === "RED") {
      const user = await storage.getUser(userId);
      if (user) {
        const result = await triggerRedAlert(user, checkIn);
        console.log(`[CHECK-IN] Red alert triggered from community ${id}: ${result.success ? "sent" : "failed"}`);
      }
    }

    await storage.cancelScheduledJobsForUser(userId, "MISSED_CHECKIN_CHECK");
    await storage.cancelNotificationEventsForUser(userId, "MISSED_CHECKIN");

    res.status(201).json(checkIn);
  } catch (error) {
    console.error("Create community check-in error:", error);
    res.status(500).json({ error: "Failed to create check-in" });
  }
});

// Rotate community invite (manager only)
router.post("/api/communities/:id/rotate-invite", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { id } = req.params;
    const membership = await storage.getCommunityMembership(userId, id);
    if (!membership || membership.role !== "MANAGER") {
      return res.status(403).json({ error: "Manager access required" });
    }

    const community = await storage.rotateCommunityInvite(id);
    res.json({
      success: true,
      inviteCode: community?.inviteCode,
      inviteLinkToken: community?.inviteLinkToken
    });
  } catch (error) {
    console.error("Rotate invite error:", error);
    res.status(500).json({ error: "Failed to rotate invite" });
  }
});

// Remove community member (manager only)
router.delete("/api/communities/:id/members/:memberId", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { id, memberId } = req.params;
    const membership = await storage.getCommunityMembership(userId, id);
    if (!membership || membership.role !== "MANAGER") {
      return res.status(403).json({ error: "Manager access required" });
    }

    // Cannot remove yourself
    if (memberId === userId) {
      return res.status(400).json({ error: "You cannot remove yourself" });
    }

    await storage.removeCommunityMember(id, memberId, userId);
    res.json({ success: true });
  } catch (error) {
    console.error("Remove member error:", error);
    res.status(500).json({ error: "Failed to remove member" });
  }
});

// Leave community
router.post("/api/communities/:id/leave", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { id } = req.params;
    const membership = await storage.getCommunityMembership(userId, id);
    if (!membership) {
      return res.status(400).json({ error: "You are not a member of this community" });
    }

    await storage.leaveCommunity(id, userId);
    res.json({ success: true });
  } catch (error) {
    console.error("Leave community error:", error);
    res.status(500).json({ error: "Failed to leave community" });
  }
});

// Claim manager invite
router.post("/api/claim-manager/:token", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { token } = req.params;
    const invite = await storage.getManagerInviteByToken(token);

    if (!invite) {
      return res.status(404).json({ error: "Invalid or expired manager invite" });
    }

    if (invite.claimedAt) {
      return res.status(400).json({ error: "This invite has already been claimed" });
    }

    // Verify user's mobile matches the invite
    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const normalizedUserMobile = normalizeMobile(user.mobile);
    if (normalizedUserMobile !== invite.mobile) {
      return res.status(403).json({ error: "This invite was sent to a different mobile number" });
    }

    const claimed = await storage.claimManagerInvite(token, userId);
    if (!claimed) {
      return res.status(500).json({ error: "Failed to claim manager invite" });
    }

    const community = await storage.getCommunity(invite.communityId);
    res.json({
      success: true,
      message: `You are now a manager of ${community?.name}`,
      community
    });
  } catch (error) {
    console.error("Claim manager invite error:", error);
    res.status(500).json({ error: "Failed to claim manager invite" });
  }
});

// Get manager invite info (for claim page)
router.get("/api/claim-manager/:token", async (req, res) => {
  try {
    const { token } = req.params;
    const invite = await storage.getManagerInviteByToken(token);

    if (!invite) {
      return res.status(404).json({ error: "Invalid or expired manager invite" });
    }

    if (invite.claimedAt) {
      return res.status(400).json({ error: "This invite has already been claimed" });
    }

    const community = await storage.getCommunity(invite.communityId);
    res.json({
      communityName: community?.name,
      communityDescription: community?.description,
      expiresAt: invite.expiresAt,
    });
  } catch (error) {
    console.error("Get manager invite info error:", error);
    res.status(500).json({ error: "Failed to get invite info" });
  }
});

export default router;
