import { type ReminderPreference, reminderPreferences } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

// Moved out of DatabaseStorage in storage.ts, unchanged logic.
export const remindersStore = {
  async getReminderPreference(userId: string): Promise<ReminderPreference | undefined> {
    const [pref] = await db.select().from(reminderPreferences)
      .where(eq(reminderPreferences.userId, userId));
    return pref || undefined;
  },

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
  },
};
