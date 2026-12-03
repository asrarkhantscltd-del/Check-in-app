import {
  users,
  cares,
  checkIns,
  personalConnections,
  alertSubscriptions,
  communityMemberships,
  inAppNotifications,
  notificationDeliveries,
  notificationEvents,
  sponsorships,
  sponsorshipCommitments,
  subscriptions,
  familyLinks,
  pendingInvites,
  managerInvites,
  reminderPreferences,
  userNotificationPreferences,
  privacySettings,
  activityEvents,
  smsLogs,
  smsUsage,
  verificationCodes,
  pendingRegistrations,
  communities,
} from "@shared/schema";
import { db } from "../db";
import { ne, sql } from "drizzle-orm";

export const adminDataClearingStore = {
  async clearAllUserData(): Promise<{ deletedUsers: number }> {
    // Get admin user ID first
    const [admin] = await db.select().from(users).where(sql`lower(${users.username}) = 'admin'`);
    if (!admin) {
      throw new Error("Admin user not found");
    }

    // Get all non-admin user IDs
    const allUsers = await db.select().from(users).where(ne(users.username, "admin"));
    const userIds = allUsers.map(u => u.id);

    // First, delete ALL data from tables that may have orphaned records
    // This ensures a complete data reset
    await db.delete(cares);
    await db.delete(checkIns);
    await db.delete(personalConnections);
    await db.delete(alertSubscriptions);
    await db.delete(communityMemberships);
    await db.delete(inAppNotifications);
    await db.delete(notificationDeliveries);
    await db.delete(notificationEvents);
    await db.delete(sponsorships);
    await db.delete(sponsorshipCommitments);
    await db.delete(subscriptions).where(ne(subscriptions.userId, admin.id));
    await db.delete(familyLinks);
    await db.delete(pendingInvites);
    await db.delete(managerInvites);
    await db.delete(reminderPreferences);
    await db.delete(userNotificationPreferences);
    await db.delete(privacySettings);
    await db.delete(activityEvents);
    await db.delete(smsLogs);
    await db.delete(smsUsage);
    await db.delete(verificationCodes);
    await db.delete(pendingRegistrations);

    // Delete communities (except don't delete admin's if they have any)
    await db.delete(communities).where(ne(communities.ownerUserId, admin.id));

    // Delete all non-admin users
    await db.delete(users).where(ne(users.username, "admin"));

    console.log(`[ADMIN] Cleared all user data. Deleted ${userIds.length} users.`);

    return { deletedUsers: userIds.length };
  },
};
