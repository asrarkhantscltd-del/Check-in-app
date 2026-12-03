import { type CheckIn, type FeedItem } from "@shared/schema";
import type { IStorage } from "./types";

// getFeedForUser is its own group (not spread with any table-owning store)
// because it only ever calls OTHER groups' methods — connections, checkins,
// cares, users, activityEvents — never touches the db directly itself. Kept
// as an object-literal method (not a plain function) so `this` still resolves
// to the final composed `storage` singleton when called as `storage.getFeedForUser(...)`.
// The explicit `this: IStorage` below is compile-time only (it doesn't change
// runtime binding) — needed because, unlike every other group's `this.*` calls
// which only reach sibling methods in the SAME object literal, these calls
// reach methods that live in other groups entirely, so TS can't infer the type
// of `this` from feedStore's own shape alone.
export const feedStore = {
  async getFeedForUser(this: IStorage, userId: string): Promise<FeedItem[]> {
    const connections = await this.getConnectionsByUser(userId);
    const feedItems: FeedItem[] = [];

    // Helper to calculate hours since last check-in (for connections only, not self)
    // Returns lapseTimestamp: the moment when 48 hours elapsed (for feed sorting)
    const calculateMissedCheckIn = (lastCheckIn: CheckIn | null, isConnection: boolean, userCreatedAt?: Date): { missedCheckIn: boolean; hoursSinceLastCheckIn?: number; lapseTimestamp?: Date } => {
      // Only flag missed check-ins for connections, not for the viewing user
      if (!isConnection) {
        return { missedCheckIn: false };
      }

      const now = new Date();

      if (!lastCheckIn) {
        // No check-in at all - only flag as missed if user has been registered for 48+ hours
        if (userCreatedAt) {
          const createdAtDate = new Date(userCreatedAt);
          const hoursSinceRegistration = (now.getTime() - createdAtDate.getTime()) / (1000 * 60 * 60);
          if (hoursSinceRegistration < 48) {
            // User just registered, give them time to check in
            return { missedCheckIn: false };
          }
          // Lapse occurred 48 hours after registration
          const lapseTimestamp = new Date(createdAtDate.getTime() + 48 * 60 * 60 * 1000);
          return { missedCheckIn: true, hoursSinceLastCheckIn: Math.floor(hoursSinceRegistration), lapseTimestamp };
        }
        return { missedCheckIn: false };
      }
      const lastCheckInTime = new Date(lastCheckIn.createdAt);
      const hoursDiff = (now.getTime() - lastCheckInTime.getTime()) / (1000 * 60 * 60);
      const missedCheckIn = hoursDiff >= 48;
      // Lapse occurred 48 hours after last check-in
      const lapseTimestamp = missedCheckIn ? new Date(lastCheckInTime.getTime() + 48 * 60 * 60 * 1000) : undefined;
      return { missedCheckIn, hoursSinceLastCheckIn: Math.floor(hoursDiff), lapseTimestamp };
    };

    // Add all of user's own check-ins (no missed check-in badge for self)
    const currentUser = await this.getUser(userId);
    if (currentUser) {
      const ownCheckIns = await this.getCheckInsByUser(userId);

      for (const checkIn of ownCheckIns) {
        const careCount = await this.getCareCount(checkIn.id);
        feedItems.push({
          user: currentUser,
          checkIn,
          connection: null as any,
          isOwnCheckIn: true,
          missedCheckIn: false, // Never show missed badge for self
          hoursSinceLastCheckIn: undefined,
          careCount,
        });
      }
    }

    // Add all check-ins from accepted connections
    // Also add a synthesized "missed check-in" entry for connections with no recent check-ins
    const processedUserIds = new Set<string>();

    for (const connection of connections) {
      if (connection.status !== "ACCEPTED") continue;

      const otherUserId = connection.userAId === userId ? connection.userBId : connection.userAId;
      const user = await this.getUser(otherUserId);

      // Use acceptedAt to filter which check-ins are visible
      // Only show check-ins that happened AFTER the connection was accepted
      const connectionAcceptedAt = connection.acceptedAt || connection.createdAt;

      if (user && !processedUserIds.has(otherUserId)) {
        processedUserIds.add(otherUserId);

        // Get the LATEST check-in for this user (after connection) to determine missed status
        const latestCheckIn = await this.getLatestCheckIn(otherUserId);

        // Check if latest check-in is after connection was accepted
        const latestCheckInAfterConnection = latestCheckIn &&
          new Date(latestCheckIn.createdAt) >= new Date(connectionAcceptedAt) ? latestCheckIn : null;

        const { missedCheckIn, hoursSinceLastCheckIn, lapseTimestamp } = calculateMissedCheckIn(latestCheckInAfterConnection, true, connectionAcceptedAt);

        // Always add a synthesized "missed check-in" entry when connection is overdue
        // This ensures the badge appears even if check-in list is windowed
        if (missedCheckIn) {
          const careCount = latestCheckInAfterConnection ? await this.getCareCount(latestCheckInAfterConnection.id) : 0;
          feedItems.push({
            user,
            checkIn: null, // Don't use the old check-in, this is a new "lapsed" status entry
            connection,
            missedCheckIn: true,
            hoursSinceLastCheckIn,
            careCount,
            lapseTimestamp, // When the 48-hour lapse occurred
          });
        }

        // Get all check-ins for display (may not include the latest if windowed)
        const userCheckIns = await this.getCheckInsByUser(otherUserId);

        // Add check-ins to the feed, but ONLY those after the connection was accepted
        for (const checkIn of userCheckIns) {
          // Skip check-ins that happened before the connection was accepted
          if (new Date(checkIn.createdAt) < new Date(connectionAcceptedAt)) {
            continue;
          }

          // Now we always include all check-ins (the missed check-in entry is separate with checkIn: null)
          const careCount = await this.getCareCount(checkIn.id);
          feedItems.push({
            user,
            checkIn,
            connection,
            missedCheckIn: false,
            hoursSinceLastCheckIn: undefined,
            careCount,
          });
        }
      }
    }

    // Add activity events (like connection accepted notifications)
    const activityEventsList = await this.getActivityEventsForUser(userId, 10);
    for (const event of activityEventsList) {
      const actorUser = await this.getUser(event.actorUserId);
      if (actorUser) {
        feedItems.push({
          user: actorUser,
          checkIn: null,
          connection: null,
          activityEvent: event,
        });
      }
    }

    // Sort all items chronologically (newest first) - no pinning
    return feedItems.sort((a, b) => {
      // Get the relevant timestamp for each item
      const getTimestamp = (item: FeedItem): number => {
        if (item.activityEvent) {
          return new Date(item.activityEvent.createdAt).getTime();
        }
        // For missed check-in entries, use lapseTimestamp (when the 48-hour lapse occurred)
        if (item.missedCheckIn && item.lapseTimestamp) {
          return new Date(item.lapseTimestamp).getTime();
        }
        if (item.checkIn) {
          return new Date(item.checkIn.createdAt).getTime();
        }
        // Fallback for connection-related entries
        if (item.connection) {
          return new Date(item.connection.acceptedAt || item.connection.createdAt).getTime();
        }
        return 0;
      };

      return getTimestamp(b) - getTimestamp(a);
    });
  },
};
