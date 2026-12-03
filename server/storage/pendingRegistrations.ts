import { type PendingRegistration, type InsertPendingRegistration, pendingRegistrations } from "@shared/schema";
import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { normalizeMobile } from "../lib/phone";

export const pendingRegistrationsStore = {
  async createPendingRegistration(data: InsertPendingRegistration): Promise<PendingRegistration> {
    const id = randomUUID();
    const normalizedMobile = normalizeMobile(data.mobile);

    // Delete any existing pending registration for this mobile
    await db.delete(pendingRegistrations).where(eq(pendingRegistrations.mobile, normalizedMobile));

    const [reg] = await db.insert(pendingRegistrations).values({
      id,
      ...data,
      mobile: normalizedMobile,
    }).returning();
    return reg;
  },

  async getPendingRegistration(id: string): Promise<PendingRegistration | undefined> {
    const [reg] = await db.select().from(pendingRegistrations)
      .where(eq(pendingRegistrations.id, id));
    return reg || undefined;
  },

  async getPendingRegistrationByMobile(mobile: string): Promise<PendingRegistration | undefined> {
    const normalized = normalizeMobile(mobile);
    const [reg] = await db.select().from(pendingRegistrations)
      .where(eq(pendingRegistrations.mobile, normalized));
    return reg || undefined;
  },

  async deletePendingRegistration(id: string): Promise<void> {
    await db.delete(pendingRegistrations).where(eq(pendingRegistrations.id, id));
  },

  async incrementPendingRegistrationAttempts(id: string): Promise<PendingRegistration | undefined> {
    const [updated] = await db.update(pendingRegistrations)
      .set({ attempts: sql`${pendingRegistrations.attempts} + 1` })
      .where(eq(pendingRegistrations.id, id))
      .returning();
    return updated || undefined;
  },

  async updatePendingRegistrationCode(id: string, code: string, expiresAt: Date): Promise<PendingRegistration | undefined> {
    const [updated] = await db.update(pendingRegistrations)
      .set({
        verificationCode: code,
        codeExpiresAt: expiresAt,
        attempts: 0
      })
      .where(eq(pendingRegistrations.id, id))
      .returning();
    return updated || undefined;
  },

  async updatePendingRegistration(id: string, updates: Partial<PendingRegistration>): Promise<PendingRegistration | undefined> {
    const [updated] = await db.update(pendingRegistrations)
      .set(updates)
      .where(eq(pendingRegistrations.id, id))
      .returning();
    return updated || undefined;
  },
};
