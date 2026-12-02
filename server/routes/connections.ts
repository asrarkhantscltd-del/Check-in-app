import express from "express";
import { storage, toE164 } from "../storage";
import { requireAuth } from "../auth";
import { sendConnectionRequestSMS } from "../sms";

const router = express.Router();

// Connections routes
router.get("/api/connections", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const connections = await storage.getConnectionsByUser(userId);

    // Deduplicate by connected user ID (keep oldest connection)
    const seenUserIds = new Set<string>();
    const uniqueConnections = connections.filter(conn => {
      const connectedUserId = conn.userAId === userId ? conn.userBId : conn.userAId;
      if (seenUserIds.has(connectedUserId)) {
        return false;
      }
      seenUserIds.add(connectedUserId);
      return true;
    });

    const connectionsWithUsers = await Promise.all(
      uniqueConnections.map(async (conn) => {
        const connectedUserId = conn.userAId === userId ? conn.userBId : conn.userAId;
        const connectedUser = await storage.getUser(connectedUserId);
        return {
          ...conn,
          connectedUser: connectedUser ? {
            id: connectedUser.id,
            username: connectedUser.username,
            firstName: connectedUser.firstName,
            lastName: connectedUser.lastName,
            avatarUrl: connectedUser.avatarUrl,
          } : null,
        };
      })
    );

    res.json(connectionsWithUsers);
  } catch (error) {
    console.error("Get connections error:", error);
    res.status(500).json({ error: "Failed to get connections" });
  }
});

router.get("/api/connections/pending", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;

    const pendingConnections = await storage.getPendingConnectionRequests(userId);

    const connectionsWithUsers = await Promise.all(
      pendingConnections.map(async (conn) => {
        const requesterUser = await storage.getUser(conn.userAId);
        return {
          ...conn,
          requesterUser: requesterUser ? {
            id: requesterUser.id,
            username: requesterUser.username,
            firstName: requesterUser.firstName,
            lastName: requesterUser.lastName,
            avatarUrl: requesterUser.avatarUrl,
          } : null,
        };
      })
    );

    res.json(connectionsWithUsers);
  } catch (error) {
    console.error("Get pending connections error:", error);
    res.status(500).json({ error: "Failed to get pending connections" });
  }
});

router.get("/api/connections/sent", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;

    const sentConnections = await storage.getSentConnectionRequests(userId);

    const connectionsWithUsers = await Promise.all(
      sentConnections.map(async (conn) => {
        const targetUser = await storage.getUser(conn.userBId);
        return {
          ...conn,
          targetUser: targetUser ? {
            id: targetUser.id,
            username: targetUser.username,
            firstName: targetUser.firstName,
            lastName: targetUser.lastName,
            avatarUrl: targetUser.avatarUrl,
          } : null,
        };
      })
    );

    res.json(connectionsWithUsers);
  } catch (error) {
    console.error("Get sent connections error:", error);
    res.status(500).json({ error: "Failed to get sent connections" });
  }
});

// Accept an ordinary invite when you already have an account. The invite link
// only ever led to registration, so anyone who had signed up in the meantime
// was told their number was already registered and sent to log in, which
// dropped the invite entirely: no connection, and the inviter never knew.
router.post("/api/invites/:id/accept", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;
    const invite = await storage.getPendingInvite(req.params.id);

    if (!invite) {
      return res.status(404).json({ error: "Invite not found" });
    }
    if (invite.isFamilyInvite) {
      // Family invites carry a subscription with them, so they go through
      // their own endpoint.
      return res.status(400).json({
        error: "This is a family plan invite.",
        code: "IS_FAMILY_INVITE",
      });
    }
    if (invite.status !== "PENDING") {
      return res.status(410).json({ error: "This invite has already been used." });
    }
    if (invite.expiresAt && new Date(invite.expiresAt) < new Date()) {
      await storage.updatePendingInviteStatus(invite.id, "EXPIRED");
      return res.status(410).json({ error: "This invite has expired. Please ask for a new one." });
    }
    if (invite.inviterUserId === userId) {
      return res.status(400).json({ error: "You can't accept your own invite" });
    }

    const user = await storage.getUser(userId);
    const inviteE164 = invite.targetMobileE164 || toE164(invite.inviteeMobile);
    if (!user || !inviteE164 || toE164(user.mobile) !== inviteE164) {
      return res.status(403).json({
        error: "This invite was sent to a different phone number.",
        code: "WRONG_ACCOUNT",
      });
    }

    const existing = await storage.getConnectionBetweenUsers(invite.inviterUserId, userId);
    if (!existing) {
      await storage.createConnection({
        userAId: invite.inviterUserId,
        userBId: userId,
        status: "ACCEPTED",
      });

      // Same bidirectional alert setup as accepting a connection request.
      try {
        await storage.createAlertSubscription({
          subscriberUserId: userId,
          targetUserId: invite.inviterUserId,
          channel: "SMS",
          active: true,
        });
        await storage.createAlertSubscription({
          subscriberUserId: invite.inviterUserId,
          targetUserId: userId,
          channel: "SMS",
          active: true,
        });
      } catch (subError) {
        console.log("[ALERTS] Alert subscriptions may already exist");
      }
    } else if (existing.status !== "ACCEPTED") {
      await storage.updateConnectionStatus(existing.id, "ACCEPTED");
    }

    await storage.deletePendingInvite(invite.id);
    const inviter = await storage.getUser(invite.inviterUserId);
    console.log(`[INVITE] ${userId} accepted invite ${invite.id} from ${invite.inviterUserId}`);

    res.json({
      success: true,
      inviterName: inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : null,
    });
  } catch (error) {
    console.error("Accept invite error:", error);
    res.status(500).json({ error: "Failed to accept the invite" });
  }
});

router.post("/api/connections/:id/accept", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;

    const connection = await storage.getConnection(req.params.id);
    if (!connection) {
      return res.status(404).json({ error: "Connection not found" });
    }

    if (connection.userBId !== userId) {
      return res.status(403).json({ error: "Not authorized to accept this connection" });
    }

    const updated = await storage.updateConnectionStatus(req.params.id, "ACCEPTED");

    // Create bidirectional alert subscriptions (default to enabled)
    try {
      await storage.createAlertSubscription({
        subscriberUserId: userId,
        targetUserId: connection.userAId,
        channel: "SMS",
        active: true,
      });
      await storage.createAlertSubscription({
        subscriberUserId: connection.userAId,
        targetUserId: userId,
        channel: "SMS",
        active: true,
      });
      console.log(`[ALERTS] Created bidirectional alert subscriptions for connection ${req.params.id}`);
    } catch (subError) {
      console.log(`[ALERTS] Alert subscriptions may already exist for connection ${req.params.id}`);
    }

    // Create in-app activity event for the inviter's feed (no SMS)
    const accepter = await storage.getUser(userId);
    const inviter = await storage.getUser(connection.userAId);
    if (inviter && accepter) {
      const accepterName = `${accepter.firstName} ${accepter.lastName}`.trim() || accepter.username;
      console.log(`Connection accepted: ${accepterName} accepted ${inviter.firstName}'s request.`);

      // Create activity event for the inviter's feed
      await storage.createActivityEvent({
        type: "CONNECTION_ACCEPTED",
        actorUserId: userId,
        targetUserId: inviter.id,
        message: `${accepterName} has joined Check-In and connected with you!`,
      });
    }

    res.json(updated);
  } catch (error) {
    console.error("Accept connection error:", error);
    res.status(500).json({ error: "Failed to accept connection" });
  }
});

router.post("/api/connections/:id/decline", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;

    const connection = await storage.getConnection(req.params.id);
    if (!connection) {
      return res.status(404).json({ error: "Connection not found" });
    }

    if (connection.userBId !== userId) {
      return res.status(403).json({ error: "Not authorized to decline this connection" });
    }

    await storage.deleteConnection(req.params.id);
    res.json({ success: true });
  } catch (error) {
    console.error("Decline connection error:", error);
    res.status(500).json({ error: "Failed to decline connection" });
  }
});

router.post("/api/connections/:id/resend", requireAuth, async (req, res) => {
  try {
    const userId = req.userId!;

    const connection = await storage.getConnection(req.params.id);
    if (!connection) {
      return res.status(404).json({ error: "Connection not found" });
    }

    // Only the requester (userA) can resend
    if (connection.userAId !== userId) {
      return res.status(403).json({ error: "Not authorized to resend this request" });
    }

    // Only resend for pending connections
    if (connection.status !== "PENDING") {
      return res.status(400).json({ error: "Connection is not pending" });
    }

    // Get the target user to send SMS
    const targetUser = await storage.getUser(connection.userBId);
    const inviter = await storage.getUser(userId);

    if (!targetUser || !inviter) {
      return res.status(404).json({ error: "User not found" });
    }

    const inviterName = `${inviter.firstName} ${inviter.lastName}`.trim() || inviter.username;
    const smsResult = await sendConnectionRequestSMS(targetUser.mobile, inviterName);

    console.log(`Connection request reminder sent to ${targetUser.firstName} from ${inviterName}. SMS sent: ${smsResult.success}`);

    res.json({
      success: true,
      message: `Reminder sent to ${targetUser.firstName}`,
      smsSent: smsResult.success
    });
  } catch (error) {
    console.error("Resend connection request error:", error);
    res.status(500).json({ error: "Failed to resend connection request" });
  }
});

router.delete("/api/connections/:id", async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const connection = await storage.getConnection(req.params.id);
    if (!connection) {
      return res.status(404).json({ error: "Connection not found" });
    }

    if (connection.userAId !== userId && connection.userBId !== userId) {
      return res.status(403).json({ error: "Not authorized to remove this connection" });
    }

    await storage.deleteConnection(req.params.id);
    res.json({ success: true });
  } catch (error) {
    console.error("Delete connection error:", error);
    res.status(500).json({ error: "Failed to delete connection" });
  }
});

export default router;
