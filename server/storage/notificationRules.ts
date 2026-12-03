import { type NotificationRule, type InsertNotificationRule, notificationRules } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

export const notificationRulesStore = {
  async getNotificationRules(): Promise<NotificationRule[]> {
    return db.select().from(notificationRules).orderBy(notificationRules.alertType);
  },

  async getNotificationRule(alertType: string): Promise<NotificationRule | undefined> {
    const [rule] = await db.select().from(notificationRules)
      .where(eq(notificationRules.alertType, alertType));
    return rule || undefined;
  },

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
  },
};

// Seeds the three built-in alert types on first boot only (no-op once any rule
// exists). Called once from server/storage/bootstrap.ts, not part of IStorage —
// nothing calls `storage.ensureDefaultNotificationRules()`.
export async function ensureDefaultNotificationRules(): Promise<void> {
  const existingRules = await notificationRulesStore.getNotificationRules();

  if (existingRules.length === 0) {
    const appUrl = process.env.APP_URL || "https://app.check-inapp.com";
    // SMS notifications are OFF by default - users/admins can enable later
    await notificationRulesStore.upsertNotificationRule("DAILY_REMINDER", {
      enabled: true,
      channels: "IN_APP",
      dailyTimeGmt: "12:00",
      recipientGroups: "SUBJECT_USER",
      // Bug fix: was linking to /checkin, which doesn't exist — the real route is /check-in.
      templateSms: `Hi {name}, don't forget to check in today on Check-In. How are you doing? ${appUrl}/check-in`,
      templateInappTitle: "Daily Reminder",
      templateInappBody: "Don't forget to check in today. How are you doing?",
    });

    await notificationRulesStore.upsertNotificationRule("MISSED_CHECKIN", {
      enabled: true,
      channels: "IN_APP",
      thresholdHours: 48,
      recipientGroups: "PERSONAL_CONNECTIONS",
      templateSms: "{name} hasn't checked in for 48 hours. You may want to reach out to them.",
      templateInappTitle: "Missed Check-In Alert",
      templateInappBody: "{name} hasn't checked in for {hours} hours. Consider reaching out to them.",
    });

    await notificationRulesStore.upsertNotificationRule("RED_ALERT", {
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
