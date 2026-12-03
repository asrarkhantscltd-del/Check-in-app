import { type DiscountCode, type InsertDiscountCode, discountCodes } from "@shared/schema";
import { db } from "../db";
import { eq, desc, sql } from "drizzle-orm";
import { randomUUID } from "crypto";

export const discountCodesStore = {
  async createDiscountCode(code: InsertDiscountCode): Promise<DiscountCode> {
    const id = randomUUID();
    const now = new Date();
    const [created] = await db.insert(discountCodes).values({
      id,
      ...code,
      code: code.code.toUpperCase(), // Normalize code to uppercase
      createdAt: now,
      updatedAt: now,
    }).returning();
    return created;
  },

  async getDiscountCodeByCode(code: string): Promise<DiscountCode | undefined> {
    const [result] = await db.select().from(discountCodes)
      .where(eq(discountCodes.code, code.toUpperCase()));
    return result || undefined;
  },

  async getDiscountCodeById(id: string): Promise<DiscountCode | undefined> {
    const [result] = await db.select().from(discountCodes)
      .where(eq(discountCodes.id, id));
    return result || undefined;
  },

  async getAllDiscountCodes(): Promise<DiscountCode[]> {
    return db.select().from(discountCodes).orderBy(desc(discountCodes.createdAt));
  },

  async updateDiscountCode(id: string, updates: Partial<DiscountCode>): Promise<DiscountCode | undefined> {
    const [updated] = await db.update(discountCodes)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(discountCodes.id, id))
      .returning();
    return updated || undefined;
  },

  async incrementDiscountCodeUsage(id: string): Promise<void> {
    await db.update(discountCodes)
      .set({
        usedCount: sql`${discountCodes.usedCount} + 1`,
        updatedAt: new Date()
      })
      .where(eq(discountCodes.id, id));
  },

  async deleteDiscountCode(id: string): Promise<void> {
    await db.delete(discountCodes).where(eq(discountCodes.id, id));
  },
};
