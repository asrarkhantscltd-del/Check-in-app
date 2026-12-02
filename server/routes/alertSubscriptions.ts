import express from "express";
import { storage } from "../storage";

const router = express.Router();

// Alert subscriptions routes
router.get("/api/alert-subscriptions", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const subscriptions = await storage.getAlertSubscriptionsBySubscriber(userId);
    res.json(subscriptions);
  } catch (error) {
    console.error("Get alert subscriptions error:", error);
    res.status(500).json({ error: "Failed to get alert subscriptions" });
  }
});

router.post("/api/alert-subscriptions", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { targetUserId } = req.body;
    if (!targetUserId) {
      return res.status(400).json({ error: "Target user ID is required" });
    }

    // Bug fix: this used to let anyone subscribe to anyone's red alerts — no
    // check that the two users were actually connected. A subscriber must have
    // an ACCEPTED connection with the target before they can be subscribed to
    // that target's red alerts.
    const connection = await storage.getConnectionBetweenUsers(userId, String(targetUserId));
    if (!connection || connection.status !== "ACCEPTED") {
      return res.status(403).json({ error: "You can only subscribe to alerts from a connection" });
    }

    const subscription = await storage.createAlertSubscription({
      subscriberUserId: userId,
      targetUserId: String(targetUserId),
    });
    res.status(201).json(subscription);
  } catch (error) {
    console.error("Create alert subscription error:", error);
    res.status(500).json({ error: "Failed to create alert subscription" });
  }
});

router.delete("/api/alert-subscriptions/:targetUserId", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    // Set subscription to inactive instead of deleting
    const subscription = await storage.setAlertSubscriptionActive(userId, req.params.targetUserId, false);
    res.json({ success: true, subscription });
  } catch (error) {
    console.error("Delete alert subscription error:", error);
    res.status(500).json({ error: "Failed to delete alert subscription" });
  }
});

export default router;
