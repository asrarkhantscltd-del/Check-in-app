import { systemSettings } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";

export const systemSettingsStore = {
  async getSystemSetting(key: string): Promise<string | null> {
    const [setting] = await db.select().from(systemSettings).where(eq(systemSettings.key, key));
    return setting?.value || null;
  },

  async setSystemSetting(key: string, value: string): Promise<void> {
    await db.insert(systemSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value, updatedAt: new Date() }
      });
  },

  async getAllSystemSettings(): Promise<{ key: string; value: string }[]> {
    const settings = await db.select().from(systemSettings);
    return settings.map(s => ({ key: s.key, value: s.value }));
  },
};
