// Data export for the admin console.
//
// Before this, nothing could be got out of the console at all: the activity feed
// was a fixed slice of 100 check-ins, there was no export anywhere, and "Clear
// All User Data" wiped the database with no backup taken first. Every extraction
// — a support question, an access request, a pre-wipe snapshot — needed a
// developer with a database client.
//
// Two shapes are produced here:
//   - CSV per dataset, for reading in a spreadsheet;
//   - a single JSON backup covering everything the wipe deletes, so that button
//     is recoverable rather than final.
//
// These files contain private mental-health data: check-in notes, phone numbers,
// names. They are unencrypted. Treat a downloaded export as the most sensitive
// file on the machine and delete it when you're done.

import { db } from "./db";
import { desc, eq } from "drizzle-orm";
import { toCsv } from "./csv";
export { toCsv } from "./csv";
import {
  users,
  checkIns,
  subscriptions,
  organisations,
  communities,
  communityMemberships,
  personalConnections,
  smsLogs,
  cares,
  privacySettings,
  reminderPreferences,
  alertSubscriptions,
  activityEvents,
  familyLinks,
  sponsorships,
  pendingInvites,
} from "@shared/schema";

// ---------------------------------------------------------------- datasets

export const EXPORTABLE_DATASETS = [
  "users",
  "check-ins",
  "subscriptions",
  "organisations",
  "communities",
  "sms-logs",
  "connections",
] as const;

export type ExportableDataset = (typeof EXPORTABLE_DATASETS)[number];

export function isExportableDataset(value: string): value is ExportableDataset {
  return (EXPORTABLE_DATASETS as readonly string[]).includes(value);
}

/** Builds one dataset as CSV. Passwords are never included. */
export async function buildDatasetCsv(dataset: ExportableDataset): Promise<string> {
  switch (dataset) {
    case "users": {
      const rows = await db
        .select({ user: users, subscription: subscriptions })
        .from(users)
        // Joined on beneficiaryUserId, not the legacy nullable userId — a
        // subscription bought for someone else only records them there.
        .leftJoin(subscriptions, eq(subscriptions.beneficiaryUserId, users.id))
        .orderBy(desc(users.createdAt));

      return toCsv(rows, [
        { header: "id", value: r => r.user.id },
        { header: "username", value: r => r.user.username },
        { header: "first_name", value: r => r.user.firstName },
        { header: "last_name", value: r => r.user.lastName },
        { header: "mobile", value: r => r.user.mobile },
        { header: "email", value: r => r.user.email },
        { header: "country", value: r => r.user.country },
        { header: "role", value: r => r.user.role },
        { header: "mobile_verified", value: r => r.user.mobileVerified },
        { header: "organisation_id", value: r => r.user.organisationId },
        { header: "subscription_status", value: r => r.subscription?.status },
        { header: "subscription_plan", value: r => r.subscription?.plan },
        { header: "trial_end_at", value: r => r.subscription?.trialEndAt },
        { header: "current_period_end_at", value: r => r.subscription?.currentPeriodEndAt },
        { header: "created_at", value: r => r.user.createdAt },
      ]);
    }

    case "check-ins": {
      const rows = await db
        .select({ checkIn: checkIns, user: users })
        .from(checkIns)
        .leftJoin(users, eq(checkIns.userId, users.id))
        .orderBy(desc(checkIns.createdAt));

      return toCsv(rows, [
        { header: "id", value: r => r.checkIn.id },
        { header: "created_at", value: r => r.checkIn.createdAt },
        { header: "user_id", value: r => r.checkIn.userId },
        {
          header: "user_name",
          value: r => (r.user ? `${r.user.firstName} ${r.user.lastName}` : "Unknown"),
        },
        { header: "user_mobile", value: r => r.user?.mobile },
        { header: "status", value: r => r.checkIn.status },
        { header: "note", value: r => r.checkIn.note },
        { header: "is_anonymous", value: r => r.checkIn.isAnonymous },
        { header: "community_id", value: r => r.checkIn.communityId },
      ]);
    }

    case "subscriptions": {
      const rows = await db
        .select({ subscription: subscriptions, user: users })
        .from(subscriptions)
        .leftJoin(users, eq(subscriptions.beneficiaryUserId, users.id))
        .orderBy(desc(subscriptions.createdAt));

      return toCsv(rows, [
        { header: "id", value: r => r.subscription.id },
        { header: "beneficiary_user_id", value: r => r.subscription.beneficiaryUserId },
        {
          header: "beneficiary_name",
          value: r => (r.user ? `${r.user.firstName} ${r.user.lastName}` : ""),
        },
        { header: "beneficiary_mobile", value: r => r.user?.mobile },
        { header: "payer_id", value: r => r.subscription.payerId },
        { header: "payer_type", value: r => r.subscription.payerType },
        { header: "status", value: r => r.subscription.status },
        { header: "plan", value: r => r.subscription.plan },
        { header: "store", value: r => r.subscription.store },
        { header: "product_id", value: r => r.subscription.productId },
        { header: "trial_end_at", value: r => r.subscription.trialEndAt },
        { header: "current_period_end_at", value: r => r.subscription.currentPeriodEndAt },
        { header: "created_at", value: r => r.subscription.createdAt },
      ]);
    }

    case "organisations": {
      const rows = await db.select().from(organisations).orderBy(desc(organisations.createdAt));
      return toCsv(rows, [
        { header: "id", value: r => r.id },
        { header: "name", value: r => r.name },
        { header: "type", value: r => r.type },
        { header: "invite_code", value: r => r.inviteCode },
        { header: "created_at", value: r => r.createdAt },
      ]);
    }

    case "communities": {
      const rows = await db
        .select({ community: communities, organisation: organisations })
        .from(communities)
        .leftJoin(organisations, eq(communities.organisationId, organisations.id))
        .orderBy(desc(communities.createdAt));

      return toCsv(rows, [
        { header: "id", value: r => r.community.id },
        { header: "name", value: r => r.community.name },
        { header: "description", value: r => r.community.description },
        { header: "type", value: r => r.community.type },
        { header: "organisation_name", value: r => r.organisation?.name },
        { header: "visibility_mode", value: r => r.community.visibilityMode },
        { header: "invite_code", value: r => r.community.inviteCode },
        { header: "is_active", value: r => r.community.isActive },
        { header: "created_at", value: r => r.community.createdAt },
      ]);
    }

    case "sms-logs": {
      const rows = await db.select().from(smsLogs).orderBy(desc(smsLogs.sentAt)).limit(10000);
      return toCsv(rows, [
        { header: "id", value: r => r.id },
        { header: "sent_at", value: r => r.sentAt },
        { header: "type", value: r => r.type },
        { header: "to_number", value: r => r.toNumber },
        { header: "status", value: r => r.status },
        { header: "message", value: r => r.message },
        { header: "error_message", value: r => r.errorMessage },
        { header: "user_id", value: r => r.userId },
      ]);
    }

    case "connections": {
      const rows = await db
        .select()
        .from(personalConnections)
        .orderBy(desc(personalConnections.createdAt));
      return toCsv(rows, [
        { header: "id", value: r => r.id },
        { header: "user_a_id", value: r => r.userAId },
        { header: "user_b_id", value: r => r.userBId },
        { header: "status", value: r => r.status },
        { header: "created_at", value: r => r.createdAt },
        { header: "accepted_at", value: r => r.acceptedAt },
      ]);
    }
  }
}

// ---------------------------------------------------------------- backup

export interface BackupArchive {
  exportedAt: string;
  format: string;
  counts: Record<string, number>;
  data: Record<string, unknown[]>;
}

/**
 * Everything "Clear All User Data" destroys, in one JSON document.
 *
 * Passwords are stripped: this is a data backup for recovering records and
 * answering questions, not a restore-the-logins image. Users would need to
 * reset their password if this were ever loaded back.
 */
export async function buildBackupArchive(): Promise<BackupArchive> {
  const [
    allUsers,
    allCheckIns,
    allSubscriptions,
    allOrganisations,
    allCommunities,
    allMemberships,
    allConnections,
    allCares,
    allPrivacySettings,
    allReminderPreferences,
    allAlertSubscriptions,
    allActivityEvents,
    allFamilyLinks,
    allSponsorships,
    allPendingInvites,
    allSmsLogs,
  ] = await Promise.all([
    db.select().from(users),
    db.select().from(checkIns),
    db.select().from(subscriptions),
    db.select().from(organisations),
    db.select().from(communities),
    db.select().from(communityMemberships),
    db.select().from(personalConnections),
    db.select().from(cares),
    db.select().from(privacySettings),
    db.select().from(reminderPreferences),
    db.select().from(alertSubscriptions),
    db.select().from(activityEvents),
    db.select().from(familyLinks),
    db.select().from(sponsorships),
    db.select().from(pendingInvites),
    db.select().from(smsLogs),
  ]);

  const safeUsers = allUsers.map(({ password, ...rest }) => rest);

  const data: Record<string, unknown[]> = {
    users: safeUsers,
    checkIns: allCheckIns,
    subscriptions: allSubscriptions,
    organisations: allOrganisations,
    communities: allCommunities,
    communityMemberships: allMemberships,
    personalConnections: allConnections,
    cares: allCares,
    privacySettings: allPrivacySettings,
    reminderPreferences: allReminderPreferences,
    alertSubscriptions: allAlertSubscriptions,
    activityEvents: allActivityEvents,
    familyLinks: allFamilyLinks,
    sponsorships: allSponsorships,
    pendingInvites: allPendingInvites,
    smsLogs: allSmsLogs,
  };

  const counts: Record<string, number> = {};
  for (const [key, rows] of Object.entries(data)) {
    counts[key] = rows.length;
  }

  return {
    exportedAt: new Date().toISOString(),
    format: "check-in-app-backup-v1",
    counts,
    data,
  };
}

/** Filename-safe UTC stamp, e.g. 2026-08-20T14-32-05Z. */
export function exportTimestamp(at: Date = new Date()): string {
  return at.toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
}
