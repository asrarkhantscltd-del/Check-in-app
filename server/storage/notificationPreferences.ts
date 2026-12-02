import { userNotificationPreferences } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

// Moved out of DatabaseStorage in storage.ts, unchanged logic.
// V1: User notification preferences (red SMS toggle — default OFF).
export const notificationPreferencesStore = {
  async getUserNotificationPreferences(userId: string): Promise<{ redSmsEnabled: boolean } | undefined> {
    const [pref] = await db.select().from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, userId));
    if (pref) {
      return { redSmsEnabled: pref.redSmsEnabled };
    }
    return undefined;
  },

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
  },
};
