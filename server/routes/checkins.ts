import express from "express";
import { z } from "zod";
import { checkInFormSchema } from "@shared/schema";
import { storage } from "../storage";
import { requireAuth } from "../auth";
import { triggerRedAlert } from "../notifications";

const router = express.Router();

// Check-in routes
router.get("/api/checkins/today", async (req, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: "Authentication required" });
    }
    const checkIn = await storage.getTodayCheckIn(req.userId);
    res.json(checkIn);
  } catch (error) {
    console.error("Get today check-in error:", error);
    res.status(500).json({ error: "Failed to get check-in" });
  }
});

router.post("/api/checkins", requireAuth, async (req, res) => {
  try {
    const data = checkInFormSchema.parse(req.body);
    const userId = req.userId!;

    // Allow multiple check-ins per day - each one is valid and shown in feed
    const checkIn = await storage.createCheckIn({
      userId,
      status: data.status,
      note: data.note,
      imageUrl: data.imageUrl,
      isAnonymous: false,
    });

    // If RED status, trigger the notification system to alert subscribers
    if (data.status === "RED") {
      const user = await storage.getUser(userId);
      if (user) {
        const result = await triggerRedAlert(user, checkIn);
        console.log(`[CHECK-IN] Red alert triggered: ${result.success ? 'sent' : 'failed'}`);
      }
    }

    // Cancel any pending missed check-in alerts for this user (they've checked in)
    await storage.cancelScheduledJobsForUser(userId, "MISSED_CHECKIN_CHECK");
    await storage.cancelNotificationEventsForUser(userId, "MISSED_CHECKIN");

    res.status(201).json(checkIn);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    console.error("Create check-in error:", error);
    res.status(500).json({ error: "Failed to create check-in" });
  }
});

// Check-in history for one user. You may read your own, or a connection's
// from the point you connected onwards, matching /api/users/:userId/checkins.
// Check-in notes and photos are the most sensitive data in the app, so this
// must never answer an unauthenticated or unconnected caller.
router.get("/api/checkins/:userId", requireAuth, async (req, res) => {
  try {
    const currentUserId = req.userId!;
    const targetUserId = req.params.userId;

    if (targetUserId === currentUserId) {
      return res.json(await storage.getCheckInsByUser(targetUserId));
    }

    const connection = await storage.getConnectionBetweenUsers(currentUserId, targetUserId);
    if (!connection || connection.status !== "ACCEPTED") {
      return res.status(403).json({ error: "You are not connected with this user" });
    }

    const checkIns = await storage.getCheckInsByUser(targetUserId);
    const connectionDate = new Date(connection.acceptedAt || connection.createdAt);
    res.json(checkIns.filter(ci => new Date(ci.createdAt) >= connectionDate));
  } catch (error) {
    console.error("Get check-ins error:", error);
    res.status(500).json({ error: "Failed to get check-ins" });
  }
});

// Care routes (likes for check-ins)
router.post("/api/cares/:checkInId", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { checkInId } = req.params;

    // Verify the check-in exists
    const checkIn = await storage.getCheckIn(checkInId);
    if (!checkIn) {
      return res.status(404).json({ error: "Check-in not found" });
    }

    await storage.addCare(checkInId, userId);
    const careCount = await storage.getCareCount(checkInId);

    res.json({ success: true, careCount });
  } catch (error) {
    console.error("Add care error:", error);
    res.status(500).json({ error: "Failed to add care" });
  }
});

router.delete("/api/cares/:checkInId", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { checkInId } = req.params;

    await storage.removeCare(checkInId, userId);
    const careCount = await storage.getCareCount(checkInId);

    res.json({ success: true, careCount });
  } catch (error) {
    console.error("Remove care error:", error);
    res.status(500).json({ error: "Failed to remove care" });
  }
});

// Bug fix: this used to require no authentication at all and still return the
// full list of carers (id, firstName, lastName) for any check-in id — anyone
// could enumerate who cared about a check-in without signing in. Now requires
// auth, matching the posture of the sibling POST/DELETE /api/cares routes above.
router.get("/api/cares/:checkInId", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const { checkInId } = req.params;

    const careCount = await storage.getCareCount(checkInId);
    const hasCared = await storage.hasCared(checkInId, userId);

    // Get the list of carers with their names (batch lookup)
    const caresData = await storage.getCaresForCheckIn(checkInId);
    const carerUserIds = caresData.map(c => c.userId);
    const carerUsers = await storage.getUsersByIds(carerUserIds);
    const userMap = new Map(carerUsers.map(u => [u.id, u]));

    const carers = caresData
      .map(care => {
        const u = userMap.get(care.userId);
        return u ? { id: u.id, firstName: u.firstName, lastName: u.lastName } : null;
      })
      .filter(c => c !== null);

    res.json({ careCount, hasCared, carers });
  } catch (error) {
    console.error("Get cares error:", error);
    res.status(500).json({ error: "Failed to get cares" });
  }
});

// Feed routes
router.get("/api/feed", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const feed = await storage.getFeedForUser(userId);

    // Remove passwords from user objects
    const safeFeed = feed.map(item => {
      const { password, ...safeUser } = item.user;
      return {
        ...item,
        user: safeUser
      };
    });

    res.json(safeFeed);
  } catch (error) {
    console.error("Get feed error:", error);
    res.status(500).json({ error: "Failed to get feed" });
  }
});

// Get check-ins for a specific user (must be a connection)
router.get("/api/users/:userId/checkins", requireAuth, async (req, res) => {
  try {
    const currentUserId = req.userId!;
    const targetUserId = req.params.userId;

    // Check if users are connected
    const connection = await storage.getConnectionBetweenUsers(currentUserId, targetUserId);
    if (!connection || connection.status !== "ACCEPTED") {
      return res.status(403).json({ error: "You are not connected with this user" });
    }

    // Get check-ins for the target user
    const checkIns = await storage.getCheckInsByUser(targetUserId);

    // Filter to only include check-ins after the connection was established
    const connectionDate = new Date(connection.acceptedAt || connection.createdAt);
    const filteredCheckIns = checkIns.filter(ci => new Date(ci.createdAt) >= connectionDate);

    // Return simplified check-in data
    const result = filteredCheckIns.map(ci => ({
      id: ci.id,
      status: ci.status,
      note: ci.note,
      imageUrl: ci.imageUrl,
      createdAt: ci.createdAt,
    }));

    res.json(result);
  } catch (error) {
    console.error("Get user check-ins error:", error);
    res.status(500).json({ error: "Failed to get check-ins" });
  }
});

export default router;
