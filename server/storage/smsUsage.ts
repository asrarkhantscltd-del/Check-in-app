import { type SmsUsage, smsUsage } from "@shared/schema";
import { db } from "../db";
import { eq, and } from "drizzle-orm";
import { randomUUID } from "crypto";

export const smsUsageStore = {
  async getSmsUsage(userId: string, monthKey: string): Promise<SmsUsage | undefined> {
    const [usage] = await db.select().from(smsUsage)
      .where(and(eq(smsUsage.userId, userId), eq(smsUsage.monthKey, monthKey)));
    return usage || undefined;
  },

  async canSendSms(userId: string): Promise<boolean> {
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const usage = await this.getSmsUsage(userId, monthKey);
    if (!usage) {
      return true; // No usage record yet, can send
    }

    return usage.countSent < usage.monthlyLimit;
  },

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
  },
};
