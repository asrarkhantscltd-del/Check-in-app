import {
  type User,
  type InsertUser,
  type CheckIn,
  type InsertCheckIn,
  type PersonalConnection,
  type InsertConnection,
  type Community,
  type CommunityMembership,
  type AlertSubscription,
  type InsertAlertSubscription,
  type Subscription,
  type InsertSubscription,
  type ReminderPreference,
  type FeedItem,
  type PendingInvite,
  type InsertPendingInvite,
  type PrivacySettings,
  type InsertPrivacySettings,
  type SmsUsage,
  type Organisation,
  type InsertOrganisation,
  type SMSLog,
  type ActivityEvent,
  type NotificationRule,
  type InsertNotificationRule,
  type NotificationEvent,
  type InsertNotificationEvent,
  type NotificationDelivery,
  type InsertNotificationDelivery,
  type ScheduledJob,
  type InsertScheduledJob,
  type InAppNotification,
  type InsertInAppNotification,
  type SponsorshipCommitment,
  type InsertSponsorshipCommitment,
  type Sponsorship,
  type InsertSponsorship,
  type BillingEvent,
  type InsertBillingEvent,
  type RevenuecatEvent,
  type InsertRevenuecatEvent,
  type InsertFamilyMemberAction,
  type PendingRegistration,
  type InsertPendingRegistration,
  type ManagerInvite,
  users,
  checkIns,
  personalConnections,
  communities,
  communityMemberships,
  alertSubscriptions,
  subscriptions,
  reminderPreferences,
  pendingInvites,
  privacySettings,
  verificationCodes,
  smsUsage,
  smsLogs,
  cares,
  organisations,
  activityEvents,
  notificationRules,
  notificationEvents,
  notificationDeliveries,
  scheduledJobs,
  inAppNotifications,
  sponsorshipCommitments,
  sponsorships,
  billingEvents,
  revenuecatEvents,
  familyMemberActions,
  pendingRegistrations,
  managerInvites,
  userNotificationPreferences,
  familyLinks,
  helplines,
  discountCodes,
  DiscountCode,
  InsertDiscountCode,
  systemSettings,
  messageTemplates,
  MessageTemplate,
  InsertMessageTemplate,
} from "@shared/schema";
import { db } from "./db";
import { eq, or, and, desc, sql, gte, lt, like, inArray, ne } from "drizzle-orm";
import { randomUUID } from "crypto";
import { hashPassword, verifyPassword, generatePassword, isHashed } from "./password";
import { getUkStartOfDay, getUkEndOfDay } from "./time";

// The password this codebase used to reseed on every boot. Kept only so we can
// recognise it and shout about it — never to set it.
const LEGACY_DEFAULT_ADMIN_PASSWORD = "Admin123!";

function warnLegacyAdminPassword(): void {
  console.warn(
    "[DB] SECURITY: the admin account is still using the old default password. " +
      "It was published in the repository and should be considered compromised. " +
      "Change it from the admin console (Settings -> Admin access) now."
  );
}

// Moved to server/lib/phone.ts (unrelated to storage); re-exported here so existing
// `import { storage, normalizeMobile, toE164 } from "./storage"` call sites keep working
// until routes.ts itself is split. Also imported directly below since this file's own
// DatabaseStorage methods call them internally.
import { normalizeMobile, toE164 } from "./lib/phone";
export { normalizeMobile, toE164 };

export interface IStorage {
  getUser(id: string | undefined): Promise<User | undefined>;
  getUsersByIds(ids: string[]): Promise<User[]>;
  getUserByMobile(mobile: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByStripeCustomerId(stripeCustomerId: string): Promise<User | undefined>;
  checkUsernameAvailability(username: string): Promise<{ available: boolean; suggestion: string }>;
  createUser(user: InsertUser, avatarUrl?: string): Promise<User>;
  
  getCheckIn(id: string): Promise<CheckIn | undefined>;
  getCheckInsByUser(userId: string): Promise<CheckIn[]>;
  getTodayCheckIn(userId: string): Promise<CheckIn | null>;
  getTodayCheckInCount(userId: string): Promise<number>;
  getLatestCheckIn(userId: string): Promise<CheckIn | null>;
  hasUserCheckedInSince(userId: string, sinceDate: Date): Promise<boolean>;
  createCheckIn(checkIn: InsertCheckIn): Promise<CheckIn>;
  
  getConnection(id: string): Promise<PersonalConnection | undefined>;
  getConnectionsByUser(userId: string): Promise<PersonalConnection[]>;
  getPendingConnectionRequests(userId: string): Promise<PersonalConnection[]>;
  getSentConnectionRequests(userId: string): Promise<PersonalConnection[]>;
  getConnectionBetweenUsers(userAId: string, userBId: string): Promise<PersonalConnection | undefined>;
  createConnection(connection: InsertConnection): Promise<PersonalConnection>;
  updateConnectionStatus(id: string, status: string): Promise<PersonalConnection | undefined>;
  deleteConnection(id: string): Promise<void>;
  
  getFeedForUser(userId: string): Promise<FeedItem[]>;
  
  getCommunity(id: string): Promise<Community | undefined>;
  getCommunityByInviteCode(inviteCode: string): Promise<Community | undefined>;
  getCommunityByLinkToken(linkToken: string): Promise<Community | undefined>;
  getCommunitiesByUser(userId: string): Promise<Community[]>;
  getCommunitiesByOrganisation(organisationId: string): Promise<Community[]>;
  getUserMemberCommunities(userId: string): Promise<(Community & { memberCount: number; role: string; joinedAt: Date })[]>;
  isUserInCommunity(userId: string, communityId: string): Promise<boolean>;
  joinCommunity(userId: string, communityId: string): Promise<CommunityMembership>;
  createCommunity(data: { name: string; description?: string; organisationId: string; ownerUserId: string; visibilityMode: string }): Promise<Community>;
  updateCommunity(id: string, updates: Partial<Community>): Promise<Community | undefined>;
  rotateCommunityInvite(communityId: string): Promise<Community | undefined>;
  getCommunityMembers(communityId: string): Promise<(CommunityMembership & { user: User })[]>;
  getCommunityMembership(userId: string, communityId: string): Promise<CommunityMembership | undefined>;
  getUserManagedCommunities(userId: string): Promise<(Community & { organisationName: string })[]>;
  updateCommunityMemberRole(membershipId: string, role: string): Promise<CommunityMembership | undefined>;
  removeCommunityMember(communityId: string, userId: string, removedByUserId: string): Promise<void>;
  leaveCommunity(communityId: string, userId: string): Promise<void>;
  getCommunityFeed(communityId: string, userId: string): Promise<CheckIn[]>;
  getOrganisationFeed(organisationId: string, userId: string): Promise<CheckIn[]>;
  getCommunityCheckIns(communityId: string): Promise<CheckIn[]>;
  createManagerInvite(communityId: string, mobile: string): Promise<ManagerInvite>;
  getManagerInviteByToken(token: string): Promise<ManagerInvite | undefined>;
  claimManagerInvite(token: string, userId: string): Promise<ManagerInvite | undefined>;
  
  getAlertSubscriptionsByTarget(targetUserId: string): Promise<AlertSubscription[]>;
  getAlertSubscriptionsBySubscriber(subscriberUserId: string): Promise<AlertSubscription[]>;
  ensureAlertSubscriptionsForUser(userId: string): Promise<AlertSubscription[]>;
  createAlertSubscription(subscription: InsertAlertSubscription): Promise<AlertSubscription>;
  toggleAlertSubscription(id: string, subscriberUserId: string, active: boolean): Promise<AlertSubscription | undefined>;
  setAlertSubscriptionActive(subscriberId: string, targetUserId: string, active: boolean): Promise<AlertSubscription | undefined>;
  
  getSubscriptionByUser(userId: string): Promise<Subscription | undefined>;
  createSubscription(userId: string, options?: { sponsorId?: string; plan?: string; status?: string; stripeSubscriptionId?: string; stripeCustomerId?: string; }): Promise<Subscription>;
  updateSubscriptionStatus(userId: string, status: string): Promise<Subscription | undefined>;
  updateSubscriptionByUser(userId: string, updates: Partial<Subscription>): Promise<Subscription | undefined>;

  getReminderPreference(userId: string): Promise<ReminderPreference | undefined>;
  upsertReminderPreference(userId: string, enabled: boolean, time: string): Promise<ReminderPreference>;
  
  getPendingInvite(id: string): Promise<PendingInvite | undefined>;
  getPendingInvitesByMobile(mobile: string): Promise<PendingInvite[]>;
  getPendingInvitesByInviter(inviterUserId: string): Promise<PendingInvite[]>;
  createPendingInvite(invite: InsertPendingInvite): Promise<PendingInvite>;
  updatePendingInvite(id: string, updates: Partial<PendingInvite>): Promise<PendingInvite | undefined>;
  updatePendingInviteStatus(id: string, status: string): Promise<PendingInvite | undefined>;
  markFamilyInviteJoined(id: string, joinedUserId: string): Promise<PendingInvite | undefined>;
  deletePendingInvite(id: string): Promise<void>;
  deletePendingInvitesByMobile(mobile: string): Promise<void>;
  
  getPrivacySettings(userId: string): Promise<PrivacySettings | undefined>;
  
  // SMS Usage tracking
  getSmsUsage(userId: string, monthKey: string): Promise<SmsUsage | undefined>;
  canSendSms(userId: string): Promise<boolean>;
  incrementSmsCount(userId: string): Promise<void>;
  upsertPrivacySettings(userId: string, settings: Partial<InsertPrivacySettings>): Promise<PrivacySettings>;
  
  // V1: User notification preferences (red SMS toggle)
  getUserNotificationPreferences(userId: string): Promise<{ redSmsEnabled: boolean } | undefined>;
  upsertUserNotificationPreferences(userId: string, prefs: { redSmsEnabled: boolean }): Promise<{ redSmsEnabled: boolean }>;
  
  // V1: Helplines (data-driven)
  getHelplines(): Promise<{ id: string; name: string; description: string | null; phone: string; url: string | null; sortOrder: number }[]>;
  
  getAllUsers(): Promise<User[]>;
  getAllUsersIncludingAdmins(): Promise<User[]>;
  getAllCheckIns(): Promise<CheckIn[]>;
  searchCheckIns(options: {
    search?: string;
    status?: string;
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
  }): Promise<{ items: (CheckIn & { userName: string; userMobile: string })[]; total: number }>;
  getAllSubscriptions(): Promise<Subscription[]>;
  updateUser(id: string, updates: Partial<User>): Promise<User | undefined>;
  deleteUser(id: string): Promise<void>;
  
  createVerificationCode(mobile: string): Promise<string>;
  verifyCode(mobile: string, code: string): Promise<boolean>;
  setMobileVerified(userId: string): Promise<User | undefined>;
  
  // Pending Registrations (for mobile verification before account creation)
  createPendingRegistration(data: InsertPendingRegistration): Promise<PendingRegistration>;
  getPendingRegistration(id: string): Promise<PendingRegistration | undefined>;
  getPendingRegistrationByMobile(mobile: string): Promise<PendingRegistration | undefined>;
  deletePendingRegistration(id: string): Promise<void>;
  incrementPendingRegistrationAttempts(id: string): Promise<PendingRegistration | undefined>;
  updatePendingRegistrationCode(id: string, code: string, expiresAt: Date): Promise<PendingRegistration | undefined>;
  updatePendingRegistration(id: string, updates: Partial<PendingRegistration>): Promise<PendingRegistration | undefined>;
  
  setTempPassword(userId: string, tempPassword: string): Promise<User | undefined>;
  resetPassword(userId: string, newPassword: string): Promise<User | undefined>;
  updateUserPassword(userId: string, hashedPassword: string): Promise<void>;
  setHasSeenWelcome(userId: string): Promise<User | undefined>;
  
  // Cares (likes for check-ins)
  addCare(checkInId: string, userId: string): Promise<void>;
  removeCare(checkInId: string, userId: string): Promise<void>;
  hasCared(checkInId: string, userId: string): Promise<boolean>;
  getCareCount(checkInId: string): Promise<number>;
  getCaresForCheckIn(checkInId: string): Promise<{ userId: string; createdAt: Date }[]>;
  
  // Organisation management
  getOrganisation(id: string): Promise<Organisation | undefined>;
  getOrganisationByInviteCode(inviteCode: string): Promise<Organisation | undefined>;
  getAllOrganisations(): Promise<Organisation[]>;
  createOrganisation(name: string, type: string): Promise<Organisation>;
  getOrganisationMembers(organisationId: string): Promise<User[]>;
  addUserToOrganisation(userId: string, organisationId: string): Promise<User | undefined>;
  removeUserFromOrganisation(userId: string): Promise<User | undefined>;
  getOrganisationCheckIns(organisationId: string): Promise<CheckIn[]>;
  getOrganisationStats(organisationId: string): Promise<{ totalMembers: number; activeMembers: number; checkInBreakdown: { green: number; amber: number; red: number } }>;
  
  // SMS Logging
  createSmsLog(log: { userId?: string | null; type: string; toNumber: string; message: string; status: string }): Promise<SMSLog>;
  updateSmsLogResult(id: string, status: string, messageId?: string, errorMessage?: string): Promise<SMSLog | undefined>;
  getSmsLogs(limit?: number): Promise<SMSLog[]>;

  // Notification Rules
  getNotificationRules(): Promise<NotificationRule[]>;
  getNotificationRule(alertType: string): Promise<NotificationRule | undefined>;
  upsertNotificationRule(alertType: string, updates: Partial<InsertNotificationRule>): Promise<NotificationRule>;
  
  // Notification Events
  createNotificationEvent(event: InsertNotificationEvent): Promise<NotificationEvent>;
  getNotificationEventByDedupeKey(dedupeKey: string): Promise<NotificationEvent | undefined>;
  getPendingNotificationEvents(): Promise<NotificationEvent[]>;
  getScheduledNotificationEvents(beforeTime: Date): Promise<NotificationEvent[]>;
  updateNotificationEventStatus(id: string, status: string, processedAt?: Date): Promise<NotificationEvent | undefined>;
  cancelNotificationEventsForUser(userId: string, alertType: string): Promise<void>;
  
  // Notification Deliveries
  createNotificationDelivery(delivery: InsertNotificationDelivery): Promise<NotificationDelivery>;
  updateNotificationDeliveryStatus(id: string, status: string, errorMessage?: string): Promise<NotificationDelivery | undefined>;
  getDeliveriesForEvent(eventId: string): Promise<NotificationDelivery[]>;
  
  // Scheduled Jobs
  createScheduledJob(job: InsertScheduledJob): Promise<ScheduledJob>;
  getScheduledJobById(id: string): Promise<ScheduledJob | undefined>;
  getPendingScheduledJobs(beforeTime: Date): Promise<ScheduledJob[]>;
  updateScheduledJobStatus(id: string, status: string, lastError?: string): Promise<ScheduledJob | undefined>;
  cancelScheduledJobsForUser(userId: string, jobType: string): Promise<void>;
  getActiveScheduledJobForUser(userId: string, jobType: string): Promise<ScheduledJob | undefined>;
  
  // In-App Notifications
  createInAppNotification(notification: InsertInAppNotification): Promise<InAppNotification>;
  getInAppNotificationsForUser(userId: string, limit?: number): Promise<InAppNotification[]>;
  getUnreadNotificationCount(userId: string): Promise<number>;
  markNotificationAsRead(id: string, userId: string): Promise<InAppNotification | undefined>;
  markAllNotificationsAsRead(userId: string): Promise<void>;
  deleteInAppNotification(id: string, userId: string): Promise<void>;
  
  // Users who haven't checked in today (for daily reminders)
  getUsersWithNoCheckInToday(): Promise<User[]>;
  
  // Users due for reminders at a specific UK wall-clock time
  getUsersDueForReminder(time: string): Promise<User[]>;
  
  // Users with missed check-ins (no check-in in threshold hours)
  getUsersWithMissedCheckIns(thresholdHours: number): Promise<{ user: User; lastCheckIn: CheckIn | null; hoursSince: number }[]>;
  
  // Billing: Subscriptions (updated)
  getSubscriptionByUserId(userId: string): Promise<Subscription | undefined>;
  getSubscriptionByStripeId(stripeSubscriptionId: string): Promise<Subscription | undefined>;
  getSubscriptionByRevenueCatUserId(appUserId: string): Promise<Subscription | undefined>;
  getSubscriptionsForEntitlementCheck(limit: number): Promise<Subscription[]>;
  getSubscriptionsByPayerId(payerId: string): Promise<Subscription[]>;
  createBillingSubscription(subscription: InsertSubscription): Promise<Subscription>;
  updateBillingSubscription(id: string, updates: Partial<Subscription>): Promise<Subscription | undefined>;

  // Billing: RevenueCat events (webhook idempotency)
  createRevenuecatEvent(event: InsertRevenuecatEvent): Promise<RevenuecatEvent>;
  getRevenuecatEventById(eventId: string): Promise<RevenuecatEvent | undefined>;

  // Family: swap/removal cooldown audit
  recordFamilyMemberAction(action: InsertFamilyMemberAction): Promise<void>;
  countFamilyMemberActionsSince(sponsorUserId: string, since: Date): Promise<number>;
  
  // Billing: Sponsorship Commitments
  createSponsorshipCommitment(commitment: InsertSponsorshipCommitment): Promise<SponsorshipCommitment>;
  getSponsorshipCommitmentByInvite(inviteId: string): Promise<SponsorshipCommitment | undefined>;
  getSponsorshipCommitmentsBySponsor(sponsorUserId: string): Promise<SponsorshipCommitment[]>;
  updateSponsorshipCommitmentStatus(id: string, status: string): Promise<SponsorshipCommitment | undefined>;
  
  // Billing: Sponsorships
  createSponsorship(sponsorship: InsertSponsorship): Promise<Sponsorship>;
  getSponsorshipsByDependent(dependentUserId: string): Promise<Sponsorship[]>;
  getSponsorshipsBySponsor(sponsorUserId: string): Promise<Sponsorship[]>;
  updateSponsorshipStatus(id: string, status: string): Promise<Sponsorship | undefined>;
  
  // Billing: Events (for webhook idempotency)
  createBillingEvent(event: InsertBillingEvent): Promise<BillingEvent>;
  getBillingEventByStripeId(stripeEventId: string): Promise<BillingEvent | undefined>;
  
  // Billing: Update user stripe customer
  updateUserStripeCustomerId(userId: string, stripeCustomerId: string): Promise<User | undefined>;
  
  // Discount codes
  createDiscountCode(code: InsertDiscountCode): Promise<DiscountCode>;
  getDiscountCodeByCode(code: string): Promise<DiscountCode | undefined>;
  getDiscountCodeById(id: string): Promise<DiscountCode | undefined>;
  getAllDiscountCodes(): Promise<DiscountCode[]>;
  updateDiscountCode(id: string, updates: Partial<DiscountCode>): Promise<DiscountCode | undefined>;
  incrementDiscountCodeUsage(id: string): Promise<void>;
  deleteDiscountCode(id: string): Promise<void>;
  
  // System settings
  getSystemSetting(key: string): Promise<string | null>;
  setSystemSetting(key: string, value: string): Promise<void>;
  getAllSystemSettings(): Promise<{ key: string; value: string }[]>;
  
  // Message templates
  getMessageTemplate(type: string): Promise<MessageTemplate | undefined>;
  getAllMessageTemplates(): Promise<MessageTemplate[]>;
  upsertMessageTemplate(template: InsertMessageTemplate & { id?: string }): Promise<MessageTemplate>;
  updateMessageTemplate(type: string, updates: Partial<MessageTemplate>): Promise<MessageTemplate | undefined>;
  initializeDefaultTemplates(): Promise<void>;
  
  // Admin functions
  clearAllUserData(): Promise<{ deletedUsers: number }>;
}

export class DatabaseStorage implements IStorage {
  
  /**
   * Makes sure a platform admin account exists, without ever clobbering the
   * password of one that already does.
   *
   * This used to rewrite the password back to a hard-coded "Admin123!" on every
   * single boot, which meant the credential was both public (it was in the
   * repository) and impossible to change — any rotation was undone by the next
   * deploy. For an app holding mental-health data that was the highest-severity
   * issue on the list.
   *
   * Now:
   *  - an existing admin is left completely alone;
   *  - a brand-new admin takes its password from ADMIN_PASSWORD, or gets a
   *    random one printed once to the deploy log if that isn't set;
   *  - passwords are stored scrypt-hashed, never in plaintext;
   *  - if you are locked out, set ADMIN_PASSWORD plus ADMIN_PASSWORD_RESET=true
   *    for one boot to force a reset, then remove ADMIN_PASSWORD_RESET.
   */
  async ensureAdminUser(): Promise<void> {
    const adminUser = await this.getUserByUsername("admin");
    const configuredPassword = process.env.ADMIN_PASSWORD;
    const forceReset = process.env.ADMIN_PASSWORD_RESET === "true";

    if (!adminUser) {
      let password = configuredPassword;
      if (!password) {
        password = generatePassword();
        console.warn(
          "[DB] ADMIN_PASSWORD is not set. A random admin password has been " +
            "generated and is printed below. Save it now — it is not recoverable, " +
            "and this is the only time it will be shown:"
        );
        console.warn(`[DB] admin password: ${password}`);
      }

      const id = randomUUID();
      const now = new Date();
      await db.insert(users).values({
        id,
        username: "admin",
        firstName: "System",
        lastName: "Admin",
        mobile: "00000000000",
        email: "admin@cc.app",
        isAdultConfirmed: true,
        country: "United Kingdom",
        password: await hashPassword(password),
        role: "ADMIN",
        mobileVerified: true,
        avatarUrl: null,
        createdAt: now,
        updatedAt: now,
      });
      console.log("[DB] Admin user created");
      return;
    }

    if (forceReset) {
      if (!configuredPassword) {
        console.error(
          "[DB] ADMIN_PASSWORD_RESET is set but ADMIN_PASSWORD is not. " +
            "Refusing to reset the admin password to nothing — set both, or neither."
        );
        return;
      }
      await db
        .update(users)
        .set({
          password: await hashPassword(configuredPassword),
          requiresPasswordReset: false,
          updatedAt: new Date(),
        })
        .where(eq(users.id, adminUser.id));
      console.warn(
        "[DB] Admin password reset from ADMIN_PASSWORD. " +
          "Unset ADMIN_PASSWORD_RESET so this does not repeat on the next deploy."
      );
      return;
    }

    // The account exists and no reset was requested: leave the password alone.
    // Only migrate a legacy plaintext value to a hash, which changes the stored
    // representation without changing the password itself.
    if (!isHashed(adminUser.password)) {
      const wasLegacyDefault = adminUser.password === LEGACY_DEFAULT_ADMIN_PASSWORD;
      await db
        .update(users)
        .set({ password: await hashPassword(adminUser.password), updatedAt: new Date() })
        .where(eq(users.id, adminUser.id));
      console.log("[DB] Admin password migrated to hashed storage (value unchanged)");
      if (wasLegacyDefault) {
        warnLegacyAdminPassword();
      }
    } else if (await verifyPassword(LEGACY_DEFAULT_ADMIN_PASSWORD, adminUser.password)) {
      warnLegacyAdminPassword();
    }
  }

  async getUser(id: string | undefined): Promise<User | undefined> {
    if (!id) return undefined;
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUsersByIds(ids: string[]): Promise<User[]> {
    if (ids.length === 0) return [];
    return db.select().from(users).where(inArray(users.id, ids));
  }

  async getUserByMobile(mobile: string): Promise<User | undefined> {
    const normalized = normalizeMobile(mobile);
    const allUsers = await db.select().from(users);
    return allUsers.find(u => normalizeMobile(u.mobile) === normalized);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const normalized = username.toLowerCase();
    const [user] = await db.select().from(users).where(sql`lower(${users.username}) = ${normalized}`);
    return user || undefined;
  }

  async getUserByStripeCustomerId(stripeCustomerId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.stripeCustomerId, stripeCustomerId));
    return user || undefined;
  }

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
  }

  async createUser(insertUser: InsertUser, avatarUrl?: string): Promise<User> {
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
  }

  async getCheckIn(id: string): Promise<CheckIn | undefined> {
    const [checkIn] = await db.select().from(checkIns).where(eq(checkIns.id, id));
    return checkIn || undefined;
  }

  async getCheckInsByUser(userId: string): Promise<CheckIn[]> {
    return db.select().from(checkIns)
      .where(eq(checkIns.userId, userId))
      .orderBy(desc(checkIns.createdAt));
  }

  async getTodayCheckIn(userId: string): Promise<CheckIn | null> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const [checkIn] = await db.select().from(checkIns)
      .where(and(
        eq(checkIns.userId, userId),
        gte(checkIns.createdAt, today)
      ))
      .orderBy(desc(checkIns.createdAt))
      .limit(1);
    
    return checkIn || null;
  }

  async getTodayCheckInCount(userId: string): Promise<number> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(checkIns)
      .where(and(
        eq(checkIns.userId, userId),
        gte(checkIns.createdAt, today)
      ));
    
    return Number(result[0]?.count || 0);
  }

  async getLatestCheckIn(userId: string): Promise<CheckIn | null> {
    const [checkIn] = await db.select().from(checkIns)
      .where(eq(checkIns.userId, userId))
      .orderBy(desc(checkIns.createdAt))
      .limit(1);
    return checkIn || null;
  }

  async hasUserCheckedInSince(userId: string, sinceDate: Date): Promise<boolean> {
    const [checkIn] = await db.select().from(checkIns)
      .where(and(
        eq(checkIns.userId, userId),
        gte(checkIns.createdAt, sinceDate)
      ))
      .limit(1);
    return !!checkIn;
  }

  async createCheckIn(insertCheckIn: InsertCheckIn): Promise<CheckIn> {
    const id = randomUUID();
    const [checkIn] = await db.insert(checkIns).values({
      id,
      ...insertCheckIn,
      note: insertCheckIn.note || null,
      imageUrl: insertCheckIn.imageUrl || null,
      isAnonymous: insertCheckIn.isAnonymous ?? false,
      createdAt: new Date(),
    }).returning();
    return checkIn;
  }

  async getConnection(id: string): Promise<PersonalConnection | undefined> {
    const [conn] = await db.select().from(personalConnections).where(eq(personalConnections.id, id));
    return conn || undefined;
  }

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
  }

  async getPendingConnectionRequests(userId: string): Promise<PersonalConnection[]> {
    return db.select().from(personalConnections)
      .where(and(
        eq(personalConnections.userBId, userId),
        eq(personalConnections.status, "PENDING")
      ));
  }

  async getSentConnectionRequests(userId: string): Promise<PersonalConnection[]> {
    return db.select().from(personalConnections)
      .where(and(
        eq(personalConnections.userAId, userId),
        eq(personalConnections.status, "PENDING")
      ));
  }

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
  }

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
  }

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
  }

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
  }

  async getFeedForUser(userId: string): Promise<FeedItem[]> {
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
  }

  async getCommunity(id: string): Promise<Community | undefined> {
    const [community] = await db.select().from(communities).where(eq(communities.id, id));
    return community || undefined;
  }

  async getCommunitiesByUser(userId: string): Promise<Community[]> {
    return db.select().from(communities).where(eq(communities.ownerUserId, userId));
  }

  async getCommunitiesByOrganisation(organisationId: string): Promise<Community[]> {
    return db.select().from(communities)
      .where(eq(communities.organisationId, organisationId))
      .orderBy(desc(communities.createdAt));
  }

  async getUserMemberCommunities(userId: string): Promise<(Community & { memberCount: number; role: string; joinedAt: Date })[]> {
    const userMemberships = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.status, "ACTIVE")
      ))
      .orderBy(desc(communityMemberships.createdAt));
    
    const result: (Community & { memberCount: number; role: string; joinedAt: Date })[] = [];
    
    for (const membership of userMemberships) {
      const community = await this.getCommunity(membership.communityId);
      if (community && community.isActive) {
        const allMemberships = await db.select().from(communityMemberships)
          .where(and(
            eq(communityMemberships.communityId, community.id),
            eq(communityMemberships.status, "ACTIVE")
          ));
        result.push({ 
          ...community, 
          memberCount: allMemberships.length, 
          role: membership.role,
          joinedAt: membership.createdAt
        });
      }
    }
    
    return result;
  }

  async getCommunityByInviteCode(inviteCode: string): Promise<Community | undefined> {
    const [community] = await db.select().from(communities)
      .where(eq(communities.inviteCode, inviteCode.toUpperCase().trim()));
    return community || undefined;
  }

  async isUserInCommunity(userId: string, communityId: string): Promise<boolean> {
    const [membership] = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.status, "ACTIVE")
      ));
    return !!membership;
  }

  // A manager removing someone sets their membership to REMOVED. Blindly
  // inserting a fresh ACTIVE row let them walk straight back in with the same
  // code, so a removal only held until the person retyped it.
  async joinCommunity(userId: string, communityId: string): Promise<CommunityMembership> {
    const [existing] = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.communityId, communityId),
      ));

    if (existing?.status === "REMOVED") {
      throw new Error("REMOVED_FROM_COMMUNITY");
    }

    if (existing) {
      const [reactivated] = await db.update(communityMemberships)
        .set({ status: "ACTIVE" })
        .where(eq(communityMemberships.id, existing.id))
        .returning();
      return reactivated;
    }

    const id = randomUUID();
    const [membership] = await db.insert(communityMemberships).values({
      id,
      userId,
      communityId,
      role: "MEMBER",
      status: "ACTIVE",
      createdAt: new Date(),
    }).returning();
    return membership;
  }

  async getCommunityByLinkToken(linkToken: string): Promise<Community | undefined> {
    const [community] = await db.select().from(communities)
      .where(eq(communities.inviteLinkToken, linkToken));
    return community || undefined;
  }

  async createCommunity(data: { name: string; description?: string; organisationId: string; ownerUserId: string; visibilityMode: string }): Promise<Community> {
    const id = randomUUID();
    const inviteCode = this.generateRandomInviteCode();
    const inviteLinkToken = randomUUID();
    
    const [community] = await db.insert(communities).values({
      id,
      type: "ORGANISATION",
      name: data.name,
      description: data.description || null,
      organisationId: data.organisationId,
      ownerUserId: data.ownerUserId,
      visibilityMode: data.visibilityMode,
      inviteCode,
      inviteLinkToken,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();
    
    // Add owner as manager
    await db.insert(communityMemberships).values({
      id: randomUUID(),
      communityId: id,
      userId: data.ownerUserId,
      role: "MANAGER",
      status: "ACTIVE",
      createdAt: new Date(),
    });
    
    return community;
  }

  async updateCommunity(id: string, updates: Partial<Community>): Promise<Community | undefined> {
    const [updated] = await db.update(communities)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(communities.id, id))
      .returning();
    return updated || undefined;
  }

  async rotateCommunityInvite(communityId: string): Promise<Community | undefined> {
    const newInviteCode = this.generateRandomInviteCode();
    const newLinkToken = randomUUID();
    
    const [updated] = await db.update(communities)
      .set({ 
        inviteCode: newInviteCode, 
        inviteLinkToken: newLinkToken,
        updatedAt: new Date() 
      })
      .where(eq(communities.id, communityId))
      .returning();
    return updated || undefined;
  }

  async getCommunityMembers(communityId: string): Promise<(CommunityMembership & { user: User })[]> {
    const memberships = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.status, "ACTIVE")
      ))
      .orderBy(communityMemberships.createdAt);
    
    const result: (CommunityMembership & { user: User })[] = [];
    for (const m of memberships) {
      const user = await this.getUser(m.userId);
      if (user) {
        result.push({ ...m, user });
      }
    }
    return result;
  }

  async getCommunityMembership(userId: string, communityId: string): Promise<CommunityMembership | undefined> {
    const [membership] = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.status, "ACTIVE")
      ));
    return membership || undefined;
  }

  async getUserManagedCommunities(userId: string): Promise<(Community & { organisationName: string })[]> {
    const memberships = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.role, "MANAGER"),
        eq(communityMemberships.status, "ACTIVE")
      ));
    
    const result: (Community & { organisationName: string })[] = [];
    for (const m of memberships) {
      const community = await this.getCommunity(m.communityId);
      if (community && community.isActive) {
        const org = community.organisationId ? await this.getOrganisation(community.organisationId) : null;
        result.push({
          ...community,
          organisationName: org?.name || "Unknown",
        });
      }
    }
    return result;
  }

  async updateCommunityMemberRole(membershipId: string, role: string): Promise<CommunityMembership | undefined> {
    const [updated] = await db.update(communityMemberships)
      .set({ role })
      .where(eq(communityMemberships.id, membershipId))
      .returning();
    return updated || undefined;
  }

  async removeCommunityMember(communityId: string, userId: string, removedByUserId: string): Promise<void> {
    await db.update(communityMemberships)
      .set({ 
        status: "REMOVED",
        removedAt: new Date(),
        removedByUserId
      })
      .where(and(
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.userId, userId)
      ));
  }

  async leaveCommunity(communityId: string, userId: string): Promise<void> {
    await db.update(communityMemberships)
      .set({ 
        status: "LEFT",
        removedAt: new Date()
      })
      .where(and(
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.userId, userId)
      ));
  }

  async getCommunityFeed(communityId: string, userId: string): Promise<CheckIn[]> {
    // Get community and check visibility mode
    const community = await this.getCommunity(communityId);
    if (!community) return [];
    
    // Get user's membership to check role
    const membership = await this.getCommunityMembership(userId, communityId);
    if (!membership) return [];
    
    // If ADMIN_ONLY and user is not a manager, only return their own check-ins
    if (community.visibilityMode === "ADMIN_ONLY" && membership.role !== "MANAGER") {
      return db.select().from(checkIns)
        .where(and(
          eq(checkIns.communityId, communityId),
          eq(checkIns.userId, userId)
        ))
        .orderBy(desc(checkIns.createdAt));
    }
    
    // Otherwise, return all community check-ins
    return db.select().from(checkIns)
      .where(eq(checkIns.communityId, communityId))
      .orderBy(desc(checkIns.createdAt));
  }

  async getOrganisationFeed(organisationId: string, userId: string): Promise<CheckIn[]> {
    // Get user to check role
    const user = await this.getUser(userId);
    if (!user || user.organisationId !== organisationId) return [];
    
    // Organisation uses ADMIN_ONLY visibility - non-managers only see their own check-ins
    if (user.role !== "ORG_MANAGER") {
      // Get all check-ins from the current user that are part of the organisation
      // First get all org members
      const orgMembers = await this.getOrganisationMembers(organisationId);
      const orgMemberIds = orgMembers.map(m => m.id);
      
      // Only return user's own check-ins
      return db.select().from(checkIns)
        .where(eq(checkIns.userId, userId))
        .orderBy(desc(checkIns.createdAt))
        .limit(50);
    }
    
    // For managers, get all check-ins from organisation members
    const orgMembers = await this.getOrganisationMembers(organisationId);
    const orgMemberIds = orgMembers.map(m => m.id);
    
    if (orgMemberIds.length === 0) return [];
    
    return db.select().from(checkIns)
      .where(sql`${checkIns.userId} IN (${sql.join(orgMemberIds.map(id => sql`${id}`), sql`, `)})`)
      .orderBy(desc(checkIns.createdAt))
      .limit(100);
  }

  async getCommunityCheckIns(communityId: string): Promise<CheckIn[]> {
    return db.select().from(checkIns)
      .where(eq(checkIns.communityId, communityId))
      .orderBy(desc(checkIns.createdAt));
  }

  async createManagerInvite(communityId: string, mobile: string): Promise<ManagerInvite> {
    const id = randomUUID();
    const token = randomUUID();
    const normalizedMobile = normalizeMobile(mobile);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    
    const [invite] = await db.insert(managerInvites).values({
      id,
      communityId,
      mobile: normalizedMobile,
      token,
      expiresAt,
      createdAt: new Date(),
    }).returning();
    
    return invite;
  }

  async getManagerInviteByToken(token: string): Promise<ManagerInvite | undefined> {
    const [invite] = await db.select().from(managerInvites)
      .where(and(
        eq(managerInvites.token, token),
        gte(managerInvites.expiresAt, new Date())
      ));
    return invite || undefined;
  }

  async claimManagerInvite(token: string, userId: string): Promise<ManagerInvite | undefined> {
    const invite = await this.getManagerInviteByToken(token);
    if (!invite || invite.claimedAt) return undefined;
    
    // Update the invite as claimed
    const [updated] = await db.update(managerInvites)
      .set({ 
        claimedAt: new Date(),
        claimedByUserId: userId
      })
      .where(eq(managerInvites.id, invite.id))
      .returning();
    
    // Add user as manager in the community
    const existingMembership = await this.getCommunityMembership(userId, invite.communityId);
    if (existingMembership) {
      await this.updateCommunityMemberRole(existingMembership.id, "MANAGER");
    } else {
      await db.insert(communityMemberships).values({
        id: randomUUID(),
        communityId: invite.communityId,
        userId,
        role: "MANAGER",
        status: "ACTIVE",
        createdAt: new Date(),
      });
    }
    
    return updated || undefined;
  }

  async getAlertSubscriptionsByTarget(targetUserId: string): Promise<AlertSubscription[]> {
    return db.select().from(alertSubscriptions)
      .where(and(
        eq(alertSubscriptions.targetUserId, targetUserId),
        eq(alertSubscriptions.active, true)
      ));
  }

  async getAlertSubscriptionsBySubscriber(subscriberUserId: string): Promise<AlertSubscription[]> {
    return db.select().from(alertSubscriptions)
      .where(eq(alertSubscriptions.subscriberUserId, subscriberUserId));
  }

  async ensureAlertSubscriptionsForUser(userId: string): Promise<AlertSubscription[]> {
    // Get all accepted connections for this user
    const connections = await db.select().from(personalConnections)
      .where(and(
        or(
          eq(personalConnections.userAId, userId),
          eq(personalConnections.userBId, userId)
        ),
        eq(personalConnections.status, "ACCEPTED")
      ));
    
    // Get existing subscriptions for this user
    const existingSubs = await this.getAlertSubscriptionsBySubscriber(userId);
    const existingTargetIds = new Set(existingSubs.map(s => s.targetUserId));
    
    // Create missing subscriptions (default to active=true)
    for (const conn of connections) {
      const targetId = conn.userAId === userId ? conn.userBId : conn.userAId;
      if (!existingTargetIds.has(targetId)) {
        await this.createAlertSubscription({
          subscriberUserId: userId,
          targetUserId: targetId,
          channel: "SMS",
          active: true,
        });
      }
    }
    
    // Return all subscriptions (including newly created ones)
    return this.getAlertSubscriptionsBySubscriber(userId);
  }

  async createAlertSubscription(insertSub: InsertAlertSubscription): Promise<AlertSubscription> {
    // Check if subscription already exists (idempotent)
    const [existing] = await db.select().from(alertSubscriptions)
      .where(and(
        eq(alertSubscriptions.subscriberUserId, insertSub.subscriberUserId),
        eq(alertSubscriptions.targetUserId, insertSub.targetUserId)
      ));
    
    if (existing) {
      // Update to active if it exists
      const [updated] = await db.update(alertSubscriptions)
        .set({ active: insertSub.active ?? true })
        .where(eq(alertSubscriptions.id, existing.id))
        .returning();
      return updated || existing;
    }
    
    const id = randomUUID();
    const [sub] = await db.insert(alertSubscriptions).values({
      id,
      ...insertSub,
      active: insertSub.active ?? true,
      channel: insertSub.channel || "SMS",
      createdAt: new Date(),
    }).returning();
    return sub;
  }

  // Scoped to the subscriber: turning an alert off is safety-critical, so it
  // must only ever be possible for the person who receives it.
  async toggleAlertSubscription(id: string, subscriberUserId: string, active: boolean): Promise<AlertSubscription | undefined> {
    const [sub] = await db.update(alertSubscriptions)
      .set({ active })
      .where(and(
        eq(alertSubscriptions.id, id),
        eq(alertSubscriptions.subscriberUserId, subscriberUserId),
      ))
      .returning();
    return sub || undefined;
  }

  async setAlertSubscriptionActive(subscriberId: string, targetUserId: string, active: boolean): Promise<AlertSubscription | undefined> {
    // First try to update existing subscription
    const [existing] = await db.select().from(alertSubscriptions)
      .where(and(
        eq(alertSubscriptions.subscriberUserId, subscriberId),
        eq(alertSubscriptions.targetUserId, targetUserId)
      ));
    
    if (existing) {
      const [updated] = await db.update(alertSubscriptions)
        .set({ active })
        .where(eq(alertSubscriptions.id, existing.id))
        .returning();
      return updated || undefined;
    }
    
    // If no existing subscription, create one with the specified active state
    const sub = await this.createAlertSubscription({
      subscriberUserId: subscriberId,
      targetUserId: targetUserId,
      channel: "SMS",
      active: active,
    });
    return sub;
  }

  // A user can end up with more than one subscription row (e.g. a leftover
  // trial row plus a Stripe-created one). Pick the primary one deterministically
  // so the status can never flip between rows after a deploy: prefer the highest
  // access status (a paid ACTIVE sub must never be masked by a stray TRIALING
  // row), then a Stripe-linked row, then the most recently created.
  private pickPrimarySubscription(subs: Subscription[]): Subscription | undefined {
    if (subs.length <= 1) return subs[0];
    const rank: Record<string, number> = { ACTIVE: 5, PAST_DUE: 4, TRIALING: 3, CANCELLED: 2, EXPIRED: 1 };
    return [...subs].sort((a, b) => {
      const byStatus = (rank[b.status] ?? 0) - (rank[a.status] ?? 0);
      if (byStatus !== 0) return byStatus;
      const byStripe = (b.stripeSubscriptionId ? 1 : 0) - (a.stripeSubscriptionId ? 1 : 0);
      if (byStripe !== 0) return byStripe;
      return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
    })[0];
  }

  async getSubscriptionByUser(userId: string): Promise<Subscription | undefined> {
    // Match on either the legacy userId or the current beneficiaryUserId so no
    // row is missed, then choose the primary one deterministically.
    const subs = await db.select().from(subscriptions)
      .where(or(eq(subscriptions.userId, userId), eq(subscriptions.beneficiaryUserId, userId)));
    return this.pickPrimarySubscription(subs);
  }

  async createSubscription(userId: string, options?: { 
    sponsorId?: string; 
    plan?: string;
    status?: string;
    stripeSubscriptionId?: string;
    stripeCustomerId?: string;
  }): Promise<Subscription> {
    const existing = await this.getSubscriptionByUser(userId);
    if (existing) {
      console.log(`[SUBSCRIPTION] Duplicate prevented - user ${userId} already has subscription ${existing.id} (status: ${existing.status})`);
      return existing;
    }

    const id = randomUUID();
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 14);
    
    // For sponsored users (family plan members), link to sponsor
    const isSponsoredByFamily = options?.sponsorId;
    const payerId = isSponsoredByFamily ? options.sponsorId! : userId;
    const payerType = isSponsoredByFamily ? "SPONSOR" : "SELF";
    
    const [sub] = await db.insert(subscriptions).values({
      id,
      userId,
      beneficiaryUserId: userId,
      payerId,
      payerUserId: payerId,
      payerType,
      plan: options?.plan || "ANNUAL_20",
      status: options?.status || "TRIALING",
      trialEndAt: trialEnd,
      stripeSubscriptionId: options?.stripeSubscriptionId || null,
      stripeCustomerId: options?.stripeCustomerId || null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();
    return sub;
  }

  async updateSubscriptionStatus(userId: string, status: string): Promise<Subscription | undefined> {
    // Update the user's primary subscription by its id (same row the read side
    // returns), so the write can't silently miss a row whose id lives in
    // beneficiaryUserId rather than the legacy userId column.
    const target = await this.getSubscriptionByUser(userId);
    if (!target) return undefined;
    const [sub] = await db.update(subscriptions)
      .set({ status, updatedAt: new Date() })
      .where(eq(subscriptions.id, target.id))
      .returning();
    return sub || undefined;
  }

  async updateSubscriptionByUser(userId: string, updates: Partial<Subscription>): Promise<Subscription | undefined> {
    const target = await this.getSubscriptionByUser(userId);
    if (!target) return undefined;
    const [sub] = await db.update(subscriptions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(subscriptions.id, target.id))
      .returning();
    return sub || undefined;
  }

  async getReminderPreference(userId: string): Promise<ReminderPreference | undefined> {
    const [pref] = await db.select().from(reminderPreferences)
      .where(eq(reminderPreferences.userId, userId));
    return pref || undefined;
  }

  async upsertReminderPreference(userId: string, enabled: boolean, time: string): Promise<ReminderPreference> {
    const existing = await this.getReminderPreference(userId);
    
    if (existing) {
      const [updated] = await db.update(reminderPreferences)
        .set({ enabled, time })
        .where(eq(reminderPreferences.id, existing.id))
        .returning();
      return updated;
    } else {
      const id = randomUUID();
      const [pref] = await db.insert(reminderPreferences).values({
        id,
        userId,
        enabled,
        time,
        channel: "PUSH",
        createdAt: new Date(),
      }).returning();
      return pref;
    }
  }

  async getPendingInvite(id: string): Promise<PendingInvite | undefined> {
    const [invite] = await db.select().from(pendingInvites).where(eq(pendingInvites.id, id));
    return invite || undefined;
  }

  async getPendingInvitesByMobile(mobile: string): Promise<PendingInvite[]> {
    // STRICT E.164 matching - only match if targetMobileE164 is set and matches exactly
    const e164 = toE164(mobile);
    const allInvites = await db.select().from(pendingInvites);
    return allInvites.filter(invite => {
      // STRICT: Only match if targetMobileE164 exists and matches exactly
      // Legacy invites without targetMobileE164 will NOT be matched (require re-invite)
      if (!invite.targetMobileE164) {
        return false; // Reject legacy invites without E.164 target
      }
      return invite.targetMobileE164 === e164;
    });
  }

  async getPendingInvitesByInviter(inviterUserId: string): Promise<PendingInvite[]> {
    return db.select().from(pendingInvites)
      .where(eq(pendingInvites.inviterUserId, inviterUserId));
  }

  async createPendingInvite(insertInvite: InsertPendingInvite): Promise<PendingInvite> {
    const id = randomUUID();
    const [invite] = await db.insert(pendingInvites).values({
      id,
      ...insertInvite,
      willPayForInvitee: insertInvite.willPayForInvitee ?? false,
      createdAt: new Date(),
    }).returning();
    return invite;
  }

  async deletePendingInvite(id: string): Promise<void> {
    await db.delete(pendingInvites).where(eq(pendingInvites.id, id));
  }

  async updatePendingInvite(id: string, updates: Partial<PendingInvite>): Promise<PendingInvite | undefined> {
    const [updated] = await db.update(pendingInvites)
      .set(updates)
      .where(eq(pendingInvites.id, id))
      .returning();
    return updated || undefined;
  }

  async updatePendingInviteStatus(id: string, status: string): Promise<PendingInvite | undefined> {
    const [updated] = await db.update(pendingInvites)
      .set({ status })
      .where(eq(pendingInvites.id, id))
      .returning();
    return updated;
  }

  async markFamilyInviteJoined(id: string, joinedUserId: string): Promise<PendingInvite | undefined> {
    const [updated] = await db.update(pendingInvites)
      .set({ status: "JOINED", joinedUserId })
      .where(eq(pendingInvites.id, id))
      .returning();
    return updated;
  }

  async deletePendingInvitesByMobile(mobile: string): Promise<void> {
    // STRICT E.164 matching - only delete if targetMobileE164 matches exactly
    const e164 = toE164(mobile);
    const allInvites = await db.select().from(pendingInvites);
    const idsToDelete = allInvites
      .filter(invite => {
        // STRICT: Only match if targetMobileE164 exists and matches exactly
        if (!invite.targetMobileE164) {
          return false; // Skip legacy invites without E.164 target
        }
        return invite.targetMobileE164 === e164;
      })
      .map(invite => invite.id);
    
    if (idsToDelete.length > 0) {
      await db.delete(pendingInvites).where(inArray(pendingInvites.id, idsToDelete));
    }
  }

  async getPrivacySettings(userId: string): Promise<PrivacySettings | undefined> {
    const [settings] = await db.select().from(privacySettings)
      .where(eq(privacySettings.userId, userId));
    return settings || undefined;
  }

  async upsertPrivacySettings(userId: string, settings: Partial<InsertPrivacySettings>): Promise<PrivacySettings> {
    const existing = await this.getPrivacySettings(userId);
    
    if (existing) {
      const [updated] = await db.update(privacySettings)
        .set({
          shareStatusWithConnections: settings.shareStatusWithConnections ?? existing.shareStatusWithConnections,
          shareNoteWithConnections: settings.shareNoteWithConnections ?? existing.shareNoteWithConnections,
          allowAlertSubscriptions: settings.allowAlertSubscriptions ?? existing.allowAlertSubscriptions,
          showInCommunityFeed: settings.showInCommunityFeed ?? existing.showInCommunityFeed,
          updatedAt: new Date(),
        })
        .where(eq(privacySettings.id, existing.id))
        .returning();
      return updated;
    } else {
      const id = randomUUID();
      const now = new Date();
      const [newSettings] = await db.insert(privacySettings).values({
        id,
        userId,
        shareStatusWithConnections: settings.shareStatusWithConnections ?? true,
        shareNoteWithConnections: settings.shareNoteWithConnections ?? true,
        allowAlertSubscriptions: settings.allowAlertSubscriptions ?? true,
        showInCommunityFeed: settings.showInCommunityFeed ?? true,
        createdAt: now,
        updatedAt: now,
      }).returning();
      return newSettings;
    }
  }

  // V1: User notification preferences (red SMS toggle - default OFF)
  async getUserNotificationPreferences(userId: string): Promise<{ redSmsEnabled: boolean } | undefined> {
    const [pref] = await db.select().from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, userId));
    if (pref) {
      return { redSmsEnabled: pref.redSmsEnabled };
    }
    return undefined;
  }

  async upsertUserNotificationPreferences(userId: string, prefs: { redSmsEnabled: boolean }): Promise<{ redSmsEnabled: boolean }> {
    const existing = await this.getUserNotificationPreferences(userId);
    
    if (existing) {
      const [updated] = await db.update(userNotificationPreferences)
        .set({ redSmsEnabled: prefs.redSmsEnabled, updatedAt: new Date() })
        .where(eq(userNotificationPreferences.userId, userId))
        .returning();
      return { redSmsEnabled: updated.redSmsEnabled };
    } else {
      const id = randomUUID();
      const now = new Date();
      const [newPref] = await db.insert(userNotificationPreferences).values({
        id,
        userId,
        redSmsEnabled: prefs.redSmsEnabled,
        createdAt: now,
        updatedAt: now,
      }).returning();
      return { redSmsEnabled: newPref.redSmsEnabled };
    }
  }

  // V1: Helplines (data-driven)
  async getHelplines(): Promise<{ id: string; name: string; description: string | null; phone: string; url: string | null; sortOrder: number }[]> {
    const results = await db.select().from(helplines).where(eq(helplines.isActive, true)).orderBy(helplines.sortOrder);
    return results.map(h => ({
      id: h.id,
      name: h.name,
      description: h.description,
      phone: h.phone,
      url: h.url,
      sortOrder: h.sortOrder,
    }));
  }

  async getAllUsers(): Promise<User[]> {
    const allUsers = await db.select().from(users).orderBy(desc(users.createdAt));
    return allUsers.filter(u => u.role !== "ADMIN");
  }

  /**
   * Every account, admins included. getAllUsers() strips admins out so they
   * never skew the dashboard statistics, which is right for the stats but wrong
   * for anything that needs to reason about admin accounts themselves.
   */
  async getAllUsersIncludingAdmins(): Promise<User[]> {
    return db.select().from(users).orderBy(desc(users.createdAt));
  }

  async getAllCheckIns(): Promise<CheckIn[]> {
    return db.select().from(checkIns).orderBy(desc(checkIns.createdAt));
  }

  /**
   * Filtered, paged check-in search backing the admin activity feed, which was
   * previously a hard-coded slice of the 100 most recent check-ins with no way
   * to search, filter or page. Filtering happens in SQL so this stays usable
   * once the table is large.
   */
  async searchCheckIns(options: {
    search?: string;
    status?: string;
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
  }): Promise<{ items: (CheckIn & { userName: string; userMobile: string })[]; total: number }> {
    const conditions = [];

    if (options.status) {
      conditions.push(eq(checkIns.status, options.status));
    }
    if (options.from) {
      conditions.push(gte(checkIns.createdAt, options.from));
    }
    if (options.to) {
      conditions.push(lt(checkIns.createdAt, options.to));
    }
    if (options.search) {
      // Match the person or the note. ILIKE keeps it case-insensitive without
      // forcing the caller to guess at capitalisation.
      const term = `%${options.search.trim()}%`;
      conditions.push(
        sql`(${users.firstName} ILIKE ${term}
          OR ${users.lastName} ILIKE ${term}
          OR (${users.firstName} || ' ' || ${users.lastName}) ILIKE ${term}
          OR ${users.mobile} ILIKE ${term}
          OR ${checkIns.note} ILIKE ${term})`
      );
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(checkIns)
      .leftJoin(users, eq(checkIns.userId, users.id))
      .where(where);

    const rows = await db
      .select({ checkIn: checkIns, user: users })
      .from(checkIns)
      .leftJoin(users, eq(checkIns.userId, users.id))
      .where(where)
      .orderBy(desc(checkIns.createdAt))
      .limit(options.limit ?? 100)
      .offset(options.offset ?? 0);

    return {
      total: Number(count || 0),
      items: rows.map(row => ({
        ...row.checkIn,
        userName: row.user ? `${row.user.firstName} ${row.user.lastName}` : "Unknown",
        userMobile: row.user?.mobile || "Unknown",
      })),
    };
  }

  async getAllSubscriptions(): Promise<Subscription[]> {
    return db.select().from(subscriptions).orderBy(desc(subscriptions.createdAt));
  }

  async updateUser(id: string, updates: Partial<User>): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return updated || undefined;
  }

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
  }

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
  }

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
  }

  async setMobileVerified(userId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ mobileVerified: true, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  }

  // Pending Registrations
  async createPendingRegistration(data: InsertPendingRegistration): Promise<PendingRegistration> {
    const id = randomUUID();
    const normalizedMobile = normalizeMobile(data.mobile);
    
    // Delete any existing pending registration for this mobile
    await db.delete(pendingRegistrations).where(eq(pendingRegistrations.mobile, normalizedMobile));
    
    const [reg] = await db.insert(pendingRegistrations).values({
      id,
      ...data,
      mobile: normalizedMobile,
    }).returning();
    return reg;
  }

  async getPendingRegistration(id: string): Promise<PendingRegistration | undefined> {
    const [reg] = await db.select().from(pendingRegistrations)
      .where(eq(pendingRegistrations.id, id));
    return reg || undefined;
  }

  async getPendingRegistrationByMobile(mobile: string): Promise<PendingRegistration | undefined> {
    const normalized = normalizeMobile(mobile);
    const [reg] = await db.select().from(pendingRegistrations)
      .where(eq(pendingRegistrations.mobile, normalized));
    return reg || undefined;
  }

  async deletePendingRegistration(id: string): Promise<void> {
    await db.delete(pendingRegistrations).where(eq(pendingRegistrations.id, id));
  }

  async incrementPendingRegistrationAttempts(id: string): Promise<PendingRegistration | undefined> {
    const [updated] = await db.update(pendingRegistrations)
      .set({ attempts: sql`${pendingRegistrations.attempts} + 1` })
      .where(eq(pendingRegistrations.id, id))
      .returning();
    return updated || undefined;
  }

  async updatePendingRegistrationCode(id: string, code: string, expiresAt: Date): Promise<PendingRegistration | undefined> {
    const [updated] = await db.update(pendingRegistrations)
      .set({ 
        verificationCode: code, 
        codeExpiresAt: expiresAt,
        attempts: 0 
      })
      .where(eq(pendingRegistrations.id, id))
      .returning();
    return updated || undefined;
  }

  async updatePendingRegistration(id: string, updates: Partial<PendingRegistration>): Promise<PendingRegistration | undefined> {
    const [updated] = await db.update(pendingRegistrations)
      .set(updates)
      .where(eq(pendingRegistrations.id, id))
      .returning();
    return updated || undefined;
  }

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
  }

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
  }

  async updateUserPassword(userId: string, hashedPassword: string): Promise<void> {
    await db.update(users)
      .set({ password: hashedPassword, updatedAt: new Date() })
      .where(eq(users.id, userId));
  }

  async setHasSeenWelcome(userId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({
        hasSeenWelcome: true,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  }

  // SMS Usage tracking
  async getSmsUsage(userId: string, monthKey: string): Promise<SmsUsage | undefined> {
    const [usage] = await db.select().from(smsUsage)
      .where(and(eq(smsUsage.userId, userId), eq(smsUsage.monthKey, monthKey)));
    return usage || undefined;
  }

  async canSendSms(userId: string): Promise<boolean> {
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    
    const usage = await this.getSmsUsage(userId, monthKey);
    if (!usage) {
      return true; // No usage record yet, can send
    }
    
    return usage.countSent < usage.monthlyLimit;
  }

  async incrementSmsCount(userId: string): Promise<void> {
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    
    const existing = await this.getSmsUsage(userId, monthKey);
    
    if (existing) {
      await db.update(smsUsage)
        .set({ countSent: existing.countSent + 1 })
        .where(eq(smsUsage.id, existing.id));
    } else {
      await db.insert(smsUsage).values({
        id: randomUUID(),
        userId,
        monthKey,
        countSent: 1,
        monthlyLimit: 40,
      });
    }
  }

  // Cares (likes for check-ins)
  async addCare(checkInId: string, userId: string): Promise<void> {
    const existing = await db.select().from(cares)
      .where(and(eq(cares.checkInId, checkInId), eq(cares.userId, userId)));
    
    if (existing.length === 0) {
      await db.insert(cares).values({
        id: randomUUID(),
        checkInId,
        userId,
      });
    }
  }

  async removeCare(checkInId: string, userId: string): Promise<void> {
    await db.delete(cares)
      .where(and(eq(cares.checkInId, checkInId), eq(cares.userId, userId)));
  }

  async hasCared(checkInId: string, userId: string): Promise<boolean> {
    const [existing] = await db.select().from(cares)
      .where(and(eq(cares.checkInId, checkInId), eq(cares.userId, userId)));
    return !!existing;
  }

  async getCareCount(checkInId: string): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(cares)
      .where(eq(cares.checkInId, checkInId));
    return result[0]?.count || 0;
  }

  async getCaresForCheckIn(checkInId: string): Promise<{ userId: string; createdAt: Date }[]> {
    const result = await db.select({
      userId: cares.userId,
      createdAt: cares.createdAt,
    }).from(cares)
      .where(eq(cares.checkInId, checkInId))
      .orderBy(desc(cares.createdAt));
    return result;
  }

  // Organisation management
  async getOrganisation(id: string): Promise<Organisation | undefined> {
    const [org] = await db.select().from(organisations).where(eq(organisations.id, id));
    return org || undefined;
  }

  async getOrganisationByInviteCode(inviteCode: string): Promise<Organisation | undefined> {
    const [org] = await db.select().from(organisations).where(eq(organisations.inviteCode, inviteCode));
    return org || undefined;
  }

  async getAllOrganisations(): Promise<Organisation[]> {
    return db.select().from(organisations).orderBy(desc(organisations.createdAt));
  }

  async createOrganisation(name: string, type: string): Promise<Organisation> {
    const id = randomUUID();
    const inviteCode = this.generateRandomInviteCode();
    
    const [org] = await db.insert(organisations).values({
      id,
      name,
      type,
      inviteCode,
    }).returning();
    
    return org;
  }

  private generateRandomInviteCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  async getOrganisationMembers(organisationId: string): Promise<User[]> {
    return db.select().from(users)
      .where(eq(users.organisationId, organisationId))
      .orderBy(users.firstName, users.lastName);
  }

  async addUserToOrganisation(userId: string, organisationId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ organisationId, role: "ORG_MEMBER", updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  }

  async removeUserFromOrganisation(userId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ organisationId: null, role: "INDIVIDUAL", updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  }

  async getOrganisationCheckIns(organisationId: string): Promise<CheckIn[]> {
    const members = await this.getOrganisationMembers(organisationId);
    const memberIds = members.map(m => m.id);
    
    if (memberIds.length === 0) return [];
    
    return db.select().from(checkIns)
      .where(inArray(checkIns.userId, memberIds))
      .orderBy(desc(checkIns.createdAt));
  }

  async getOrganisationStats(organisationId: string): Promise<{ 
    totalMembers: number; 
    activeMembers: number; 
    checkInBreakdown: { green: number; amber: number; red: number } 
  }> {
    const members = await this.getOrganisationMembers(organisationId);
    const memberIds = members.map(m => m.id);
    
    if (memberIds.length === 0) {
      return { totalMembers: 0, activeMembers: 0, checkInBreakdown: { green: 0, amber: 0, red: 0 } };
    }
    
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    
    const allCheckIns = await db.select().from(checkIns)
      .where(inArray(checkIns.userId, memberIds));
    
    const recentCheckIns = allCheckIns.filter(c => new Date(c.createdAt) > sevenDaysAgo);
    const activeMembers = new Set(recentCheckIns.map(c => c.userId)).size;
    
    const monthlyCheckIns = allCheckIns.filter(c => new Date(c.createdAt) > thirtyDaysAgo);
    const greenCount = monthlyCheckIns.filter(c => c.status === "GREEN").length;
    const amberCount = monthlyCheckIns.filter(c => c.status === "AMBER").length;
    const redCount = monthlyCheckIns.filter(c => c.status === "RED").length;
    
    return {
      totalMembers: members.length,
      activeMembers,
      checkInBreakdown: { green: greenCount, amber: amberCount, red: redCount }
    };
  }

  async createSmsLog(log: { userId?: string | null; type: string; toNumber: string; message: string; status: string }): Promise<SMSLog> {
    const id = randomUUID();
    const [smsLog] = await db.insert(smsLogs).values({
      id,
      userId: log.userId || null,
      type: log.type,
      toNumber: log.toNumber,
      message: log.message,
      status: log.status,
      messageId: null,
      errorMessage: null,
      sentAt: new Date(),
    }).returning();
    return smsLog;
  }

  async updateSmsLogResult(id: string, status: string, messageId?: string, errorMessage?: string): Promise<SMSLog | undefined> {
    const [updated] = await db.update(smsLogs)
      .set({ 
        status, 
        messageId: messageId || null,
        errorMessage: errorMessage || null 
      })
      .where(eq(smsLogs.id, id))
      .returning();
    return updated || undefined;
  }

  async getSmsLogs(limit: number = 100): Promise<SMSLog[]> {
    return db.select().from(smsLogs)
      .orderBy(desc(smsLogs.sentAt))
      .limit(limit);
  }

  async createActivityEvent(event: {
    type: string;
    actorUserId: string;
    targetUserId: string;
    relatedUserId?: string;
    message?: string;
  }): Promise<ActivityEvent> {
    const id = randomUUID();
    const [activityEvent] = await db.insert(activityEvents).values({
      id,
      type: event.type,
      actorUserId: event.actorUserId,
      targetUserId: event.targetUserId,
      relatedUserId: event.relatedUserId || null,
      message: event.message || null,
      seen: false,
    }).returning();
    return activityEvent;
  }

  async getActivityEventsForUser(userId: string, limit: number = 20): Promise<ActivityEvent[]> {
    return db.select().from(activityEvents)
      .where(eq(activityEvents.targetUserId, userId))
      .orderBy(desc(activityEvents.createdAt))
      .limit(limit);
  }

  // ==================== NOTIFICATION SYSTEM METHODS ====================

  async getNotificationRules(): Promise<NotificationRule[]> {
    return db.select().from(notificationRules).orderBy(notificationRules.alertType);
  }

  async getNotificationRule(alertType: string): Promise<NotificationRule | undefined> {
    const [rule] = await db.select().from(notificationRules)
      .where(eq(notificationRules.alertType, alertType));
    return rule || undefined;
  }

  async upsertNotificationRule(alertType: string, updates: Partial<InsertNotificationRule>): Promise<NotificationRule> {
    const existing = await this.getNotificationRule(alertType);
    
    if (existing) {
      const [updated] = await db.update(notificationRules)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(notificationRules.id, existing.id))
        .returning();
      return updated;
    } else {
      const id = randomUUID();
      const [created] = await db.insert(notificationRules).values({
        id,
        alertType,
        enabled: updates.enabled ?? true,
        channels: updates.channels ?? "IN_APP",
        dailyTimeGmt: updates.dailyTimeGmt ?? "12:00",
        thresholdHours: updates.thresholdHours ?? 48,
        recipientGroups: updates.recipientGroups ?? "SUBJECT_USER",
        fallbackChannels: updates.fallbackChannels,
        rateLimitPerDay: updates.rateLimitPerDay ?? 1,
        templateSms: updates.templateSms,
        templateEmailSubject: updates.templateEmailSubject,
        templateEmailBody: updates.templateEmailBody,
        templateInappTitle: updates.templateInappTitle,
        templateInappBody: updates.templateInappBody,
        updatedByAdminId: updates.updatedByAdminId,
      }).returning();
      return created;
    }
  }

  async createNotificationEvent(event: InsertNotificationEvent): Promise<NotificationEvent> {
    const id = randomUUID();
    const [created] = await db.insert(notificationEvents).values({
      id,
      ...event,
    }).returning();
    return created;
  }

  async getNotificationEventByDedupeKey(dedupeKey: string): Promise<NotificationEvent | undefined> {
    const [event] = await db.select().from(notificationEvents)
      .where(eq(notificationEvents.dedupeKey, dedupeKey));
    return event || undefined;
  }

  async getPendingNotificationEvents(): Promise<NotificationEvent[]> {
    return db.select().from(notificationEvents)
      .where(and(
        eq(notificationEvents.status, "PENDING"),
        sql`${notificationEvents.scheduledFor} IS NULL OR ${notificationEvents.scheduledFor} <= NOW()`
      ))
      .orderBy(notificationEvents.triggeredAt);
  }

  async getScheduledNotificationEvents(beforeTime: Date): Promise<NotificationEvent[]> {
    return db.select().from(notificationEvents)
      .where(and(
        eq(notificationEvents.status, "SCHEDULED"),
        lt(notificationEvents.scheduledFor, beforeTime)
      ))
      .orderBy(notificationEvents.scheduledFor);
  }

  async updateNotificationEventStatus(id: string, status: string, processedAt?: Date): Promise<NotificationEvent | undefined> {
    const [updated] = await db.update(notificationEvents)
      .set({ status, processedAt: processedAt || null })
      .where(eq(notificationEvents.id, id))
      .returning();
    return updated || undefined;
  }

  async cancelNotificationEventsForUser(userId: string, alertType: string): Promise<void> {
    await db.update(notificationEvents)
      .set({ status: "CANCELLED", processedAt: new Date() })
      .where(and(
        eq(notificationEvents.subjectUserId, userId),
        eq(notificationEvents.alertType, alertType),
        or(eq(notificationEvents.status, "PENDING"), eq(notificationEvents.status, "SCHEDULED"))
      ));
  }

  async createNotificationDelivery(delivery: InsertNotificationDelivery): Promise<NotificationDelivery> {
    const id = randomUUID();
    const [created] = await db.insert(notificationDeliveries).values({
      id,
      ...delivery,
    }).returning();
    return created;
  }

  async updateNotificationDeliveryStatus(id: string, status: string, errorMessage?: string): Promise<NotificationDelivery | undefined> {
    const updates: Partial<NotificationDelivery> = { status };
    if (status === "SENT") {
      updates.sentAt = new Date();
    } else if (status === "FAILED") {
      updates.errorMessage = errorMessage || null;
    }
    
    const [updated] = await db.update(notificationDeliveries)
      .set(updates)
      .where(eq(notificationDeliveries.id, id))
      .returning();
    return updated || undefined;
  }

  async getDeliveriesForEvent(eventId: string): Promise<NotificationDelivery[]> {
    return db.select().from(notificationDeliveries)
      .where(eq(notificationDeliveries.eventId, eventId))
      .orderBy(notificationDeliveries.createdAt);
  }

  async createScheduledJob(job: InsertScheduledJob): Promise<ScheduledJob> {
    const id = randomUUID();
    const [created] = await db.insert(scheduledJobs).values({
      id,
      ...job,
    }).returning();
    return created;
  }

  async getScheduledJobById(id: string): Promise<ScheduledJob | undefined> {
    const [job] = await db.select().from(scheduledJobs).where(eq(scheduledJobs.id, id));
    return job || undefined;
  }

  async getPendingScheduledJobs(beforeTime: Date): Promise<ScheduledJob[]> {
    return db.select().from(scheduledJobs)
      .where(and(
        eq(scheduledJobs.status, "PENDING"),
        lt(scheduledJobs.scheduledFor, beforeTime)
      ))
      .orderBy(scheduledJobs.scheduledFor);
  }

  async updateScheduledJobStatus(id: string, status: string, lastError?: string): Promise<ScheduledJob | undefined> {
    const updates: Partial<ScheduledJob> = { status };
    if (status === "COMPLETED" || status === "FAILED") {
      updates.processedAt = new Date();
    }
    if (lastError) {
      updates.lastError = lastError;
      updates.attempts = sql`${scheduledJobs.attempts} + 1` as any;
    }
    
    const [updated] = await db.update(scheduledJobs)
      .set(updates)
      .where(eq(scheduledJobs.id, id))
      .returning();
    return updated || undefined;
  }

  async cancelScheduledJobsForUser(userId: string, jobType: string): Promise<void> {
    await db.update(scheduledJobs)
      .set({ status: "CANCELLED", processedAt: new Date() })
      .where(and(
        eq(scheduledJobs.targetUserId, userId),
        eq(scheduledJobs.jobType, jobType),
        eq(scheduledJobs.status, "PENDING")
      ));
  }

  async getActiveScheduledJobForUser(userId: string, jobType: string): Promise<ScheduledJob | undefined> {
    const [job] = await db.select().from(scheduledJobs)
      .where(and(
        eq(scheduledJobs.targetUserId, userId),
        eq(scheduledJobs.jobType, jobType),
        eq(scheduledJobs.status, "PENDING")
      ));
    return job || undefined;
  }

  async createInAppNotification(notification: InsertInAppNotification): Promise<InAppNotification> {
    const id = randomUUID();
    const [created] = await db.insert(inAppNotifications).values({
      id,
      ...notification,
    }).returning();
    return created;
  }

  async getInAppNotificationsForUser(userId: string, limit: number = 50): Promise<InAppNotification[]> {
    return db.select().from(inAppNotifications)
      .where(eq(inAppNotifications.userId, userId))
      .orderBy(desc(inAppNotifications.createdAt))
      .limit(limit);
  }

  async getUnreadNotificationCount(userId: string): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(inAppNotifications)
      .where(and(
        eq(inAppNotifications.userId, userId),
        eq(inAppNotifications.read, false)
      ));
    return Number(result[0]?.count || 0);
  }

  // Scoped by user as well as id: an id on its own is not proof of ownership.
  async markNotificationAsRead(id: string, userId: string): Promise<InAppNotification | undefined> {
    const [updated] = await db.update(inAppNotifications)
      .set({ read: true, readAt: new Date() })
      .where(and(eq(inAppNotifications.id, id), eq(inAppNotifications.userId, userId)))
      .returning();
    return updated || undefined;
  }

  async markAllNotificationsAsRead(userId: string): Promise<void> {
    await db.update(inAppNotifications)
      .set({ read: true, readAt: new Date() })
      .where(and(
        eq(inAppNotifications.userId, userId),
        eq(inAppNotifications.read, false)
      ));
  }

  async deleteInAppNotification(id: string, userId: string): Promise<void> {
    await db.delete(inAppNotifications)
      .where(and(eq(inAppNotifications.id, id), eq(inAppNotifications.userId, userId)));
  }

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
  }

  /**
   * `time` is a UK wall-clock "HH:MM" string, matched against the same format
   * stored in reminder_preferences.time. The caller resolves the current UK
   * hour; the day window here is the UK day, not the UTC one, so a check-in
   * made after midnight BST counts against the right day.
   */
  async getUsersDueForReminder(time: string): Promise<User[]> {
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
  }

  async getUsersWithMissedCheckIns(thresholdHours: number): Promise<{ user: User; lastCheckIn: CheckIn | null; hoursSince: number }[]> {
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
  }

  async ensureDefaultNotificationRules(): Promise<void> {
    const existingRules = await this.getNotificationRules();
    
    if (existingRules.length === 0) {
      const appUrl = process.env.APP_URL || "https://app.check-inapp.com";
      // SMS notifications are OFF by default - users/admins can enable later
      await this.upsertNotificationRule("DAILY_REMINDER", {
        enabled: true,
        channels: "IN_APP",
        dailyTimeGmt: "12:00",
        recipientGroups: "SUBJECT_USER",
        templateSms: `Hi {name}, don't forget to check in today on Check-In. How are you doing? ${appUrl}/checkin`,
        templateInappTitle: "Daily Reminder",
        templateInappBody: "Don't forget to check in today. How are you doing?",
      });
      
      await this.upsertNotificationRule("MISSED_CHECKIN", {
        enabled: true,
        channels: "IN_APP",
        thresholdHours: 48,
        recipientGroups: "PERSONAL_CONNECTIONS",
        templateSms: "{name} hasn't checked in for 48 hours. You may want to reach out to them.",
        templateInappTitle: "Missed Check-In Alert",
        templateInappBody: "{name} hasn't checked in for {hours} hours. Consider reaching out to them.",
      });
      
      await this.upsertNotificationRule("RED_ALERT", {
        enabled: true,
        channels: "IN_APP",
        recipientGroups: "PERSONAL_CONNECTIONS",
        templateSms: "{name} has checked in as \"struggling\" on Check-In. You may want to reach out.",
        templateInappTitle: "Red Alert",
        templateInappBody: "{name} has checked in as struggling. Consider reaching out to them.",
      });
      
      console.log("[NOTIFICATIONS] Default notification rules created (SMS off by default)");
    }
  }

  // Billing: Subscriptions
  async getSubscriptionByUserId(userId: string): Promise<Subscription | undefined> {
    const subs = await db.select().from(subscriptions)
      .where(or(eq(subscriptions.userId, userId), eq(subscriptions.beneficiaryUserId, userId)));
    return this.pickPrimarySubscription(subs);
  }

  async getSubscriptionByStripeId(stripeSubscriptionId: string): Promise<Subscription | undefined> {
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId));
    return sub || undefined;
  }

  async getSubscriptionByRevenueCatUserId(appUserId: string): Promise<Subscription | undefined> {
    const [sub] = await db.select().from(subscriptions)
      .where(eq(subscriptions.revenuecatUserId, appUserId));
    return sub || undefined;
  }

  // Rows we believe are live and that the stores are the source of truth for,
  // least-recently-checked first so a capped batch works its way round everyone.
  // Sponsored rows are excluded: they mirror their payer, who is checked here.
  async getSubscriptionsForEntitlementCheck(limit: number): Promise<Subscription[]> {
    return db.select().from(subscriptions)
      .where(and(
        inArray(subscriptions.status, ["ACTIVE", "TRIALING", "PAST_DUE"]),
        eq(subscriptions.payerType, "SELF"),
        inArray(subscriptions.store, ["APP_STORE", "PLAY_STORE"]),
      ))
      .orderBy(sql`${subscriptions.updatedAt} ASC NULLS FIRST`)
      .limit(limit);
  }

  async getSubscriptionsByPayerId(payerId: string): Promise<Subscription[]> {
    return db.select().from(subscriptions).where(
      and(
        eq(subscriptions.payerId, payerId),
        ne(subscriptions.userId, payerId) // Exclude the payer's own subscription
      )
    );
  }

  async createRevenuecatEvent(event: InsertRevenuecatEvent): Promise<RevenuecatEvent> {
    const id = randomUUID();
    const [created] = await db.insert(revenuecatEvents).values({
      id,
      ...event,
    }).returning();
    return created;
  }

  async getRevenuecatEventById(eventId: string): Promise<RevenuecatEvent | undefined> {
    const [row] = await db.select().from(revenuecatEvents)
      .where(eq(revenuecatEvents.eventId, eventId));
    return row || undefined;
  }

  async recordFamilyMemberAction(action: InsertFamilyMemberAction): Promise<void> {
    await db.insert(familyMemberActions).values({
      id: randomUUID(),
      ...action,
    });
  }

  async countFamilyMemberActionsSince(sponsorUserId: string, since: Date): Promise<number> {
    const rows = await db.select().from(familyMemberActions).where(
      and(
        eq(familyMemberActions.sponsorUserId, sponsorUserId),
        gte(familyMemberActions.createdAt, since),
      )
    );
    return rows.length;
  }

  async createBillingSubscription(subscription: InsertSubscription): Promise<Subscription> {
    if (subscription.userId) {
      const existing = await this.getSubscriptionByUser(subscription.userId);
      if (existing) {
        console.log(`[SUBSCRIPTION] Duplicate billing subscription prevented - user ${subscription.userId} already has subscription ${existing.id}`);
        return existing;
      }
    }
    const id = randomUUID();
    const now = new Date();
    const [created] = await db.insert(subscriptions).values({
      id,
      ...subscription,
      createdAt: now,
      updatedAt: now,
    }).returning();
    return created;
  }

  async updateBillingSubscription(id: string, updates: Partial<Subscription>): Promise<Subscription | undefined> {
    const [updated] = await db.update(subscriptions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(subscriptions.id, id))
      .returning();
    return updated || undefined;
  }

  // Billing: Sponsorship Commitments
  async createSponsorshipCommitment(commitment: InsertSponsorshipCommitment): Promise<SponsorshipCommitment> {
    const id = randomUUID();
    const [created] = await db.insert(sponsorshipCommitments).values({
      id,
      ...commitment,
      createdAt: new Date(),
    }).returning();
    return created;
  }

  async getSponsorshipCommitmentByInvite(inviteId: string): Promise<SponsorshipCommitment | undefined> {
    const [commitment] = await db.select().from(sponsorshipCommitments)
      .where(and(
        eq(sponsorshipCommitments.inviteId, inviteId),
        eq(sponsorshipCommitments.status, "ACTIVE")
      ));
    return commitment || undefined;
  }

  async getSponsorshipCommitmentsBySponsor(sponsorUserId: string): Promise<SponsorshipCommitment[]> {
    return db.select().from(sponsorshipCommitments)
      .where(eq(sponsorshipCommitments.sponsorUserId, sponsorUserId));
  }

  async updateSponsorshipCommitmentStatus(id: string, status: string): Promise<SponsorshipCommitment | undefined> {
    const [updated] = await db.update(sponsorshipCommitments)
      .set({ status })
      .where(eq(sponsorshipCommitments.id, id))
      .returning();
    return updated || undefined;
  }

  // Billing: Sponsorships
  async createSponsorship(sponsorship: InsertSponsorship): Promise<Sponsorship> {
    const id = randomUUID();
    const [created] = await db.insert(sponsorships).values({
      id,
      ...sponsorship,
      createdAt: new Date(),
    }).returning();
    return created;
  }

  async getSponsorshipsByDependent(dependentUserId: string): Promise<Sponsorship[]> {
    return db.select().from(sponsorships)
      .where(eq(sponsorships.dependentUserId, dependentUserId));
  }

  async getSponsorshipsBySponsor(sponsorUserId: string): Promise<Sponsorship[]> {
    return db.select().from(sponsorships)
      .where(eq(sponsorships.sponsorUserId, sponsorUserId));
  }

  async updateSponsorshipStatus(id: string, status: string): Promise<Sponsorship | undefined> {
    const [updated] = await db.update(sponsorships)
      .set({ status })
      .where(eq(sponsorships.id, id))
      .returning();
    return updated || undefined;
  }

  // Billing: Events (for webhook idempotency)
  async createBillingEvent(event: InsertBillingEvent): Promise<BillingEvent> {
    const id = randomUUID();
    const [created] = await db.insert(billingEvents).values({
      id,
      ...event,
      processedAt: new Date(),
    }).returning();
    return created;
  }

  async getBillingEventByStripeId(stripeEventId: string): Promise<BillingEvent | undefined> {
    const [event] = await db.select().from(billingEvents)
      .where(eq(billingEvents.stripeEventId, stripeEventId));
    return event || undefined;
  }

  // Billing: Update user stripe customer
  async updateUserStripeCustomerId(userId: string, stripeCustomerId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ stripeCustomerId, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  }

  // Discount codes
  async createDiscountCode(code: InsertDiscountCode): Promise<DiscountCode> {
    const id = randomUUID();
    const now = new Date();
    const [created] = await db.insert(discountCodes).values({
      id,
      ...code,
      code: code.code.toUpperCase(), // Normalize code to uppercase
      createdAt: now,
      updatedAt: now,
    }).returning();
    return created;
  }

  async getDiscountCodeByCode(code: string): Promise<DiscountCode | undefined> {
    const [result] = await db.select().from(discountCodes)
      .where(eq(discountCodes.code, code.toUpperCase()));
    return result || undefined;
  }

  async getDiscountCodeById(id: string): Promise<DiscountCode | undefined> {
    const [result] = await db.select().from(discountCodes)
      .where(eq(discountCodes.id, id));
    return result || undefined;
  }

  async getAllDiscountCodes(): Promise<DiscountCode[]> {
    return db.select().from(discountCodes).orderBy(desc(discountCodes.createdAt));
  }

  async updateDiscountCode(id: string, updates: Partial<DiscountCode>): Promise<DiscountCode | undefined> {
    const [updated] = await db.update(discountCodes)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(discountCodes.id, id))
      .returning();
    return updated || undefined;
  }

  async incrementDiscountCodeUsage(id: string): Promise<void> {
    await db.update(discountCodes)
      .set({ 
        usedCount: sql`${discountCodes.usedCount} + 1`,
        updatedAt: new Date()
      })
      .where(eq(discountCodes.id, id));
  }

  async deleteDiscountCode(id: string): Promise<void> {
    await db.delete(discountCodes).where(eq(discountCodes.id, id));
  }

  // System settings methods
  async getSystemSetting(key: string): Promise<string | null> {
    const [setting] = await db.select().from(systemSettings).where(eq(systemSettings.key, key));
    return setting?.value || null;
  }

  async setSystemSetting(key: string, value: string): Promise<void> {
    await db.insert(systemSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value, updatedAt: new Date() }
      });
  }

  async getAllSystemSettings(): Promise<{ key: string; value: string }[]> {
    const settings = await db.select().from(systemSettings);
    return settings.map(s => ({ key: s.key, value: s.value }));
  }

  // Message template methods
  async getMessageTemplate(type: string): Promise<MessageTemplate | undefined> {
    const [template] = await db.select().from(messageTemplates).where(eq(messageTemplates.type, type));
    return template;
  }

  async getAllMessageTemplates(): Promise<MessageTemplate[]> {
    return db.select().from(messageTemplates).orderBy(messageTemplates.name);
  }

  async upsertMessageTemplate(template: InsertMessageTemplate & { id?: string }): Promise<MessageTemplate> {
    const id = template.id || randomUUID();
    const now = new Date();
    
    const [result] = await db.insert(messageTemplates)
      .values({
        ...template,
        id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: messageTemplates.type,
        set: {
          template: template.template,
          name: template.name,
          description: template.description,
          placeholders: template.placeholders,
          isActive: template.isActive,
          updatedBy: template.updatedBy,
          updatedAt: now,
        }
      })
      .returning();
    
    return result;
  }

  async updateMessageTemplate(type: string, updates: Partial<MessageTemplate>): Promise<MessageTemplate | undefined> {
    const [result] = await db.update(messageTemplates)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(messageTemplates.type, type))
      .returning();
    return result;
  }

  async initializeDefaultTemplates(): Promise<void> {
    const defaults: Array<{
      type: string;
      channel: string;
      name: string;
      description: string;
      template: string;
      placeholders: string[];
    }> = [
      {
        type: "VERIFY",
        channel: "SMS",
        name: "Verification Code",
        description: "Sent when a user needs to verify their mobile number",
        template: "Your Check-In verification code is: {{code}}. This code expires in 10 minutes.",
        placeholders: ["code"]
      },
      {
        type: "INVITE",
        channel: "SMS",
        name: "Invite to Join",
        description: "Sent when a user invites someone to join the app",
        template: "{{inviterName}} has invited you to Check-In, a wellbeing check-in app. Join here: {{joinUrl}}",
        placeholders: ["inviterName", "joinUrl"]
      },
      {
        type: "FAMILY_INVITE",
        channel: "SMS",
        name: "Family Plan Invite",
        description: "Sent when a family plan subscriber invites a family member",
        template: "{{inviterName}} has invited you to join their Check-In family plan. Get started here: {{joinUrl}}",
        placeholders: ["inviterName", "joinUrl"]
      },
      {
        type: "REMINDER",
        channel: "SMS",
        name: "Daily Check-in Reminder",
        description: "Sent as a daily reminder to check in",
        template: "Hi {{userName}}, don't forget to check in today on Check-In. How are you doing? {{appUrl}}",
        placeholders: ["userName", "appUrl"]
      },
      {
        type: "RED_ALERT",
        channel: "SMS",
        name: "Need Support Alert",
        description: "Sent when a connection checks in as needing support",
        template: "{{connectionName}} has checked in as \"struggling\" on Check-In. You may want to reach out to them.",
        placeholders: ["connectionName"]
      },
      {
        type: "CONNECTION_REQUEST",
        channel: "SMS",
        name: "Connection Request",
        description: "Sent when someone requests to connect",
        template: "{{requesterName}} wants to connect with you on Check-In. Open the app to accept or decline: {{appUrl}}",
        placeholders: ["requesterName", "appUrl"]
      },
      {
        type: "CONNECTION_ACCEPTED",
        channel: "SMS",
        name: "Connection Accepted",
        description: "Sent when a connection request is accepted",
        template: "{{accepterName}} has accepted your connection request on Check-In! You can now see each other's check-ins: {{appUrl}}",
        placeholders: ["accepterName", "appUrl"]
      },
      {
        type: "CARE",
        channel: "SMS",
        name: "Someone Cares",
        description: "Sent when someone sends a care gesture",
        template: "{{carerName}} cares about your recent check-in on Check-In. Someone is thinking of you!",
        placeholders: ["carerName"]
      },
      {
        type: "TEMP_PASSWORD",
        channel: "SMS",
        name: "Temporary Password",
        description: "Sent when a temporary password is generated",
        template: "Your Check-In temporary password is: {{tempPassword}}. Please sign in and reset your password immediately.",
        placeholders: ["tempPassword"]
      }
    ];

    for (const def of defaults) {
      // Only insert if doesn't exist
      const existing = await this.getMessageTemplate(def.type);
      if (!existing) {
        await this.upsertMessageTemplate({
          type: def.type,
          channel: def.channel,
          name: def.name,
          description: def.description,
          template: def.template,
          defaultTemplate: def.template,
          placeholders: JSON.stringify(def.placeholders),
          isActive: true,
        });
      }
    }
  }

  async clearAllUserData(): Promise<{ deletedUsers: number }> {
    // Get admin user ID first
    const adminUser = await this.getUserByUsername("admin");
    if (!adminUser) {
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
    await db.delete(subscriptions).where(ne(subscriptions.userId, adminUser.id));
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
    await db.delete(communities).where(ne(communities.ownerUserId, adminUser.id));
    
    // Delete all non-admin users
    await db.delete(users).where(ne(users.username, "admin"));
    
    console.log(`[ADMIN] Cleared all user data. Deleted ${userIds.length} users.`);
    
    return { deletedUsers: userIds.length };
  }
}

export const storage = new DatabaseStorage();

storage.ensureAdminUser().catch(err => {
  console.error("[DB] Failed to ensure admin user:", err);
});

storage.ensureDefaultNotificationRules().catch(err => {
  console.error("[DB] Failed to ensure notification rules:", err);
});

storage.initializeDefaultTemplates().catch(err => {
  console.error("[DB] Failed to initialize message templates:", err);
});
