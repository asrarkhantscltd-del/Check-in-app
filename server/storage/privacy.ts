import { type PrivacySettings, type InsertPrivacySettings, privacySettings } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

// Moved out of DatabaseStorage in storage.ts, unchanged logic.
export const privacyStore = {
  async getPrivacySettings(userId: string): Promise<PrivacySettings | undefined> {
    const [settings] = await db.select().from(privacySettings)
      .where(eq(privacySettings.userId, userId));
    return settings || undefined;
  },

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
  },
};
