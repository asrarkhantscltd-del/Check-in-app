import { type Organisation, type User, type CheckIn, organisations, users, checkIns } from "@shared/schema";
import { db } from "../db";
import { eq, desc, inArray } from "drizzle-orm";
import { randomUUID } from "crypto";
import { generateRandomInviteCode } from "../lib/inviteCode";

// Moved out of DatabaseStorage in storage.ts, unchanged logic. Kept as object-literal
// method shorthand so `this` resolves to the full composed `storage` singleton —
// getOrganisationCheckIns/getOrganisationStats call this.getOrganisationMembers.
export const organisationsStore = {
  async getOrganisation(id: string): Promise<Organisation | undefined> {
    const [org] = await db.select().from(organisations).where(eq(organisations.id, id));
    return org || undefined;
  },

  async getOrganisationByInviteCode(inviteCode: string): Promise<Organisation | undefined> {
    const [org] = await db.select().from(organisations).where(eq(organisations.inviteCode, inviteCode));
    return org || undefined;
  },

  async getAllOrganisations(): Promise<Organisation[]> {
    return db.select().from(organisations).orderBy(desc(organisations.createdAt));
  },

  async createOrganisation(name: string, type: string): Promise<Organisation> {
    const id = randomUUID();
    const inviteCode = generateRandomInviteCode();

    const [org] = await db.insert(organisations).values({
      id,
      name,
      type,
      inviteCode,
    }).returning();

    return org;
  },

  async getOrganisationMembers(organisationId: string): Promise<User[]> {
    return db.select().from(users)
      .where(eq(users.organisationId, organisationId))
      .orderBy(users.firstName, users.lastName);
  },

  async addUserToOrganisation(userId: string, organisationId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ organisationId, role: "ORG_MEMBER", updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  },

  async removeUserFromOrganisation(userId: string): Promise<User | undefined> {
    const [updated] = await db.update(users)
      .set({ organisationId: null, role: "INDIVIDUAL", updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updated || undefined;
  },

  async getOrganisationCheckIns(organisationId: string): Promise<CheckIn[]> {
    const members = await this.getOrganisationMembers(organisationId);
    const memberIds = members.map(m => m.id);

    if (memberIds.length === 0) return [];

    return db.select().from(checkIns)
      .where(inArray(checkIns.userId, memberIds))
      .orderBy(desc(checkIns.createdAt));
  },

  async getOrganisationStats(organisationId: string): Promise<{
    totalMembers: number;
    activeMembers: number;
    checkInBreakdown: { green: number; amber: number; red: number }
  }> {
    const members = await this.getOrganisationMembers(organisationId);
    const memberIds = members.map(m => m.id);

    if (memberIds.length === 0) {
      return { totalMembers: 0, activeMembers: 0, checkInBreakdown: { green: 0, amber: 0, red: 0 } };
    }

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const allCheckIns = await db.select().from(checkIns)
      .where(inArray(checkIns.userId, memberIds));

    const recentCheckIns = allCheckIns.filter(c => new Date(c.createdAt) > sevenDaysAgo);
    const activeMembers = new Set(recentCheckIns.map(c => c.userId)).size;

    const monthlyCheckIns = allCheckIns.filter(c => new Date(c.createdAt) > thirtyDaysAgo);
    const greenCount = monthlyCheckIns.filter(c => c.status === "GREEN").length;
    const amberCount = monthlyCheckIns.filter(c => c.status === "AMBER").length;
    const redCount = monthlyCheckIns.filter(c => c.status === "RED").length;

    return {
      totalMembers: members.length,
      activeMembers,
      checkInBreakdown: { green: greenCount, amber: amberCount, red: redCount }
    };
  },
};
