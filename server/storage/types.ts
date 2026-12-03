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
  type DiscountCode,
  type InsertDiscountCode,
  type MessageTemplate,
  type InsertMessageTemplate,
} from "@shared/schema";

// The single contract every storage/*.ts group store implements a slice of.
// server/storage/index.ts composes the full `storage: IStorage` singleton by
// spreading every group's store object together — see that file for the
// composition and server/routes/* for IStorage never being imported directly
// by route code (everything calls through `storage`).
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

  // Admin functions
  clearAllUserData(): Promise<{ deletedUsers: number }>;

  // Activity events
  createActivityEvent(event: {
    type: string;
    actorUserId: string;
    targetUserId: string;
    relatedUserId?: string;
    message?: string;
  }): Promise<ActivityEvent>;
  getActivityEventsForUser(userId: string, limit?: number): Promise<ActivityEvent[]>;
}
