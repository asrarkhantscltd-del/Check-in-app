import { type SMSLog, smsLogs } from "@shared/schema";
import { db } from "../db";
import { eq, desc } from "drizzle-orm";
import { randomUUID } from "crypto";

export const smsLoggingStore = {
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
  },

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
  },

  async getSmsLogs(limit: number = 100): Promise<SMSLog[]> {
    return db.select().from(smsLogs)
      .orderBy(desc(smsLogs.sentAt))
      .limit(limit);
  },
};
