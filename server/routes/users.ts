import express from "express";
import { storage } from "../storage";
import { requireAuth } from "../auth";

const router = express.Router();

// User profile
router.get("/api/users/me", async (req, res) => {
  try {
    const userId = req.userId!;
    const user = await storage.getUser(userId);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const { password, ...safeUser } = user;
    res.json(safeUser);
  } catch (error) {
    console.error("Get user error:", error);
    res.status(500).json({ error: "Failed to get user" });
  }
});

// Update user profile (avatar, name, email)
router.put("/api/user/profile", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { avatarUrl, firstName, lastName, email } = req.body;

    const updates: Record<string, string | undefined> = {};
    if (avatarUrl !== undefined) updates.avatarUrl = avatarUrl;
    if (firstName !== undefined) updates.firstName = firstName;
    if (lastName !== undefined) updates.lastName = lastName;
    if (email !== undefined) updates.email = email;

    const updatedUser = await storage.updateUser(userId, updates);

    if (!updatedUser) {
      return res.status(404).json({ error: "User not found" });
    }

    const { password, ...safeUser } = updatedUser;
    res.json(safeUser);
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({ error: "Failed to update profile" });
  }
});

// V1: Account state computation helper
function computeAccountState(subscription: any): "LIMITED" | "TRIALING" | "ACTIVE" | "INACTIVE" {
  if (!subscription) {
    return "LIMITED"; // No subscription at all
  }

  const now = new Date();

  switch (subscription.status) {
    case "TRIALING":
      // Check if trial has expired
      if (subscription.trialEndAt && new Date(subscription.trialEndAt) < now) {
        return "INACTIVE"; // Trial expired
      }
      return "TRIALING";

    case "ACTIVE":
      return "ACTIVE";

    case "PAST_DUE":
      // In grace period - still has access but billing issue
      if (subscription.graceEndAt && new Date(subscription.graceEndAt) > now) {
        return "ACTIVE"; // Still in grace period
      }
      return "INACTIVE";

    case "CANCELLED":
    case "EXPIRED":
      return "INACTIVE";

    default:
      return "LIMITED";
  }
}

// V1: Account state endpoint - returns current state and feature gates
router.get("/api/account-state", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const subscription = await storage.getSubscriptionByUser(userId);

    const accountState = computeAccountState(subscription);

    // Feature gating based on account state
    const features = {
      canCheckIn: accountState !== "LIMITED", // All except LIMITED can check in
      canConnect: accountState !== "LIMITED" && accountState !== "INACTIVE",
      canViewFeed: true, // Everyone can view feed
      canSendInvites: accountState === "ACTIVE" || accountState === "TRIALING",
      canCreateAlertSubscriptions: accountState === "ACTIVE" || accountState === "TRIALING",
      showUpgradeBanner: accountState === "LIMITED" || accountState === "INACTIVE",
      showTrialBanner: accountState === "TRIALING",
    };

    res.json({
      state: accountState,
      features,
      subscription: subscription ? {
        status: subscription.status,
        plan: subscription.plan,
        trialEndAt: subscription.trialEndAt,
        payerType: subscription.payerType,
      } : null,
    });
  } catch (error) {
    console.error("Get account state error:", error);
    res.status(500).json({ error: "Failed to get account state" });
  }
});

export default router;
