import { type PersonalConnection, type InsertConnection, personalConnections, alertSubscriptions } from "@shared/schema";
import { db } from "../db";
import { eq, or, and } from "drizzle-orm";
import { randomUUID } from "crypto";

// Moved out of DatabaseStorage in storage.ts, unchanged logic. Kept as object-literal
// method shorthand so `this` still resolves to the full composed `storage` singleton —
// createConnection calls this.getConnectionBetweenUsers (same group, fine).
export const connectionsStore = {
  async getConnection(id: string): Promise<PersonalConnection | undefined> {
    const [conn] = await db.select().from(personalConnections).where(eq(personalConnections.id, id));
    return conn || undefined;
  },

  async getConnectionsByUser(userId: string): Promise<PersonalConnection[]> {
    const connections = await db.select().from(personalConnections)
      .where(and(
        or(
          eq(personalConnections.userAId, userId),
          eq(personalConnections.userBId, userId)
        ),
        eq(personalConnections.status, "ACCEPTED")
      ))
      .orderBy(personalConnections.createdAt); // Order by oldest first

    // Deduplicate by other user ID (keep oldest connection)
    const seenUserIds = new Set<string>();
    return connections.filter(conn => {
      const otherUserId = conn.userAId === userId ? conn.userBId : conn.userAId;
      if (seenUserIds.has(otherUserId)) {
        return false;
      }
      seenUserIds.add(otherUserId);
      return true;
    });
  },

  async getPendingConnectionRequests(userId: string): Promise<PersonalConnection[]> {
    return db.select().from(personalConnections)
      .where(and(
        eq(personalConnections.userBId, userId),
        eq(personalConnections.status, "PENDING")
      ));
  },

  async getSentConnectionRequests(userId: string): Promise<PersonalConnection[]> {
    return db.select().from(personalConnections)
      .where(and(
        eq(personalConnections.userAId, userId),
        eq(personalConnections.status, "PENDING")
      ));
  },

  async getConnectionBetweenUsers(userAId: string, userBId: string): Promise<PersonalConnection | undefined> {
    const conns = await db.select().from(personalConnections)
      .where(or(
        and(eq(personalConnections.userAId, userAId), eq(personalConnections.userBId, userBId)),
        and(eq(personalConnections.userAId, userBId), eq(personalConnections.userBId, userAId))
      ));
    if (conns.length <= 1) return conns[0] || undefined;
    // A pair can have several rows over time (e.g. a REMOVED row plus a later
    // ACCEPTED one). Pick deterministically, preferring a live connection, so a
    // stale REMOVED row can't make an active connection look gone.
    const rank: Record<string, number> = { ACCEPTED: 3, PENDING: 2, REMOVED: 1 };
    return [...conns].sort((a, b) => {
      const byStatus = (rank[b.status] ?? 0) - (rank[a.status] ?? 0);
      if (byStatus !== 0) return byStatus;
      return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
    })[0];
  },

  async createConnection(insertConnection: InsertConnection): Promise<PersonalConnection> {
    // Check for existing connection first (both directions)
    const existing = await this.getConnectionBetweenUsers(insertConnection.userAId, insertConnection.userBId);
    if (existing) {
      console.log(`[STORAGE] Connection already exists between ${insertConnection.userAId} and ${insertConnection.userBId}, returning existing`);
      return existing;
    }

    const id = randomUUID();
    const status = insertConnection.status || "PENDING";
    const [conn] = await db.insert(personalConnections).values({
      id,
      ...insertConnection,
      status,
      createdAt: new Date(),
      acceptedAt: status === "ACCEPTED" ? new Date() : null,
    }).returning();
    return conn;
  },

  async updateConnectionStatus(id: string, status: string): Promise<PersonalConnection | undefined> {
    const updateData: { status: string; acceptedAt?: Date } = { status };

    // Set acceptedAt when connection is accepted
    if (status === "ACCEPTED") {
      updateData.acceptedAt = new Date();
    }

    const [conn] = await db.update(personalConnections)
      .set(updateData)
      .where(eq(personalConnections.id, id))
      .returning();
    return conn || undefined;
  },

  // Removing a connection also tears down the alert subscriptions that
  // accepting it created, in both directions. Without this the pair keep
  // texting each other's crisis alerts to people who are no longer connected,
  // and neither can turn it off: the toggle is rendered per connection, and
  // the connection is gone.
  async deleteConnection(id: string): Promise<void> {
    const [connection] = await db.select().from(personalConnections)
      .where(eq(personalConnections.id, id));

    await db.delete(personalConnections).where(eq(personalConnections.id, id));

    if (connection) {
      const { userAId, userBId } = connection;
      await db.delete(alertSubscriptions).where(
        or(
          and(
            eq(alertSubscriptions.subscriberUserId, userAId),
            eq(alertSubscriptions.targetUserId, userBId),
          ),
          and(
            eq(alertSubscriptions.subscriberUserId, userBId),
            eq(alertSubscriptions.targetUserId, userAId),
          ),
        )
      );
    }
  },
};
