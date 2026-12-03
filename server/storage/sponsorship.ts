import {
  type SponsorshipCommitment,
  type InsertSponsorshipCommitment,
  type Sponsorship,
  type InsertSponsorship,
  sponsorshipCommitments,
  sponsorships,
} from "@shared/schema";
import { db } from "../db";
import { eq, and } from "drizzle-orm";
import { randomUUID } from "crypto";

export const sponsorshipStore = {
  // Billing: Sponsorship Commitments
  async createSponsorshipCommitment(commitment: InsertSponsorshipCommitment): Promise<SponsorshipCommitment> {
    const id = randomUUID();
    const [created] = await db.insert(sponsorshipCommitments).values({
      id,
      ...commitment,
      createdAt: new Date(),
    }).returning();
    return created;
  },

  async getSponsorshipCommitmentByInvite(inviteId: string): Promise<SponsorshipCommitment | undefined> {
    const [commitment] = await db.select().from(sponsorshipCommitments)
      .where(and(
        eq(sponsorshipCommitments.inviteId, inviteId),
        eq(sponsorshipCommitments.status, "ACTIVE")
      ));
    return commitment || undefined;
  },

  async getSponsorshipCommitmentsBySponsor(sponsorUserId: string): Promise<SponsorshipCommitment[]> {
    return db.select().from(sponsorshipCommitments)
      .where(eq(sponsorshipCommitments.sponsorUserId, sponsorUserId));
  },

  async updateSponsorshipCommitmentStatus(id: string, status: string): Promise<SponsorshipCommitment | undefined> {
    const [updated] = await db.update(sponsorshipCommitments)
      .set({ status })
      .where(eq(sponsorshipCommitments.id, id))
      .returning();
    return updated || undefined;
  },

  // Billing: Sponsorships
  async createSponsorship(sponsorship: InsertSponsorship): Promise<Sponsorship> {
    const id = randomUUID();
    const [created] = await db.insert(sponsorships).values({
      id,
      ...sponsorship,
      createdAt: new Date(),
    }).returning();
    return created;
  },

  async getSponsorshipsByDependent(dependentUserId: string): Promise<Sponsorship[]> {
    return db.select().from(sponsorships)
      .where(eq(sponsorships.dependentUserId, dependentUserId));
  },

  async getSponsorshipsBySponsor(sponsorUserId: string): Promise<Sponsorship[]> {
    return db.select().from(sponsorships)
      .where(eq(sponsorships.sponsorUserId, sponsorUserId));
  },

  async updateSponsorshipStatus(id: string, status: string): Promise<Sponsorship | undefined> {
    const [updated] = await db.update(sponsorships)
      .set({ status })
      .where(eq(sponsorships.id, id))
      .returning();
    return updated || undefined;
  },
};
