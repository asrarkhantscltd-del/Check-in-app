import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage, normalizeMobile, toE164 } from "./storage";
import { z } from "zod";
import { notificationRuleUpdateSchema, Community, type User, type Subscription } from "@shared/schema";
import { sendInviteSMS, sendSMS } from "./sms";
import { triggerRedAlert } from "./notifications";
import { runManualDailyReminders, runManualMissedCheckInAlerts } from "./scheduler";
import { previewDailyReminders, previewMissedCheckInAlerts } from "./notifications";
import { requireAuth } from "./auth";
import { requireAdmin } from "./middleware/roles";
import { forOrgManager } from "./lib/orgVisibility";
// Password hashing lives in ./password so the admin bootstrap in storage.ts can
// share it rather than keeping a second, divergent copy.
import { hashPassword, verifyPassword, isHashed } from "./password";
import { estimateRevenue } from "./pricing";
import {
  toCsv,
  buildDatasetCsv,
  buildBackupArchive,
  exportTimestamp,
  isExportableDataset,
  EXPORTABLE_DATASETS,
} from "./export";
import { getUkTimeZoneAbbreviation, getUkTimeString, isUkSummerTime } from "./time";

// Registers every endpoint not yet migrated to server/routes/*. Shrinks over the course
// of the clean-rebuild split (see server/routes/index.ts) until this file is deleted.
// The maintenance-status, health, and three global /api gates that used to live at the
// top of this function have already moved to server/routes/system.ts and
// server/middleware/{maintenanceGate,userExistsGate,retiredBilling}.ts.
export async function registerLegacyRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  // Auth routes (username-availability, check-mobile, register/start/verify-otp/
  // complete/verify/resend, verify, resend-code, login, forgot-password,
  // reset-password, user/welcome-seen, DELETE /api/account) moved to
  // server/routes/auth.ts.

  // Check-ins/cares/feed/users-checkins routes moved to
  // server/routes/checkins.ts (includes the GET /api/cares/:checkInId auth bug fix).

  // Connections + /api/invites/:id/accept routes moved to
  // server/routes/connections.ts.

  // Alert subscriptions routes moved to server/routes/alertSubscriptions.ts
  // (includes the connection-check bug fix).

  // Communities routes
  app.get("/api/communities", async (req, res) => {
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
  app.get("/api/communities/managed", async (req, res) => {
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
  app.post("/api/communities/join", async (req, res) => {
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
  app.get("/api/communities/join/:token", async (req, res) => {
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
  app.get("/api/communities/:id", async (req, res) => {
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
  app.get("/api/communities/:id/feed", async (req, res) => {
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
  app.get("/api/communities/:id/members", async (req, res) => {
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
  app.post("/api/communities/:id/checkins", async (req, res) => {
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
  app.post("/api/communities/:id/rotate-invite", async (req, res) => {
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
  app.delete("/api/communities/:id/members/:memberId", async (req, res) => {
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
  app.post("/api/communities/:id/leave", async (req, res) => {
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

  // Invite routes (POST /api/invites, pending, resend, GET /:inviteId) moved to
  // server/routes/invites.ts. (/api/invites/:inviteId/billing moved to
  // server/routes/billing.ts along with the rest of the billing area.)

  // User profile routes (GET /api/users/me, PUT /api/user/profile,
  // GET /api/account-state) moved to server/routes/users.ts.

  // Subscription, Stripe checkout/webhook, RevenueCat webhook/sync routes moved
  // to server/routes/billing.ts.

  // Reminders/notification-preferences/helplines/alerts/privacy routes moved to
  // server/routes/reminders.ts.

  // Admin routes
  app.get("/api/admin/stats", requireAdmin, async (req, res) => {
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

  app.get("/api/admin/users", requireAdmin, async (req, res) => {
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

  app.get("/api/admin/activity", requireAdmin, async (req, res) => {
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
  app.get("/api/admin/activity/search", requireAdmin, async (req, res) => {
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
  app.get("/api/admin/activity/export.csv", requireAdmin, async (req, res) => {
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

  app.get("/api/admin/export/datasets", requireAdmin, async (_req, res) => {
    res.json({ datasets: EXPORTABLE_DATASETS });
  });

  app.get("/api/admin/export/:dataset.csv", requireAdmin, async (req, res) => {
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

  app.get("/api/admin/export/backup.json", requireAdmin, async (req, res) => {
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

  app.delete("/api/admin/users/:id", requireAdmin, async (req, res) => {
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
  app.patch("/api/admin/users/:id", requireAdmin, async (req, res) => {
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

  // Organisation management routes (Admin only for creation)
  app.get("/api/admin/organisations", requireAdmin, async (req, res) => {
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

  app.post("/api/admin/organisations", requireAdmin, async (req, res) => {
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

  app.get("/api/admin/organisations/:id", requireAdmin, async (req, res) => {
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

  app.post("/api/admin/organisations/:id/managers", requireAdmin, async (req, res) => {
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

  // Create community for an organisation (Admin only)
  app.post("/api/admin/communities", requireAdmin, async (req, res) => {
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
  app.get("/api/admin/communities", requireAdmin, async (req, res) => {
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
  app.get("/api/admin/communities/:id", requireAdmin, async (req, res) => {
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
  app.patch("/api/admin/communities/:id", requireAdmin, async (req, res) => {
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
  app.post("/api/admin/communities/:id/rotate-invite", requireAdmin, async (req, res) => {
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
  app.post("/api/admin/communities/:id/manager-invites", requireAdmin, async (req, res) => {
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
  app.delete("/api/admin/communities/:id/members/:userId", requireAdmin, async (req, res) => {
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

  // Claim manager invite
  app.post("/api/claim-manager/:token", async (req, res) => {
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
  app.get("/api/claim-manager/:token", async (req, res) => {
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

  // SMS Logs endpoint for admin
  app.get("/api/admin/sms-logs", requireAdmin, async (req, res) => {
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

  // Org-manager routes (dashboard, members, checkins, remove member,
  // user/organisation, join, leave) moved to server/routes/org.ts.

  // Reminder trigger endpoint (for scheduled cron jobs)
  app.post("/api/reminders/trigger", async (req, res) => {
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

  // ==================== NOTIFICATION INBOX ROUTES ====================
  
  // Get user's in-app notifications
  app.get("/api/notifications", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const notifications = await storage.getInAppNotificationsForUser(userId);
      const unreadCount = await storage.getUnreadNotificationCount(userId);
      
      res.json({ notifications, unreadCount });
    } catch (error) {
      console.error("Get notifications error:", error);
      res.status(500).json({ error: "Failed to get notifications" });
    }
  });
  
  // Get unread notification count
  app.get("/api/notifications/unread-count", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const count = await storage.getUnreadNotificationCount(userId);
      res.json({ count });
    } catch (error) {
      console.error("Get unread count error:", error);
      res.status(500).json({ error: "Failed to get unread count" });
    }
  });
  
  // Mark notification as read
  app.post("/api/notifications/:id/read", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const notification = await storage.markNotificationAsRead(req.params.id, userId);
      if (!notification) {
        return res.status(404).json({ error: "Notification not found" });
      }
      
      res.json(notification);
    } catch (error) {
      console.error("Mark notification read error:", error);
      res.status(500).json({ error: "Failed to mark notification as read" });
    }
  });
  
  // Mark all notifications as read
  app.post("/api/notifications/read-all", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      await storage.markAllNotificationsAsRead(userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Mark all read error:", error);
      res.status(500).json({ error: "Failed to mark all as read" });
    }
  });
  
  // Delete a notification
  app.delete("/api/notifications/:id", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      await storage.deleteInAppNotification(req.params.id, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete notification error:", error);
      res.status(500).json({ error: "Failed to delete notification" });
    }
  });

  // ==================== SYSTEM SETTINGS ROUTES ====================
  
  // Public endpoint: Get default theme (no auth required)
  app.get("/api/system/default-theme", async (req, res) => {
    try {
      const defaultTheme = await storage.getSystemSetting("default_theme");
      res.json({ defaultTheme: defaultTheme || "system" });
    } catch (error) {
      console.error("Get default theme error:", error);
      res.json({ defaultTheme: "system" }); // Fallback to system
    }
  });

  // ==================== PLATFORM ADMIN ACCOUNTS ====================
  //
  // Admin accounts are deliberately filtered out of /api/admin/users so they
  // don't skew the statistics, which previously left the console with no view
  // of who holds admin at all. These three routes are that view: list, demote,
  // and change your own password.

  app.get("/api/admin/admins", requireAdmin, async (req, res) => {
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
  app.post("/api/admin/change-password", requireAdmin, async (req, res) => {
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
  app.post("/api/admin/admins/:id/demote", requireAdmin, async (req, res) => {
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

  // Admin: Get all system settings
  app.get("/api/admin/system-settings", requireAdmin, async (req, res) => {
    try {
      const settings = await storage.getAllSystemSettings();
      res.json(settings);
    } catch (error) {
      console.error("Get system settings error:", error);
      res.status(500).json({ error: "Failed to get system settings" });
    }
  });

  // Admin: Update a system setting
  app.put("/api/admin/system-settings/:key", requireAdmin, async (req, res) => {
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

  // ==================== ADMIN DISCOUNT CODES ROUTES ====================
  
  // Get all discount codes (admin only)
  app.get("/api/admin/discount-codes", requireAdmin, async (req, res) => {
    try {
      const codes = await storage.getAllDiscountCodes();
      res.json(codes);
    } catch (error) {
      console.error("Get discount codes error:", error);
      res.status(500).json({ error: "Failed to get discount codes" });
    }
  });

  // Create a new discount code (admin only)
  //
  // Closed off deliberately. Discount codes are only ever applied and counted
  // inside the Stripe checkout webhook, and web purchasing has been retired —
  // subscriptions are sold as in-app purchases through the App Store and Play
  // Store via RevenueCat, which never sees these codes. A code created here
  // would reduce nobody's price, so the form used to accept input and produce
  // something inert.
  //
  // Listing, deactivating and deleting stay available for the grandfathered
  // Stripe subscribers who still have live codes.
  app.post("/api/admin/discount-codes", requireAdmin, async (req, res) => {
    try {
      const userId = req.userId!;
      const { code, percentOff, description, maxUses, validFrom, validUntil, isActive } = req.body;

      // 410 Gone rather than 403: the capability existed and has been withdrawn.
      // ALLOW_LEGACY_STRIPE_DISCOUNTS=true reopens it if a grandfathered Stripe
      // subscriber genuinely needs a new code.
      if (process.env.ALLOW_LEGACY_STRIPE_DISCOUNTS !== "true") {
        return res.status(410).json({
          error:
            "Discount codes only apply to Stripe web checkout, which has been retired. " +
            "A code created here would not reduce anyone's price. Use promotional offers " +
            "in App Store Connect and promo codes in Google Play Console instead, or set a " +
            "user's trial end date forward in the Users tab to give one person free access.",
          code: "DISCOUNTS_LEGACY_ONLY",
        });
      }

      if (!code || !percentOff) {
        return res.status(400).json({ error: "Code and percentage are required" });
      }

      if (percentOff < 1 || percentOff > 100) {
        return res.status(400).json({ error: "Percentage must be between 1 and 100" });
      }

      // Check if code already exists
      const existing = await storage.getDiscountCodeByCode(code);
      if (existing) {
        return res.status(400).json({ error: "Discount code already exists" });
      }

      // Create Stripe coupon and promotion code
      let stripeCouponId: string | undefined;
      let stripePromotionCodeId: string | undefined;
      
      try {
        const { stripe } = await import("./stripe");
        if (stripe) {
          // Create Stripe coupon
          const coupon = await stripe.coupons.create({
            percent_off: percentOff,
            duration: 'forever',
            metadata: { code: code.toUpperCase() }
          });
          stripeCouponId = coupon.id;

          // Create promotion code using new API format
          const promoParams: any = {
            promotion: {
              type: 'coupon',
              coupon: coupon.id
            },
            code: code.toUpperCase(),
            active: isActive !== false,
          };
          if (maxUses) {
            promoParams.max_redemptions = maxUses;
          }
          if (validUntil) {
            promoParams.expires_at = Math.floor(new Date(validUntil).getTime() / 1000);
          }
          const promotionCode = await stripe.promotionCodes.create(promoParams);
          stripePromotionCodeId = promotionCode.id;
        }
      } catch (stripeError) {
        console.error("[STRIPE] Failed to create coupon:", stripeError);
        // Continue without Stripe integration - code will work locally
      }

      const discountCode = await storage.createDiscountCode({
        code: code.toUpperCase(),
        percentOff,
        description: description || null,
        maxUses: maxUses || null,
        validFrom: validFrom ? new Date(validFrom) : null,
        validUntil: validUntil ? new Date(validUntil) : null,
        isActive: isActive !== false,
        stripeCouponId: stripeCouponId || null,
        stripePromotionCodeId: stripePromotionCodeId || null,
        createdBy: userId,
      });

      res.json(discountCode);
    } catch (error) {
      console.error("Create discount code error:", error);
      res.status(500).json({ error: "Failed to create discount code" });
    }
  });

  // Update a discount code (admin only)
  app.patch("/api/admin/discount-codes/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { isActive, maxUses, validUntil } = req.body;

      const discountCode = await storage.getDiscountCodeById(id);
      if (!discountCode) {
        return res.status(404).json({ error: "Discount code not found" });
      }

      // Update Stripe promotion code if exists
      if (discountCode.stripePromotionCodeId && isActive !== undefined) {
        try {
          const { stripe } = await import("./stripe");
          if (stripe) {
            await stripe.promotionCodes.update(discountCode.stripePromotionCodeId, {
              active: isActive
            });
          }
        } catch (stripeError) {
          console.error("[STRIPE] Failed to update promotion code:", stripeError);
        }
      }

      const updated = await storage.updateDiscountCode(id, {
        isActive: isActive !== undefined ? isActive : discountCode.isActive,
        maxUses: maxUses !== undefined ? maxUses : discountCode.maxUses,
        validUntil: validUntil ? new Date(validUntil) : discountCode.validUntil,
      });

      res.json(updated);
    } catch (error) {
      console.error("Update discount code error:", error);
      res.status(500).json({ error: "Failed to update discount code" });
    }
  });

  // Delete a discount code (admin only)
  app.delete("/api/admin/discount-codes/:id", requireAdmin, async (req, res) => {
    try {
      const discountCode = await storage.getDiscountCodeById(req.params.id);
      if (!discountCode) {
        return res.status(404).json({ error: "Discount code not found" });
      }

      // Deactivate Stripe promotion code if exists
      if (discountCode.stripePromotionCodeId) {
        try {
          const { stripe } = await import("./stripe");
          if (stripe) {
            await stripe.promotionCodes.update(discountCode.stripePromotionCodeId, {
              active: false
            });
          }
        } catch (stripeError) {
          console.error("[STRIPE] Failed to deactivate promotion code:", stripeError);
        }
      }

      await storage.deleteDiscountCode(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete discount code error:", error);
      res.status(500).json({ error: "Failed to delete discount code" });
    }
  });

  // Sync a discount code to Stripe (admin only)
  app.post("/api/admin/discount-codes/:id/sync-stripe", requireAdmin, async (req, res) => {
    try {
      console.log(`[STRIPE SYNC] Starting sync for discount code ID: ${req.params.id}`);
      
      const discountCode = await storage.getDiscountCodeById(req.params.id);
      if (!discountCode) {
        console.log(`[STRIPE SYNC] Discount code not found: ${req.params.id}`);
        return res.status(404).json({ error: "Discount code not found" });
      }

      console.log(`[STRIPE SYNC] Found discount code: ${discountCode.code}, percentOff: ${discountCode.percentOff}`);

      // If already has Stripe IDs, return success
      if (discountCode.stripePromotionCodeId) {
        console.log(`[STRIPE SYNC] Already synced: ${discountCode.stripePromotionCodeId}`);
        return res.json({ 
          success: true, 
          message: "Already synced to Stripe",
          stripePromotionCodeId: discountCode.stripePromotionCodeId 
        });
      }

      const { stripe } = await import("./stripe");
      if (!stripe) {
        console.log(`[STRIPE SYNC] Stripe not configured`);
        return res.status(500).json({ error: "Stripe is not configured. Please ensure STRIPE_SECRET_KEY is set." });
      }

      let stripeCouponId: string;
      let stripePromotionCodeId: string;

      // First, check if a promotion code with this name already exists in Stripe
      console.log(`[STRIPE SYNC] Checking for existing promotion code: ${discountCode.code}`);
      
      const existingPromoCodes = await stripe.promotionCodes.list({
        code: discountCode.code,
        limit: 1
      });
      
      console.log(`[STRIPE SYNC] Found ${existingPromoCodes.data.length} existing codes`);
      
      if (existingPromoCodes.data.length > 0) {
        // Use existing promotion code
        const existingPromo = existingPromoCodes.data[0] as any;
        stripeCouponId = typeof existingPromo.coupon === 'string' ? existingPromo.coupon : existingPromo.coupon.id;
        stripePromotionCodeId = existingPromo.id;
        
        console.log(`[STRIPE SYNC] Using existing promotion code ${stripePromotionCodeId}`);
      } else {
        // Create new Stripe coupon
        console.log(`[STRIPE SYNC] Creating new coupon with ${discountCode.percentOff}% off`);
        const coupon = await stripe.coupons.create({
          percent_off: discountCode.percentOff,
          duration: 'forever',
          metadata: { code: discountCode.code }
        });
        stripeCouponId = coupon.id;
        console.log(`[STRIPE SYNC] Created coupon: ${coupon.id}`);

        // Create promotion code using the new API format
        console.log(`[STRIPE SYNC] Creating promotion code: ${discountCode.code}`);
        const promoParams: any = {
          promotion: {
            type: 'coupon',
            coupon: coupon.id
          },
          code: discountCode.code,
          active: discountCode.isActive,
        };
        if (discountCode.maxUses) {
          promoParams.max_redemptions = discountCode.maxUses;
        }
        if (discountCode.validUntil) {
          promoParams.expires_at = Math.floor(new Date(discountCode.validUntil).getTime() / 1000);
        }
        const promotionCode = await stripe.promotionCodes.create(promoParams);
        stripePromotionCodeId = promotionCode.id;
        
        console.log(`[STRIPE SYNC] Created promotion code ${stripePromotionCodeId}`);
      }

      // Update database with Stripe IDs
      console.log(`[STRIPE SYNC] Updating database with Stripe IDs`);
      await storage.updateDiscountCode(discountCode.id, {
        stripeCouponId,
        stripePromotionCodeId
      });

      console.log(`[STRIPE SYNC] Sync complete for ${discountCode.code}`);
      res.json({ 
        success: true, 
        message: "Synced to Stripe",
        stripeCouponId,
        stripePromotionCodeId
      });
    } catch (error: any) {
      console.error("[STRIPE SYNC] Error:", error);
      console.error("[STRIPE SYNC] Error stack:", error.stack);
      res.status(500).json({ 
        error: error.message || "Failed to sync discount code to Stripe",
        details: error.type || error.code || "Unknown error"
      });
    }
  });

  // POST /api/billing/validate-discount moved to server/routes/billing.ts.

  // ==================== ADMIN NOTIFICATION RULES ROUTES ====================
  
  // Get all notification rules (admin only)
  // What the server thinks the time is, so the console can label scheduled
  // times with the zone actually in force instead of hard-coding "GMT".
  app.get("/api/admin/server-time", requireAdmin, async (_req, res) => {
    res.json({
      ukTime: getUkTimeString(),
      timeZone: "Europe/London",
      abbreviation: getUkTimeZoneAbbreviation(),
      isSummerTime: isUkSummerTime(),
      utcTime: new Date().toISOString(),
    });
  });

  app.get("/api/admin/notification-rules", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
      const rules = await storage.getNotificationRules();
      res.json(rules);
    } catch (error) {
      console.error("Get notification rules error:", error);
      res.status(500).json({ error: "Failed to get notification rules" });
    }
  });
  
  // Get a specific notification rule
  app.get("/api/admin/notification-rules/:alertType", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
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
  app.patch("/api/admin/notification-rules/:alertType", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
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
  app.post("/api/admin/trigger-daily-reminders", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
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
  app.post("/api/admin/trigger-missed-checkin-alerts", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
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

  // ==================== MESSAGE TEMPLATES API ENDPOINTS ====================
  
  // Get all message templates (admin only)
  app.get("/api/admin/message-templates", requireAdmin, async (req, res) => {
    try {
      const templates = await storage.getAllMessageTemplates();
      res.json(templates);
    } catch (error) {
      console.error("Get message templates error:", error);
      res.status(500).json({ error: "Failed to get message templates" });
    }
  });

  // Get single message template by type (admin only)
  app.get("/api/admin/message-templates/:type", requireAdmin, async (req, res) => {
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
  app.patch("/api/admin/message-templates/:type", requireAdmin, async (req, res) => {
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
  app.post("/api/admin/message-templates/:type/reset", requireAdmin, async (req, res) => {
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

  // Admin: Clear all user data (except admin)
  // How recent a backup has to be for the wipe to accept it. Long enough to
  // download the file and read the confirmation dialog, short enough that a
  // backup from last month doesn't authorise today's deletion.
  const BACKUP_FRESHNESS_MS = 60 * 60 * 1000; // 1 hour

  // Tells the console whether a backup exists and how old it is, so the danger
  // zone can show the state before anything is typed.
  app.get("/api/admin/backup-status", requireAdmin, async (_req, res) => {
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

  app.post("/api/admin/clear-user-data", requireAdmin, async (req, res) => {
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

  // Billing API endpoints (sponsor setup-session, has-payment-method,
  // self checkout-session, invite billing lookup, signup/complete,
  // billing/subscription) moved to server/routes/billing.ts.
  // Family routes (invites, accept, leave, members) moved to
  // server/routes/family.ts.

  return httpServer;
}
