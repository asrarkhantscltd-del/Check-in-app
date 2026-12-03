import {
  type User,
  type InsertUser,
  type CheckIn,
  users,
  checkIns,
  personalConnections,
  alertSubscriptions,
  subscriptions,
  sponsorshipCommitments,
  sponsorships,
  reminderPreferences,
  privacySettings,
  smsUsage,
  communityMemberships,
  communities,
  pendingInvites,
  smsLogs,
  activityEvents,
  notificationEvents,
  notificationDeliveries,
  scheduledJobs,
  inAppNotifications,
  userNotificationPreferences,
  familyLinks,
  managerInvites,
  verificationCodes,
  pendingRegistrations,
  cares,
} from "@shared/schema";
import { db } from "../db";
import { eq, or, and, desc, sql, gte, lt, inArray } from "drizzle-orm";
import { randomUUID } from "crypto";
import { normalizeMobile } from "../lib/phone";
import { getUkStartOfDay, getUkEndOfDay } from "../time";
import type { IStorage } from "./types";

// Several methods here cross into other groups via `this.*` (createUser →
// notification rules, getUsersDueForReminder → notification rules,
// getUsersWithMissedCheckIns → checkins) — typed `this: IStorage` for those
// (compile-time only; the runtime call-site binding is unaffected).
export const usersStore = {
  async getUser(id: string | undefined): Promise<User | undefined> {
    if (!id) return undefined;
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  },

  async getUsersByIds(ids: string[]): Promise<User[]> {
    if (ids.length === 0) return [];
    return db.select().from(users).where(inArray(users.id, ids));
  },

  async getUserByMobile(mobile: string): Promise<User | undefined> {
    const normalized = normalizeMobile(mobile);
    const allUsers = await db.select().from(users);
    return allUsers.find(u => normalizeMobile(u.mobile) === normalized);
  },

  async getUserByUsername(username: string): Promise<User | undefined> {
    const normalized = username.toLowerCase();
    const [user] = await db.select().from(users).where(sql`lower(${users.username}) = ${normalized}`);
    return user || undefined;
  },

  async getUserByStripeCustomerId(stripeCustomerId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.stripeCustomerId, stripeCustomerId));
    return user || undefined;
  },

  async checkUsernameAvailability(username: string): Promise<{ available: boolean; suggestion: string }> {
    const normalized = username.toLowerCase();
    const existingUser = await this.getUserByUsername(normalized);

    if (!existingUser) {
      return { available: true, suggestion: normalized };
    }

    let counter = 1;
    let suggestion = normalized;
    while (await this.getUserByUsername(suggestion)) {
      suggestion = `${normalized}${counter}`;
      counter++;
      if (counter > 100) break;
    }

    return { available: false, suggestion };
  },

  async createUser(this: IStorage, insertUser: InsertUser, avatarUrl?: string): Promise<User> {
    const id = randomUUID();
    const now = new Date();
    const [user] = await db.insert(users).values({
      id,
      ...insertUser,
      email: insertUser.email || null,
      isAdultConfirmed: insertUser.isAdultConfirmed ?? false,
      role: insertUser.role || "INDIVIDUAL",
      mobileVerified: insertUser.mobileVerified ?? false,
      avatarUrl: avatarUrl || null,
      createdAt: now,
      updatedAt: now,
    }).returning();

    // Create default reminder preference using admin's global time setting
    try {
      const rule = await this.getNotificationRule("DAILY_REMINDER");
      if (!rule) {
        console.warn(`[STORAGE] DAILY_REMINDER rule not found for new user ${id} - will use default when rule is created`);
      }
      const defaultTime = rule?.dailyTimeGmt || "12:00"; // Fallback to 12:00 if rule not yet created

      const prefId = randomUUID();
      await db.insert(reminderPreferences).values({
        id: prefId,
        userId: id,
        enabled: true,
        time: defaultTime,
        channel: "SMS",
      });
      console.log(`[STORAGE] Created reminder preference for user ${id} at ${defaultTime}`);
    } catch (error) {
      console.error(`[STORAGE] Failed to create reminder preference for user ${id}:`, error);
      // User will be handled as having no preference - will receive reminders at admin's default time
    }

    return user;
  },

  async getAllUsers(): Promise<User[]> {
    const allUsers = await db.select().from(users).orderBy(desc(users.createdAt));
    return allUsers.filter(u => u.role !== "ADMIN");
  },

  /**
   * Every account, admins included. getAllUsers() strips admins out so they
   * never skew the dashboard statistics, which is right for the stats but wrong
   * for anything that needs to reason about admin accounts themselves.
   */
  async getAllUsersIncludingAdmins(): Promise<User[]> {
    return db.select().from(users).orderBy(desc(users.createdAt));
  },

  async updateUser(id: string, updates: Partial<User>): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return updated || undefined;
  },

  async deleteUser(id: string): Promise<void> {
    await db.transaction(async (tx) => {
      // Get user first to access mobile number for cleaning up related records
      const [user] = await tx.select().from(users).where(eq(users.id, id));

      // Get user's check-ins first to delete cares on those check-ins
      const userCheckIns = await tx.select().from(checkIns).where(eq(checkIns.userId, id));
      const checkInIds = userCheckIns.map(c => c.id);

      // Delete cares on user's check-ins (others' reactions to user's check-ins)
      if (checkInIds.length > 0) {
        await tx.delete(cares).where(inArray(cares.checkInId, checkInIds));
      }

      // Delete cares given by this user (user's reactions to others)
      await tx.delete(cares).where(eq(cares.userId, id));

      // Delete check-ins
      await tx.delete(checkIns).where(eq(checkIns.userId, id));

      // Delete personal connections (both directions)
      await tx.delete(personalConnections).where(
        or(eq(personalConnections.userAId, id), eq(personalConnections.userBId, id))
      );

      // Delete alert subscriptions (as subscriber or target)
      await tx.delete(alertSubscriptions).where(
        or(eq(alertSubscriptions.subscriberUserId, id), eq(alertSubscriptions.targetUserId, id))
      );

      // Delete subscriptions (as user, beneficiary, or payer)
      await tx.delete(subscriptions).where(
        or(
          eq(subscriptions.userId, id),
          eq(subscriptions.beneficiaryUserId, id),
          eq(subscriptions.payerId, id),
          eq(subscriptions.payerUserId, id)
        )
      );

      // Delete sponsorship commitments (as sponsor)
      await tx.delete(sponsorshipCommitments).where(eq(sponsorshipCommitments.sponsorUserId, id));

      // Delete sponsorships (as sponsor or dependent)
      await tx.delete(sponsorships).where(
        or(eq(sponsorships.sponsorUserId, id), eq(sponsorships.dependentUserId, id))
      );

      // Delete reminder preferences
      await tx.delete(reminderPreferences).where(eq(reminderPreferences.userId, id));

      // Delete privacy settings
      await tx.delete(privacySettings).where(eq(privacySettings.userId, id));

      // Delete SMS usage records
      await tx.delete(smsUsage).where(eq(smsUsage.userId, id));

      // Delete community memberships
      await tx.delete(communityMemberships).where(eq(communityMemberships.userId, id));

      // Delete communities owned by this user (and their memberships first)
      const ownedCommunities = await tx.select().from(communities).where(eq(communities.ownerUserId, id));
      for (const community of ownedCommunities) {
        await tx.delete(communityMemberships).where(eq(communityMemberships.communityId, community.id));
      }
      await tx.delete(communities).where(eq(communities.ownerUserId, id));

      // Delete pending invites (sent by this user)
      await tx.delete(pendingInvites).where(eq(pendingInvites.inviterUserId, id));

      // Delete SMS logs
      await tx.delete(smsLogs).where(eq(smsLogs.userId, id));

      // Delete activity events (as actor, target, or related user)
      await tx.delete(activityEvents).where(
        or(
          eq(activityEvents.actorUserId, id),
          eq(activityEvents.targetUserId, id),
          eq(activityEvents.relatedUserId, id)
        )
      );

      // Delete notification events
      await tx.delete(notificationEvents).where(eq(notificationEvents.subjectUserId, id));

      // Delete notification deliveries
      await tx.delete(notificationDeliveries).where(eq(notificationDeliveries.recipientUserId, id));

      // Delete scheduled jobs
      await tx.delete(scheduledJobs).where(eq(scheduledJobs.targetUserId, id));

      // Delete in-app notifications (as recipient or related user)
      await tx.delete(inAppNotifications).where(
        or(eq(inAppNotifications.userId, id), eq(inAppNotifications.relatedUserId, id))
      );

      // Delete user notification preferences
      await tx.delete(userNotificationPreferences).where(eq(userNotificationPreferences.userId, id));

      // Delete family links (as payer or linked user)
      await tx.delete(familyLinks).where(
        or(eq(familyLinks.payerUserId, id), eq(familyLinks.linkedUserId, id))
      );

      // Clear manager invite claims by this user (set claimedByUserId to null)
      await tx.update(managerInvites)
        .set({ claimedByUserId: null, claimedAt: null })
        .where(eq(managerInvites.claimedByUserId, id));

      // Release any family slot this user was occupying. Clearing joinedUserId
      // while leaving the status JOINED stranded the slot forever: the sponsor
      // still saw it as used, the member had vanished from the list, and the
      // remove button is only rendered when joinedUserId is set.
      await tx.update(pendingInvites)
        .set({ joinedUserId: null, status: "EXPIRED" })
        .where(eq(pendingInvites.joinedUserId, id));

      // Clean up verification codes and pending registrations by mobile number
      if (user?.mobile) {
        const normalizedMobile = normalizeMobile(user.mobile);
        await tx.delete(verificationCodes).where(eq(verificationCodes.mobile, normalizedMobile));
        await tx.delete(pendingRegistrations).where(eq(pendingRegistrations.mobile, normalizedMobile));
      }

      // Finally delete the user
      await tx.delete(users).where(eq(users.id, id));
    });
  },

  async createVerificationCode(mobile: string): Promise<string> {
    const normalized = normalizeMobile(mobile);
    const now = new Date();

    await db.delete(verificationCodes).where(
      and(
        eq(verificationCodes.mobile, normalized),
        lt(verificationCodes.expiresAt, now)
      )
    );

    const code = Math.floor(1000 + Math.random() * 9000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const id = randomUUID();

    await db.insert(verificationCodes).values({
      id,
      mobile: normalized,
      code,
      expiresAt,
      createdAt: now,
    });

    return code;
  },

  async verifyCode(mobile: string, code: string): Promise<boolean> {
    const normalized = normalizeMobile(mobile);

    const [entry] = await db.select().from(verificationCodes)
      .where(and(
        eq(verificationCodes.mobile, normalized),
        eq(verificationCodes.code, code),
        gte(verificationCodes.expiresAt, new Date())
      ));

    if (!entry) return false;

    await db.delete(verificationCodes).where(eq(verificationCodes.id, entry.id));
    return true;
  },

  async setMobileVerified(userId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ mobileVerified: true, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  },

  async setTempPassword(userId: string, tempPassword: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({
        password: tempPassword,
        requiresPasswordReset: true,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  },

  async resetPassword(userId: string, newPassword: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({
        password: newPassword,
        requiresPasswordReset: false,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  },

  async updateUserPassword(userId: string, hashedPassword: string): Promise<void> {
    await db.update(users)
      .set({ password: hashedPassword, updatedAt: new Date() })
      .where(eq(users.id, userId));
  },

  async setHasSeenWelcome(userId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({
        hasSeenWelcome: true,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  },

  async getUsersWithNoCheckInToday(): Promise<User[]> {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);

    const endOfDay = new Date();
    endOfDay.setUTCHours(23, 59, 59, 999);

    const allUsers = await db.select().from(users)
      .where(eq(users.mobileVerified, true));

    const usersWithCheckInsToday = await db.select({ userId: checkIns.userId })
      .from(checkIns)
      .where(and(
        gte(checkIns.createdAt, startOfDay),
        lt(checkIns.createdAt, endOfDay)
      ));

    const checkedInUserIds = new Set(usersWithCheckInsToday.map(c => c.userId));

    return allUsers.filter(u =>
      !checkedInUserIds.has(u.id) &&
      u.role !== "ADMIN" &&
      u.username !== "admin"
    );
  },

  /**
   * `time` is a UK wall-clock "HH:MM" string, matched against the same format
   * stored in reminder_preferences.time. The caller resolves the current UK
   * hour; the day window here is the UK day, not the UTC one, so a check-in
   * made after midnight BST counts against the right day.
   */
  async getUsersDueForReminder(this: IStorage, time: string): Promise<User[]> {
    const startOfDay = getUkStartOfDay();
    const endOfDay = getUkEndOfDay();

    // Get admin's default reminder time from notification rule
    const rule = await this.getNotificationRule("DAILY_REMINDER");
    if (!rule) {
      console.warn("[STORAGE] DAILY_REMINDER rule not found - users without preferences won't receive reminders");
      // Continue with users who have explicit preferences only
    }
    const defaultTime = rule?.dailyTimeGmt || null;

    // Subquery: users who checked in today
    const checkedInTodaySubquery = db
      .select({ userId: checkIns.userId })
      .from(checkIns)
      .where(and(
        gte(checkIns.createdAt, startOfDay),
        lt(checkIns.createdAt, endOfDay)
      ));

    // Users with explicit reminder preferences matching this time (excluding those who checked in)
    const usersWithMatchingPrefs = await db
      .select({ user: users })
      .from(users)
      .innerJoin(reminderPreferences, eq(users.id, reminderPreferences.userId))
      .where(and(
        eq(users.mobileVerified, true),
        eq(reminderPreferences.enabled, true),
        eq(reminderPreferences.time, time),
        sql`${users.role} != 'ADMIN'`,
        sql`${users.username} != 'admin'`,
        sql`${users.id} NOT IN (SELECT user_id FROM check_ins WHERE created_at >= ${startOfDay} AND created_at < ${endOfDay})`
      ));

    // If this is the default time, also include users without any preference
    // Only do this if we have a valid default time from the notification rule
    let usersWithoutPrefs: { user: typeof users.$inferSelect }[] = [];
    if (defaultTime && time === defaultTime) {
      usersWithoutPrefs = await db
        .select({ user: users })
        .from(users)
        .leftJoin(reminderPreferences, eq(users.id, reminderPreferences.userId))
        .where(and(
          eq(users.mobileVerified, true),
          sql`${reminderPreferences.id} IS NULL`,
          sql`${users.role} != 'ADMIN'`,
          sql`${users.username} != 'admin'`,
          sql`${users.id} NOT IN (SELECT user_id FROM check_ins WHERE created_at >= ${startOfDay} AND created_at < ${endOfDay})`
        ));
    }

    return [
      ...usersWithMatchingPrefs.map(r => r.user),
      ...usersWithoutPrefs.map(r => r.user)
    ];
  },

  async getUsersWithMissedCheckIns(this: IStorage, thresholdHours: number): Promise<{ user: User; lastCheckIn: CheckIn | null; hoursSince: number }[]> {
    const thresholdTime = new Date(Date.now() - thresholdHours * 60 * 60 * 1000);

    const allUsers = await db.select().from(users)
      .where(and(
        eq(users.mobileVerified, true),
        sql`${users.role} != 'ADMIN'`
      ));

    const results: { user: User; lastCheckIn: CheckIn | null; hoursSince: number }[] = [];

    for (const user of allUsers) {
      const latestCheckIn = await this.getLatestCheckIn(user.id);

      if (!latestCheckIn) {
        const hoursSinceCreation = (Date.now() - new Date(user.createdAt).getTime()) / (1000 * 60 * 60);
        if (hoursSinceCreation >= thresholdHours) {
          results.push({ user, lastCheckIn: null, hoursSince: hoursSinceCreation });
        }
      } else {
        const lastCheckInTime = new Date(latestCheckIn.createdAt);
        if (lastCheckInTime < thresholdTime) {
          const hoursSince = (Date.now() - lastCheckInTime.getTime()) / (1000 * 60 * 60);
          results.push({ user, lastCheckIn: latestCheckIn, hoursSince });
        }
      }
    }

    return results;
  },
};
