import { type ScheduledJob, type InsertScheduledJob, scheduledJobs } from "@shared/schema";
import { db } from "../db";
import { eq, and, lt, sql } from "drizzle-orm";
import { randomUUID } from "crypto";

export const scheduledJobsStore = {
  async createScheduledJob(job: InsertScheduledJob): Promise<ScheduledJob> {
    const id = randomUUID();
    const [created] = await db.insert(scheduledJobs).values({
      id,
      ...job,
    }).returning();
    return created;
  },

  async getScheduledJobById(id: string): Promise<ScheduledJob | undefined> {
    const [job] = await db.select().from(scheduledJobs).where(eq(scheduledJobs.id, id));
    return job || undefined;
  },

  async getPendingScheduledJobs(beforeTime: Date): Promise<ScheduledJob[]> {
    return db.select().from(scheduledJobs)
      .where(and(
        eq(scheduledJobs.status, "PENDING"),
        lt(scheduledJobs.scheduledFor, beforeTime)
      ))
      .orderBy(scheduledJobs.scheduledFor);
  },

  async updateScheduledJobStatus(id: string, status: string, lastError?: string): Promise<ScheduledJob | undefined> {
    const updates: Partial<ScheduledJob> = { status };
    if (status === "COMPLETED" || status === "FAILED") {
      updates.processedAt = new Date();
    }
    if (lastError) {
      updates.lastError = lastError;
      updates.attempts = sql`${scheduledJobs.attempts} + 1` as any;
    }

    const [updated] = await db.update(scheduledJobs)
      .set(updates)
      .where(eq(scheduledJobs.id, id))
      .returning();
    return updated || undefined;
  },

  async cancelScheduledJobsForUser(userId: string, jobType: string): Promise<void> {
    await db.update(scheduledJobs)
      .set({ status: "CANCELLED", processedAt: new Date() })
      .where(and(
        eq(scheduledJobs.targetUserId, userId),
        eq(scheduledJobs.jobType, jobType),
        eq(scheduledJobs.status, "PENDING")
      ));
  },

  async getActiveScheduledJobForUser(userId: string, jobType: string): Promise<ScheduledJob | undefined> {
    const [job] = await db.select().from(scheduledJobs)
      .where(and(
        eq(scheduledJobs.targetUserId, userId),
        eq(scheduledJobs.jobType, jobType),
        eq(scheduledJobs.status, "PENDING")
      ));
    return job || undefined;
  },
};
