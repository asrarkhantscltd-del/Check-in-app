import { pgTable, text, varchar, date, timestamp, boolean, pgEnum, integer, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Enums
export const userRoleEnum = pgEnum("user_role", ["INDIVIDUAL", "ORG_ADMIN", "ORG_MEMBER", "ADMIN"]);
export const checkInStatusEnum = pgEnum("check_in_status", ["GREEN", "AMBER", "RED"]);
export const connectionStatusEnum = pgEnum("connection_status", ["PENDING", "ACCEPTED", "REMOVED"]);
export const communityTypeEnum = pgEnum("community_type", ["PERSONAL", "ORGANISATION"]);
export const memberRoleEnum = pgEnum("member_role", ["MEMBER", "ADMIN", "LINE_MANAGER", "MH_FIRST_AIDER"]);
export const subscriptionStatusEnum = pgEnum("subscription_status", ["TRIAL", "ACTIVE", "GRACE", "EXPIRED"]);
export const organisationTypeEnum = pgEnum("organisation_type", ["COMPANY", "CHARITY", "CLUB"]);
export const smsTypeEnum = pgEnum("sms_type", ["VERIFY", "INVITE", "REMINDER", "RED_ALERT"]);

// Organisations table
export const organisations = pgTable("organisations", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull(), // COMPANY, CHARITY, CLUB
  inviteCode: text("invite_code").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Users table
export const users = pgTable("users", {
  id: varchar("id", { length: 36 }).primaryKey(),
  username: text("username").notNull().unique(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  mobile: text("mobile").notNull().unique(),
  email: text("email"),
  isAdultConfirmed: boolean("is_adult_confirmed").notNull().default(false),
  country: text("country").notNull(),
  password: text("password").notNull(),
  role: text("role").notNull().default("INDIVIDUAL"),
  mobileVerified: boolean("mobile_verified").notNull().default(false),
  avatarUrl: text("avatar_url"),
  organisationId: varchar("organisation_id", { length: 36 }),
  hasSeenWelcome: boolean("has_seen_welcome").notNull().default(false),
  requiresPasswordReset: boolean("requires_password_reset").notNull().default(false),
  stripeCustomerId: text("stripe_customer_id"),
  reminderTimeGmt: text("reminder_time_gmt"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  // getOrganisationMembers filters every org/community-feed/stats call by this.
  index("users_organisation_id_idx").on(table.organisationId),
]);

// Verification codes table (for mobile verification)
export const verificationCodes = pgTable("verification_codes", {
  id: varchar("id", { length: 36 }).primaryKey(),
  mobile: text("mobile").notNull(),
  code: varchar("code", { length: 4 }).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("verification_codes_mobile_idx").on(table.mobile),
]);

// Pending registrations - holds registration data until mobile is verified
// OTP-first flow: Step 1 creates partial data (mobile + names), Step 3 completes with username/password
export const pendingRegistrations = pgTable("pending_registrations", {
  id: varchar("id", { length: 36 }).primaryKey(),
  mobile: text("mobile").notNull(),
  username: text("username"), // Nullable - set in complete step
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  country: text("country"), // Nullable - set in complete step
  password: text("password"), // Nullable - set in complete step (already hashed)
  isAdultConfirmed: boolean("is_adult_confirmed").notNull().default(false),
  mobileVerified: boolean("mobile_verified").notNull().default(false), // Set true after OTP verified
  inviteId: varchar("invite_id", { length: 36 }), // Optional invite reference
  connectWithInviter: boolean("connect_with_inviter").default(false),
  verificationCode: varchar("verification_code", { length: 6 }).notNull(),
  codeExpiresAt: timestamp("code_expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(), // Full registration expires
}, (table) => [
  index("pending_registrations_mobile_idx").on(table.mobile),
]);

// Check-ins table
export const checkIns = pgTable("check_ins", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  communityId: varchar("community_id", { length: 36 }), // Optional - for community-scoped check-ins
  status: text("status").notNull(), // GREEN, AMBER, RED
  note: text("note"),
  imageUrl: text("image_url"),
  isAnonymous: boolean("is_anonymous").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  // getCheckInsByUser/getTodayCheckIn/getLatestCheckIn/hasUserCheckedInSince all
  // filter by userId then order by createdAt — the single hottest table in the app.
  index("check_ins_user_id_idx").on(table.userId),
  index("check_ins_created_at_idx").on(table.createdAt),
  index("check_ins_community_id_idx").on(table.communityId),
]);

// Cares table (like "likes" for check-ins)
export const cares = pgTable("cares", {
  id: varchar("id", { length: 36 }).primaryKey(),
  checkInId: varchar("check_in_id", { length: 36 }).notNull(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  // getCareCount/getCaresForCheckIn/hasCared run on every feed card rendered.
  index("cares_check_in_id_idx").on(table.checkInId),
  index("cares_user_id_idx").on(table.userId),
]);

// Privacy settings table
export const privacySettings = pgTable("privacy_settings", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull().unique(),
  shareStatusWithConnections: boolean("share_status_with_connections").notNull().default(true),
  shareNoteWithConnections: boolean("share_note_with_connections").notNull().default(true),
  allowAlertSubscriptions: boolean("allow_alert_subscriptions").notNull().default(true),
  showInCommunityFeed: boolean("show_in_community_feed").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Community visibility modes
export const communityVisibilityEnum = pgEnum("community_visibility", ["ALL_SEE_ALL", "ADMIN_ONLY"]);

// Communities table
export const communities = pgTable("communities", {
  id: varchar("id", { length: 36 }).primaryKey(),
  type: text("type").notNull(), // PERSONAL, ORGANISATION
  name: text("name").notNull(),
  description: text("description"),
  brandColour: text("brand_colour"),
  organisationId: varchar("organisation_id", { length: 36 }),
  ownerUserId: varchar("owner_user_id", { length: 36 }).notNull(),
  visibilityMode: text("visibility_mode").notNull().default("ALL_SEE_ALL"), // ALL_SEE_ALL or ADMIN_ONLY
  inviteCode: text("invite_code").notNull().unique(),
  inviteLinkToken: text("invite_link_token").notNull().unique(), // For URL-based invites
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Community membership status enum
export const membershipStatusEnum = pgEnum("membership_status", ["ACTIVE", "REMOVED", "LEFT"]);

// Community memberships
export const communityMemberships = pgTable("community_memberships", {
  id: varchar("id", { length: 36 }).primaryKey(),
  communityId: varchar("community_id", { length: 36 }).notNull(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  role: text("role").notNull().default("MEMBER"), // MEMBER, MANAGER
  status: text("status").notNull().default("ACTIVE"), // ACTIVE, REMOVED, LEFT
  removedAt: timestamp("removed_at"),
  removedByUserId: varchar("removed_by_user_id", { length: 36 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("community_memberships_community_id_idx").on(table.communityId),
  index("community_memberships_user_id_idx").on(table.userId),
]);

// Manager invites - for SMS-based manager provisioning
export const managerInvites = pgTable("manager_invites", {
  id: varchar("id", { length: 36 }).primaryKey(),
  communityId: varchar("community_id", { length: 36 }).notNull(),
  mobile: text("mobile").notNull(),
  token: text("token").notNull().unique(), // Tokenized link for claiming
  expiresAt: timestamp("expires_at").notNull(),
  claimedAt: timestamp("claimed_at"),
  claimedByUserId: varchar("claimed_by_user_id", { length: 36 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("manager_invites_community_id_idx").on(table.communityId),
]);

// Personal connections
export const personalConnections = pgTable("personal_connections", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userAId: varchar("user_a_id", { length: 36 }).notNull(),
  userBId: varchar("user_b_id", { length: 36 }).notNull(),
  status: text("status").notNull().default("PENDING"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  acceptedAt: timestamp("accepted_at"), // When connection was accepted - used to filter visible check-ins
}, (table) => [
  // Connections are looked up from either side (A or B) on nearly every feed load.
  index("personal_connections_user_a_id_idx").on(table.userAId),
  index("personal_connections_user_b_id_idx").on(table.userBId),
]);

// Alert subscriptions
export const alertSubscriptions = pgTable("alert_subscriptions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  subscriberUserId: varchar("subscriber_user_id", { length: 36 }).notNull(),
  targetUserId: varchar("target_user_id", { length: 36 }).notNull(),
  channel: text("channel").notNull().default("SMS"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("alert_subscriptions_subscriber_user_id_idx").on(table.subscriberUserId),
  index("alert_subscriptions_target_user_id_idx").on(table.targetUserId),
]);

// Subscriptions - represents entitlement for a user (regardless of payer)
export const subscriptions = pgTable("subscriptions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }), // Legacy field (nullable now)
  beneficiaryUserId: varchar("beneficiary_user_id", { length: 36 }).notNull(), // The beneficiary
  payerId: varchar("payer_id", { length: 36 }).notNull(), // Who pays (self or sponsor user id)
  payerType: text("payer_type").notNull(), // SELF or SPONSOR
  payerUserId: varchar("payer_user_id", { length: 36 }), // Legacy field
  plan: text("plan").default("ANNUAL_20"), // MONTHLY_2 or ANNUAL_20
  status: text("status").notNull().default("TRIALING"), // TRIALING, ACTIVE, PAST_DUE, CANCELLED, EXPIRED
  trialEndAt: timestamp("trial_end_at"),
  graceEndAt: timestamp("grace_end_at"),
  currentPeriodEndAt: timestamp("current_period_end_at"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  stripeCustomerId: text("stripe_customer_id"), // Customer that pays (self or sponsor)
  // RevenueCat (in-app purchase) fields. store distinguishes the source of truth:
  // APP_STORE / PLAY_STORE = RevenueCat IAP, STRIPE = grandfathered legacy web sub,
  // PROMOTIONAL = org-code / backend-granted access.
  store: text("store"), // APP_STORE, PLAY_STORE, STRIPE, PROMOTIONAL
  productId: text("product_id"), // store product identifier (e.g. checkin_individual_annual)
  entitlement: text("entitlement"), // RevenueCat entitlement id (e.g. premium)
  revenuecatUserId: text("revenuecat_user_id"), // RevenueCat App User ID (== our userId)
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at"),
}, (table) => [
  index("subscriptions_beneficiary_user_id_idx").on(table.beneficiaryUserId),
  index("subscriptions_payer_id_idx").on(table.payerId),
  index("subscriptions_stripe_subscription_id_idx").on(table.stripeSubscriptionId),
  index("subscriptions_revenuecat_user_id_idx").on(table.revenuecatUserId),
]);

// Sponsorship Commitments - created when inviter chooses "I will pay"
export const sponsorshipCommitments = pgTable("sponsorship_commitments", {
  id: varchar("id", { length: 36 }).primaryKey(),
  inviteId: varchar("invite_id", { length: 36 }).notNull(),
  sponsorUserId: varchar("sponsor_user_id", { length: 36 }).notNull(),
  plan: text("plan").notNull().default("ANNUAL_20"), // ANNUAL_20 or MONTHLY_2
  trialDays: integer("trial_days").notNull().default(7),
  sponsorConsentAt: timestamp("sponsor_consent_at").notNull(),
  sponsorConsentVersion: text("sponsor_consent_version").notNull().default("v1.0"),
  status: text("status").notNull().default("ACTIVE"), // ACTIVE, REVOKED, CONSUMED
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Sponsorships - tracks sponsor → dependent relationship
export const sponsorships = pgTable("sponsorships", {
  id: varchar("id", { length: 36 }).primaryKey(),
  sponsorUserId: varchar("sponsor_user_id", { length: 36 }).notNull(),
  dependentUserId: varchar("dependent_user_id", { length: 36 }).notNull(),
  inviteId: varchar("invite_id", { length: 36 }).notNull(),
  commitmentId: varchar("commitment_id", { length: 36 }).notNull(),
  subscriptionId: varchar("subscription_id", { length: 36 }).notNull(),
  status: text("status").notNull().default("TRIALING"), // TRIALING, ACTIVE, CANCELLED, FAILED
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Billing Events - store webhook processing for idempotency
export const billingEvents = pgTable("billing_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  stripeEventId: text("stripe_event_id").notNull().unique(),
  type: text("type").notNull(),
  processedAt: timestamp("processed_at").defaultNow().notNull(),
  payloadJson: text("payload_json"),
  status: text("status").notNull().default("PROCESSED"), // PROCESSED, FAILED
  error: text("error"),
});

// RevenueCat Events - webhook processing for idempotency (IAP source of truth)
export const revenuecatEvents = pgTable("revenuecat_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  eventId: text("event_id").notNull().unique(), // RevenueCat event id
  type: text("type").notNull(), // INITIAL_PURCHASE, RENEWAL, CANCELLATION, EXPIRATION, ...
  appUserId: text("app_user_id"), // RevenueCat App User ID (our userId)
  processedAt: timestamp("processed_at").defaultNow().notNull(),
  payloadJson: text("payload_json"),
  status: text("status").notNull().default("PROCESSED"), // PROCESSED, FAILED
  error: text("error"),
});

// Family member actions - audit trail powering the swap/removal cooldown
// (~1 change per slot per rolling 30 days). action: REMOVE, SWAP_OUT, SWAP_IN
export const familyMemberActions = pgTable("family_member_actions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  sponsorUserId: varchar("sponsor_user_id", { length: 36 }).notNull(),
  dependentUserId: varchar("dependent_user_id", { length: 36 }), // null for SWAP_IN of a not-yet-registered invitee
  action: text("action").notNull(), // REMOVE, SWAP_OUT, SWAP_IN
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// SMS Logs
export const smsLogs = pgTable("sms_logs", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }), // Can be null for pre-registration verification
  type: text("type").notNull(), // VERIFY, INVITE, REMINDER, RED_ALERT, CONNECTION_REQUEST, CONNECTION_ACCEPTED, CARE, TEMP_PASSWORD
  toNumber: text("to_number").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull().default("PENDING"), // PENDING, SENT, FAILED
  messageId: text("message_id"), // SMS Works message ID for tracking
  errorMessage: text("error_message"), // Error details if failed
  sentAt: timestamp("sent_at").defaultNow().notNull(),
}, (table) => [
  index("sms_logs_user_id_idx").on(table.userId),
  index("sms_logs_sent_at_idx").on(table.sentAt),
]);

// SMS Usage tracking for monthly allowances
export const smsUsage = pgTable("sms_usage", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(),
  monthKey: text("month_key").notNull(), // Format: YYYY-MM
  countSent: integer("count_sent").notNull().default(0),
  monthlyLimit: integer("monthly_limit").notNull().default(40),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// User reminder preferences
export const reminderPreferences = pgTable("reminder_preferences", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull().unique(),
  enabled: boolean("enabled").notNull().default(true),
  time: text("time").notNull().default("09:00"), // HH:mm format
  channel: text("channel").notNull().default("PUSH"), // PUSH, SMS
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Activity events (for feed notifications like connection accepted)
export const activityEvents = pgTable("activity_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  type: text("type").notNull(), // CONNECTION_ACCEPTED, CONNECTION_JOINED
  actorUserId: varchar("actor_user_id", { length: 36 }).notNull(), // The person who triggered the event
  targetUserId: varchar("target_user_id", { length: 36 }).notNull(), // The person who should see the event
  relatedUserId: varchar("related_user_id", { length: 36 }), // Optional related user
  message: text("message"),
  seen: boolean("seen").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("activity_events_target_user_id_idx").on(table.targetUserId),
  index("activity_events_actor_user_id_idx").on(table.actorUserId),
]);

// Pending invites (for users not yet registered)
// V1: 14-day expiry, supports family plan invites
export const pendingInvites = pgTable("pending_invites", {
  id: varchar("id", { length: 36 }).primaryKey(),
  inviterUserId: varchar("inviter_user_id", { length: 36 }).notNull(),
  inviteeName: text("invitee_name").notNull(),
  inviteeMobile: text("invitee_mobile").notNull(),
  targetMobileE164: text("target_mobile_e164").notNull(), // The specific phone number this invite is for
  willPayForInvitee: boolean("will_pay_for_invitee").notNull().default(false),
  isFamilyInvite: boolean("is_family_invite").notNull().default(false), // V1: true for family plan invites
  expiresAt: timestamp("expires_at"), // V1: 14 days for family invites
  usedAt: timestamp("used_at"), // When the invite was redeemed
  joinedUserId: varchar("joined_user_id", { length: 36 }), // V1: User ID who joined via this invite
  status: text("status").notNull().default("PENDING"), // PENDING, JOINED, EXPIRED
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("pending_invites_inviter_user_id_idx").on(table.inviterUserId),
  index("pending_invites_target_mobile_e164_idx").on(table.targetMobileE164),
  index("pending_invites_joined_user_id_idx").on(table.joinedUserId),
]);

// Insert schemas
export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  avatarUrl: true,
  createdAt: true,
  updatedAt: true,
});

export const insertCheckInSchema = createInsertSchema(checkIns).omit({
  id: true,
  createdAt: true,
});

export const insertCareSchema = createInsertSchema(cares).omit({
  id: true,
  createdAt: true,
});

export const insertCommunitySchema = createInsertSchema(communities).omit({
  id: true,
  createdAt: true,
});

export const insertConnectionSchema = createInsertSchema(personalConnections).omit({
  id: true,
  createdAt: true,
});

export const insertAlertSubscriptionSchema = createInsertSchema(alertSubscriptions).omit({
  id: true,
  createdAt: true,
});

export const insertOrganisationSchema = createInsertSchema(organisations).omit({
  id: true,
  createdAt: true,
});

export const insertSmsLogSchema = createInsertSchema(smsLogs).omit({
  id: true,
  sentAt: true,
  messageId: true,
  errorMessage: true,
});

export const insertReminderPreferenceSchema = createInsertSchema(reminderPreferences).omit({
  id: true,
  createdAt: true,
});

export const insertPendingInviteSchema = createInsertSchema(pendingInvites).omit({
  id: true,
  createdAt: true,
});

export const insertPrivacySettingsSchema = createInsertSchema(privacySettings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPendingRegistrationSchema = createInsertSchema(pendingRegistrations).omit({
  id: true,
  createdAt: true,
  attempts: true,
});

export const insertSubscriptionSchema = createInsertSchema(subscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertSponsorshipCommitmentSchema = createInsertSchema(sponsorshipCommitments).omit({
  id: true,
  createdAt: true,
});

export const insertSponsorshipSchema = createInsertSchema(sponsorships).omit({
  id: true,
  createdAt: true,
});

export const insertBillingEventSchema = createInsertSchema(billingEvents).omit({
  id: true,
  processedAt: true,
});

export const insertRevenuecatEventSchema = createInsertSchema(revenuecatEvents).omit({
  id: true,
  processedAt: true,
});

export const insertFamilyMemberActionSchema = createInsertSchema(familyMemberActions).omit({
  id: true,
  createdAt: true,
});

// Types
export type Organisation = typeof organisations.$inferSelect;
export type InsertOrganisation = z.infer<typeof insertOrganisationSchema>;

export type SMSLog = typeof smsLogs.$inferSelect;
export type InsertSMSLog = z.infer<typeof insertSmsLogSchema>;

export type ReminderPreference = typeof reminderPreferences.$inferSelect;
export type InsertReminderPreference = z.infer<typeof insertReminderPreferenceSchema>;

export type PendingInvite = typeof pendingInvites.$inferSelect;
export type InsertPendingInvite = z.infer<typeof insertPendingInviteSchema>;
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;

export type CheckIn = typeof checkIns.$inferSelect;
export type InsertCheckIn = z.infer<typeof insertCheckInSchema>;

export type Care = typeof cares.$inferSelect;
export type InsertCare = z.infer<typeof insertCareSchema>;

export type Community = typeof communities.$inferSelect;
export type InsertCommunity = z.infer<typeof insertCommunitySchema>;

export type CommunityMembership = typeof communityMemberships.$inferSelect;

export type ManagerInvite = typeof managerInvites.$inferSelect;

export type PersonalConnection = typeof personalConnections.$inferSelect;
export type InsertConnection = z.infer<typeof insertConnectionSchema>;

export type AlertSubscription = typeof alertSubscriptions.$inferSelect;
export type InsertAlertSubscription = z.infer<typeof insertAlertSubscriptionSchema>;

export type Subscription = typeof subscriptions.$inferSelect;
export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;

export type SponsorshipCommitment = typeof sponsorshipCommitments.$inferSelect;
export type InsertSponsorshipCommitment = z.infer<typeof insertSponsorshipCommitmentSchema>;

export type Sponsorship = typeof sponsorships.$inferSelect;
export type InsertSponsorship = z.infer<typeof insertSponsorshipSchema>;

export type BillingEvent = typeof billingEvents.$inferSelect;
export type InsertBillingEvent = z.infer<typeof insertBillingEventSchema>;

export type RevenuecatEvent = typeof revenuecatEvents.$inferSelect;
export type InsertRevenuecatEvent = z.infer<typeof insertRevenuecatEventSchema>;

export type FamilyMemberAction = typeof familyMemberActions.$inferSelect;
export type InsertFamilyMemberAction = z.infer<typeof insertFamilyMemberActionSchema>;

// V1 Plan and subscription status types
export type V1Plan = "INDIVIDUAL" | "FAMILY";
export type LegacyPlan = "MONTHLY_2" | "ANNUAL_20";
export type BillingPlan = V1Plan | LegacyPlan;

// V1 Account States (spec section 3.3)
export type AccountState = "LIMITED" | "TRIALING" | "ACTIVE" | "INACTIVE";
export type SubscriptionStatus = "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELLED" | "EXPIRED";
export type PayerType = "SELF" | "SPONSOR" | "LINKED"; // LINKED = family member on payer's plan
export type CommitmentStatus = "ACTIVE" | "REVOKED" | "CONSUMED";

// V1 Invite status for family plans
export type InviteStatus = "PENDING" | "EXPIRED" | "JOINED";

export type PrivacySettings = typeof privacySettings.$inferSelect;
export type InsertPrivacySettings = z.infer<typeof insertPrivacySettingsSchema>;

export type VerificationCode = typeof verificationCodes.$inferSelect;

export type PendingRegistration = typeof pendingRegistrations.$inferSelect;
export type InsertPendingRegistration = z.infer<typeof insertPendingRegistrationSchema>;

// Status types for check-in
export type CheckInStatus = "GREEN" | "AMBER" | "RED";
export type ConnectionStatus = "PENDING" | "ACCEPTED" | "REMOVED";

// Registration schema with validation
export const registrationSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters").max(30, "Username must be at most 30 characters").regex(/^[a-z0-9_]+$/, "Username can only contain lowercase letters, numbers, and underscores"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  mobile: z.string()
    .regex(/^(?:07\d{9}|447\d{9}|\+447\d{9})$/, "Please enter a valid UK mobile number (e.g. 07123456789)"),
  email: z.string().email().optional().or(z.literal("")),
  isAdultConfirmed: z.boolean().refine(val => val === true, "You must confirm you are 18 or older"),
  country: z.string().min(1, "Country is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  inviteCode: z.string().optional(),
  connectWithInviter: z.boolean().optional(),
});

export type RegistrationData = z.infer<typeof registrationSchema>;

// Login schema (allows "admin" as username or mobile number)
export const loginSchema = z.object({
  mobile: z.string().min(1, "Username or mobile number required"),
  password: z.string().min(1, "Password is required"),
});

export type LoginData = z.infer<typeof loginSchema>;

// Check-in form schema
export const checkInFormSchema = z.object({
  status: z.enum(["GREEN", "AMBER", "RED"]),
  note: z.string().optional(),
  imageUrl: z.string().optional(),
});

// Privacy settings update schema
export const privacySettingsUpdateSchema = z.object({
  shareStatusWithConnections: z.boolean().optional(),
  shareNoteWithConnections: z.boolean().optional(),
  allowAlertSubscriptions: z.boolean().optional(),
  showInCommunityFeed: z.boolean().optional(),
});

// Reminder preference update schema - only hourly times allowed (HH:00)
export const reminderUpdateSchema = z.object({
  enabled: z.boolean(),
  time: z.string().regex(/^\d{2}:00$/, "Time must be on the hour (e.g., 09:00, 12:00)"),
});

// Alert subscription create schema
export const alertSubscriptionCreateSchema = z.object({
  targetUserId: z.string().min(1, "Target user ID required"),
  note: z.string().optional(),
});

export type CheckInFormData = z.infer<typeof checkInFormSchema>;

// Activity event type
export type ActivityEvent = typeof activityEvents.$inferSelect;
export type InsertActivityEvent = typeof activityEvents.$inferInsert;

// Feed item type (combines user and check-in data)
export interface FeedItem {
  user: User;
  checkIn: CheckIn | null;
  connection: PersonalConnection | null;
  isOwnCheckIn?: boolean;
  missedCheckIn?: boolean; // True if user hasn't checked in for 48+ hours
  hoursSinceLastCheckIn?: number; // Hours since last check-in
  careCount?: number; // Number of people who cared about this check-in
  activityEvent?: ActivityEvent; // For connection accepted notifications
  lapseTimestamp?: Date; // When the 48-hour lapse occurred (for sorting missed check-in entries)
}

// SMS Usage type
export type SmsUsage = typeof smsUsage.$inferSelect;

// Community visibility mode type
export type CommunityVisibilityMode = "ALL_SEE_ALL" | "ADMIN_ONLY";

// ==================== NOTIFICATION SYSTEM ====================

// Alert types for the notification system
export const alertTypeEnum = pgEnum("alert_type", ["DAILY_REMINDER", "MISSED_CHECKIN", "RED_ALERT"]);
export const deliveryChannelEnum = pgEnum("delivery_channel", ["IN_APP", "EMAIL", "SMS"]);
export const recipientGroupEnum = pgEnum("recipient_group", ["SUBJECT_USER", "PERSONAL_CONNECTIONS", "COMMUNITY_ADMINS", "COMMUNITY_MEMBERS", "SPONSOR"]);
export const notificationStatusEnum = pgEnum("notification_status", ["PENDING", "SCHEDULED", "SENT", "FAILED", "CANCELLED"]);
export const scheduledJobStatusEnum = pgEnum("scheduled_job_status", ["PENDING", "RUNNING", "COMPLETED", "CANCELLED", "FAILED"]);

// Notification Rules - Admin configurable rules for each alert type
export const notificationRules = pgTable("notification_rules", {
  id: varchar("id", { length: 36 }).primaryKey(),
  alertType: text("alert_type").notNull(), // DAILY_REMINDER, MISSED_CHECKIN, RED_ALERT
  enabled: boolean("enabled").notNull().default(true),
  channels: text("channels").notNull().default("IN_APP"), // Comma-separated: IN_APP,EMAIL,SMS
  dailyTimeGmt: text("daily_time_gmt").default("12:00"), // HH:MM for daily reminders
  thresholdHours: integer("threshold_hours").default(48), // For missed check-in
  recipientGroups: text("recipient_groups").notNull().default("SUBJECT_USER"), // Comma-separated
  fallbackChannels: text("fallback_channels"), // Comma-separated fallback channels
  rateLimitPerDay: integer("rate_limit_per_day").default(1),
  templateSms: text("template_sms"),
  templateEmailSubject: text("template_email_subject"),
  templateEmailBody: text("template_email_body"),
  templateInappTitle: text("template_inapp_title"),
  templateInappBody: text("template_inapp_body"),
  updatedByAdminId: varchar("updated_by_admin_id", { length: 36 }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Notification Events - Instances of notifications to be delivered
export const notificationEvents = pgTable("notification_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  alertType: text("alert_type").notNull(),
  subjectUserId: varchar("subject_user_id", { length: 36 }).notNull(), // The person the alert is about
  contextType: text("context_type").notNull().default("PERSONAL"), // PERSONAL or COMMUNITY
  contextId: varchar("context_id", { length: 36 }), // Community ID if context is COMMUNITY
  checkInId: varchar("check_in_id", { length: 36 }), // For RED_ALERT events
  triggeredAt: timestamp("triggered_at").notNull(),
  scheduledFor: timestamp("scheduled_for"), // When to deliver (null = immediate)
  dedupeKey: text("dedupe_key").notNull(), // For preventing duplicates
  status: text("status").notNull().default("PENDING"),
  processedAt: timestamp("processed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("notification_events_subject_user_id_idx").on(table.subjectUserId),
  index("notification_events_status_idx").on(table.status),
  index("notification_events_scheduled_for_idx").on(table.scheduledFor),
]);

// Notification Deliveries - Individual delivery attempts per recipient per channel
export const notificationDeliveries = pgTable("notification_deliveries", {
  id: varchar("id", { length: 36 }).primaryKey(),
  eventId: varchar("event_id", { length: 36 }).notNull(),
  recipientUserId: varchar("recipient_user_id", { length: 36 }).notNull(),
  channel: text("channel").notNull(), // IN_APP, EMAIL, SMS
  status: text("status").notNull().default("PENDING"),
  sentAt: timestamp("sent_at"),
  deliveredAt: timestamp("delivered_at"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("notification_deliveries_event_id_idx").on(table.eventId),
  index("notification_deliveries_recipient_user_id_idx").on(table.recipientUserId),
]);

// Scheduled Jobs - For tracking delayed notifications (48h alerts, daily reminders)
export const scheduledJobs = pgTable("scheduled_jobs", {
  id: varchar("id", { length: 36 }).primaryKey(),
  jobType: text("job_type").notNull(), // DAILY_REMINDER, MISSED_CHECKIN_CHECK, RED_ALERT
  targetUserId: varchar("target_user_id", { length: 36 }), // User the job is for
  contextId: varchar("context_id", { length: 36 }), // Optional context (community, etc.)
  scheduledFor: timestamp("scheduled_for").notNull(),
  status: text("status").notNull().default("PENDING"),
  lastCheckInId: varchar("last_check_in_id", { length: 36 }), // For missed check-in validation
  metadata: text("metadata"), // JSON string for additional data
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  processedAt: timestamp("processed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("scheduled_jobs_target_user_id_idx").on(table.targetUserId),
  index("scheduled_jobs_status_idx").on(table.status),
  index("scheduled_jobs_scheduled_for_idx").on(table.scheduledFor),
]);

// In-App Notifications - User's notification inbox
export const inAppNotifications = pgTable("in_app_notifications", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull(), // Recipient user
  alertType: text("alert_type").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  relatedUserId: varchar("related_user_id", { length: 36 }), // Subject user (who the alert is about)
  relatedCheckInId: varchar("related_check_in_id", { length: 36 }),
  actionUrl: text("action_url"), // Deep link to relevant page
  read: boolean("read").notNull().default(false),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("in_app_notifications_user_id_idx").on(table.userId),
]);

// Insert schemas for notification system
export const insertNotificationRuleSchema = createInsertSchema(notificationRules).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertNotificationEventSchema = createInsertSchema(notificationEvents).omit({
  id: true,
  createdAt: true,
});

export const insertNotificationDeliverySchema = createInsertSchema(notificationDeliveries).omit({
  id: true,
  createdAt: true,
});

export const insertScheduledJobSchema = createInsertSchema(scheduledJobs).omit({
  id: true,
  createdAt: true,
});

export const insertInAppNotificationSchema = createInsertSchema(inAppNotifications).omit({
  id: true,
  createdAt: true,
});

// Types for notification system
export type NotificationRule = typeof notificationRules.$inferSelect;
export type InsertNotificationRule = z.infer<typeof insertNotificationRuleSchema>;

export type NotificationEvent = typeof notificationEvents.$inferSelect;
export type InsertNotificationEvent = z.infer<typeof insertNotificationEventSchema>;

export type NotificationDelivery = typeof notificationDeliveries.$inferSelect;
export type InsertNotificationDelivery = z.infer<typeof insertNotificationDeliverySchema>;

export type ScheduledJob = typeof scheduledJobs.$inferSelect;
export type InsertScheduledJob = z.infer<typeof insertScheduledJobSchema>;

export type InAppNotification = typeof inAppNotifications.$inferSelect;
export type InsertInAppNotification = z.infer<typeof insertInAppNotificationSchema>;

// Alert type constants
export type AlertType = "DAILY_REMINDER" | "MISSED_CHECKIN" | "RED_ALERT";
export type DeliveryChannel = "IN_APP" | "EMAIL" | "SMS";
export type RecipientGroup = "SUBJECT_USER" | "PERSONAL_CONNECTIONS" | "COMMUNITY_ADMINS" | "COMMUNITY_MEMBERS" | "SPONSOR";

// Notification rule update schema for admin - dailyTimeGmt must be hourly (HH:00)
export const notificationRuleUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  channels: z.string().optional(),
  dailyTimeGmt: z.string().regex(/^\d{2}:00$/, "Time must be on the hour (e.g., 09:00, 12:00)").optional(),
  thresholdHours: z.number().min(1).max(168).optional(), // 1 hour to 1 week
  recipientGroups: z.string().optional(),
  fallbackChannels: z.string().optional(),
  rateLimitPerDay: z.number().min(1).max(10).optional(),
  templateSms: z.string().max(320).optional(),
  templateEmailSubject: z.string().max(200).optional(),
  templateEmailBody: z.string().max(5000).optional(),
  templateInappTitle: z.string().max(100).optional(),
  templateInappBody: z.string().max(500).optional(),
});

// ==================== V1 ADDITIONS ====================

// Helplines table - data-driven helplines list (spec section 7)
export const helplines = pgTable("helplines", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  phone: text("phone").notNull(),
  url: text("url"),
  region: text("region").notNull().default("UK"), // For future regional support
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// User notification preferences (spec section 8)
export const userNotificationPreferences = pgTable("user_notification_preferences", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 }).notNull().unique(),
  redSmsEnabled: boolean("red_sms_enabled").notNull().default(false), // V1: OFF by default
  dailyReminderEnabled: boolean("daily_reminder_enabled").notNull().default(true),
  dailyReminderTime: text("daily_reminder_time").default("09:00"), // HH:MM format
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Family subscription links - tracks linked users on a family plan (spec section 5)
export const familyLinks = pgTable("family_links", {
  id: varchar("id", { length: 36 }).primaryKey(),
  payerUserId: varchar("payer_user_id", { length: 36 }).notNull(), // The family plan payer
  linkedUserId: varchar("linked_user_id", { length: 36 }).notNull(), // The linked user
  inviteId: varchar("invite_id", { length: 36 }), // Reference to the invite that created this link
  status: text("status").notNull().default("ACTIVE"), // ACTIVE, REMOVED
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Discount codes for subscriptions
export const discountCodes = pgTable("discount_codes", {
  id: varchar("id", { length: 36 }).primaryKey(),
  code: varchar("code", { length: 50 }).notNull().unique(), // The discount code (e.g., "SAVE20")
  percentOff: integer("percent_off").notNull(), // Percentage discount (1-100)
  description: text("description"), // Optional description for admin reference
  maxUses: integer("max_uses"), // Maximum number of times code can be used (null = unlimited)
  usedCount: integer("used_count").notNull().default(0), // How many times code has been used
  validFrom: timestamp("valid_from"), // When code becomes valid (null = immediately)
  validUntil: timestamp("valid_until"), // When code expires (null = never)
  isActive: boolean("is_active").notNull().default(true), // Whether code is currently active
  stripePromotionCodeId: varchar("stripe_promotion_code_id", { length: 100 }), // Stripe promotion code ID
  stripeCouponId: varchar("stripe_coupon_id", { length: 100 }), // Stripe coupon ID
  createdBy: varchar("created_by", { length: 36 }).notNull(), // Admin who created the code
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Message templates for SMS and email notifications
export const messageTemplates = pgTable("message_templates", {
  id: varchar("id", { length: 36 }).primaryKey(),
  type: varchar("type", { length: 50 }).notNull().unique(), // SMS type: VERIFY, INVITE, REMINDER, RED_ALERT, etc.
  channel: varchar("channel", { length: 20 }).notNull().default("SMS"), // SMS or EMAIL
  name: varchar("name", { length: 100 }).notNull(), // Human-readable name
  description: text("description"), // Description of when this template is used
  template: text("template").notNull(), // The message template with {{placeholders}}
  defaultTemplate: text("default_template").notNull(), // The original default template
  placeholders: text("placeholders"), // JSON array of available placeholders
  isActive: boolean("is_active").notNull().default(true),
  updatedBy: varchar("updated_by", { length: 36 }), // Admin who last updated
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Insert schemas for V1 tables
export const insertHelplineSchema = createInsertSchema(helplines).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertUserNotificationPreferencesSchema = createInsertSchema(userNotificationPreferences).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertFamilyLinkSchema = createInsertSchema(familyLinks).omit({
  id: true,
  createdAt: true,
});

export const insertDiscountCodeSchema = createInsertSchema(discountCodes).omit({
  id: true,
  usedCount: true,
  createdAt: true,
  updatedAt: true,
});

export const insertMessageTemplateSchema = createInsertSchema(messageTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// Types for V1 tables
export type Helpline = typeof helplines.$inferSelect;
export type InsertHelpline = z.infer<typeof insertHelplineSchema>;

export type UserNotificationPreferences = typeof userNotificationPreferences.$inferSelect;
export type InsertUserNotificationPreferences = z.infer<typeof insertUserNotificationPreferencesSchema>;

export type FamilyLink = typeof familyLinks.$inferSelect;
export type InsertFamilyLink = z.infer<typeof insertFamilyLinkSchema>;

export type DiscountCode = typeof discountCodes.$inferSelect;
export type InsertDiscountCode = z.infer<typeof insertDiscountCodeSchema>;

export type MessageTemplate = typeof messageTemplates.$inferSelect;
export type InsertMessageTemplate = z.infer<typeof insertMessageTemplateSchema>;

// V1 Check-in status labels (spec section 6.4)
export const V1_STATUS_LABELS = {
  GREEN: "Great",
  AMBER: "I'm OK",
  RED: "Need support",
} as const;

// V1 Status icons (spec section 6.5)
export const V1_STATUS_ICONS = {
  GREEN: "check", // ✓
  AMBER: "minus", // –
  RED: "alert-triangle", // !
} as const;

// System Settings - app-wide configuration managed by admin
export const systemSettings = pgTable("system_settings", {
  key: varchar("key", { length: 100 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type SystemSetting = typeof systemSettings.$inferSelect;

// System setting keys
export const SYSTEM_SETTING_KEYS = {
  DEFAULT_THEME: "default_theme", // system | light | dark
} as const;
