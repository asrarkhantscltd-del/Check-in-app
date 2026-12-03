import { type Community, type CommunityMembership, type CheckIn, type ManagerInvite, communities, communityMemberships, checkIns, managerInvites } from "@shared/schema";
import { db } from "../db";
import { eq, and, desc, gte, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { normalizeMobile } from "../lib/phone";
import { generateRandomInviteCode } from "../lib/inviteCode";
import type { IStorage } from "./types";

// Several methods here cross into other groups (users, organisations) via
// `this.*` — those are typed `this: IStorage` (compile-time only, doesn't
// change the runtime call-site binding) since TS can't infer cross-group
// `this` from this object's own shape. Same-group calls (this.getCommunity,
// this.getCommunityMembership, etc.) don't need it.
export const communitiesStore = {
  async getCommunity(id: string): Promise<Community | undefined> {
    const [community] = await db.select().from(communities).where(eq(communities.id, id));
    return community || undefined;
  },

  async getCommunitiesByUser(userId: string): Promise<Community[]> {
    return db.select().from(communities).where(eq(communities.ownerUserId, userId));
  },

  async getCommunitiesByOrganisation(organisationId: string): Promise<Community[]> {
    return db.select().from(communities)
      .where(eq(communities.organisationId, organisationId))
      .orderBy(desc(communities.createdAt));
  },

  async getUserMemberCommunities(this: IStorage, userId: string): Promise<(Community & { memberCount: number; role: string; joinedAt: Date })[]> {
    const userMemberships = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.status, "ACTIVE")
      ))
      .orderBy(desc(communityMemberships.createdAt));

    const result: (Community & { memberCount: number; role: string; joinedAt: Date })[] = [];

    for (const membership of userMemberships) {
      const community = await this.getCommunity(membership.communityId);
      if (community && community.isActive) {
        const allMemberships = await db.select().from(communityMemberships)
          .where(and(
            eq(communityMemberships.communityId, community.id),
            eq(communityMemberships.status, "ACTIVE")
          ));
        result.push({
          ...community,
          memberCount: allMemberships.length,
          role: membership.role,
          joinedAt: membership.createdAt
        });
      }
    }

    return result;
  },

  async getCommunityByInviteCode(inviteCode: string): Promise<Community | undefined> {
    const [community] = await db.select().from(communities)
      .where(eq(communities.inviteCode, inviteCode.toUpperCase().trim()));
    return community || undefined;
  },

  async isUserInCommunity(userId: string, communityId: string): Promise<boolean> {
    const [membership] = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.status, "ACTIVE")
      ));
    return !!membership;
  },

  // A manager removing someone sets their membership to REMOVED. Blindly
  // inserting a fresh ACTIVE row let them walk straight back in with the same
  // code, so a removal only held until the person retyped it.
  async joinCommunity(userId: string, communityId: string): Promise<CommunityMembership> {
    const [existing] = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.communityId, communityId),
      ));

    if (existing?.status === "REMOVED") {
      throw new Error("REMOVED_FROM_COMMUNITY");
    }

    if (existing) {
      const [reactivated] = await db.update(communityMemberships)
        .set({ status: "ACTIVE" })
        .where(eq(communityMemberships.id, existing.id))
        .returning();
      return reactivated;
    }

    const id = randomUUID();
    const [membership] = await db.insert(communityMemberships).values({
      id,
      userId,
      communityId,
      role: "MEMBER",
      status: "ACTIVE",
      createdAt: new Date(),
    }).returning();
    return membership;
  },

  async getCommunityByLinkToken(linkToken: string): Promise<Community | undefined> {
    const [community] = await db.select().from(communities)
      .where(eq(communities.inviteLinkToken, linkToken));
    return community || undefined;
  },

  async createCommunity(data: { name: string; description?: string; organisationId: string; ownerUserId: string; visibilityMode: string }): Promise<Community> {
    const id = randomUUID();
    const inviteCode = generateRandomInviteCode();
    const inviteLinkToken = randomUUID();

    const [community] = await db.insert(communities).values({
      id,
      type: "ORGANISATION",
      name: data.name,
      description: data.description || null,
      organisationId: data.organisationId,
      ownerUserId: data.ownerUserId,
      visibilityMode: data.visibilityMode,
      inviteCode,
      inviteLinkToken,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();

    // Add owner as manager
    await db.insert(communityMemberships).values({
      id: randomUUID(),
      communityId: id,
      userId: data.ownerUserId,
      role: "MANAGER",
      status: "ACTIVE",
      createdAt: new Date(),
    });

    return community;
  },

  async updateCommunity(id: string, updates: Partial<Community>): Promise<Community | undefined> {
    const [updated] = await db.update(communities)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(communities.id, id))
      .returning();
    return updated || undefined;
  },

  async rotateCommunityInvite(communityId: string): Promise<Community | undefined> {
    const newInviteCode = generateRandomInviteCode();
    const newLinkToken = randomUUID();

    const [updated] = await db.update(communities)
      .set({
        inviteCode: newInviteCode,
        inviteLinkToken: newLinkToken,
        updatedAt: new Date()
      })
      .where(eq(communities.id, communityId))
      .returning();
    return updated || undefined;
  },

  async getCommunityMembers(this: IStorage, communityId: string): Promise<(CommunityMembership & { user: import("@shared/schema").User })[]> {
    const memberships = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.status, "ACTIVE")
      ))
      .orderBy(communityMemberships.createdAt);

    const result: (CommunityMembership & { user: import("@shared/schema").User })[] = [];
    for (const m of memberships) {
      const user = await this.getUser(m.userId);
      if (user) {
        result.push({ ...m, user });
      }
    }
    return result;
  },

  async getCommunityMembership(userId: string, communityId: string): Promise<CommunityMembership | undefined> {
    const [membership] = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.status, "ACTIVE")
      ));
    return membership || undefined;
  },

  async getUserManagedCommunities(this: IStorage, userId: string): Promise<(Community & { organisationName: string })[]> {
    const memberships = await db.select().from(communityMemberships)
      .where(and(
        eq(communityMemberships.userId, userId),
        eq(communityMemberships.role, "MANAGER"),
        eq(communityMemberships.status, "ACTIVE")
      ));

    const result: (Community & { organisationName: string })[] = [];
    for (const m of memberships) {
      const community = await this.getCommunity(m.communityId);
      if (community && community.isActive) {
        const org = community.organisationId ? await this.getOrganisation(community.organisationId) : null;
        result.push({
          ...community,
          organisationName: org?.name || "Unknown",
        });
      }
    }
    return result;
  },

  async updateCommunityMemberRole(membershipId: string, role: string): Promise<CommunityMembership | undefined> {
    const [updated] = await db.update(communityMemberships)
      .set({ role })
      .where(eq(communityMemberships.id, membershipId))
      .returning();
    return updated || undefined;
  },

  async removeCommunityMember(communityId: string, userId: string, removedByUserId: string): Promise<void> {
    await db.update(communityMemberships)
      .set({
        status: "REMOVED",
        removedAt: new Date(),
        removedByUserId
      })
      .where(and(
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.userId, userId)
      ));
  },

  async leaveCommunity(communityId: string, userId: string): Promise<void> {
    await db.update(communityMemberships)
      .set({
        status: "LEFT",
        removedAt: new Date()
      })
      .where(and(
        eq(communityMemberships.communityId, communityId),
        eq(communityMemberships.userId, userId)
      ));
  },

  async getCommunityFeed(this: IStorage, communityId: string, userId: string): Promise<CheckIn[]> {
    // Get community and check visibility mode
    const community = await this.getCommunity(communityId);
    if (!community) return [];

    // Get user's membership to check role
    const membership = await this.getCommunityMembership(userId, communityId);
    if (!membership) return [];

    // If ADMIN_ONLY and user is not a manager, only return their own check-ins
    if (community.visibilityMode === "ADMIN_ONLY" && membership.role !== "MANAGER") {
      return db.select().from(checkIns)
        .where(and(
          eq(checkIns.communityId, communityId),
          eq(checkIns.userId, userId)
        ))
        .orderBy(desc(checkIns.createdAt));
    }

    // Otherwise, return all community check-ins
    return db.select().from(checkIns)
      .where(eq(checkIns.communityId, communityId))
      .orderBy(desc(checkIns.createdAt));
  },

  async getOrganisationFeed(this: IStorage, organisationId: string, userId: string): Promise<CheckIn[]> {
    // Get user to check role
    const user = await this.getUser(userId);
    if (!user || user.organisationId !== organisationId) return [];

    // Organisation uses ADMIN_ONLY visibility - non-managers only see their own check-ins
    if (user.role !== "ORG_MANAGER") {
      // Only return user's own check-ins
      return db.select().from(checkIns)
        .where(eq(checkIns.userId, userId))
        .orderBy(desc(checkIns.createdAt))
        .limit(50);
    }

    // For managers, get all check-ins from organisation members
    const orgMembers = await this.getOrganisationMembers(organisationId);
    const orgMemberIds = orgMembers.map(m => m.id);

    if (orgMemberIds.length === 0) return [];

    return db.select().from(checkIns)
      .where(sql`${checkIns.userId} IN (${sql.join(orgMemberIds.map(id => sql`${id}`), sql`, `)})`)
      .orderBy(desc(checkIns.createdAt))
      .limit(100);
  },

  async getCommunityCheckIns(communityId: string): Promise<CheckIn[]> {
    return db.select().from(checkIns)
      .where(eq(checkIns.communityId, communityId))
      .orderBy(desc(checkIns.createdAt));
  },

  async createManagerInvite(communityId: string, mobile: string): Promise<ManagerInvite> {
    const id = randomUUID();
    const token = randomUUID();
    const normalizedMobile = normalizeMobile(mobile);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const [invite] = await db.insert(managerInvites).values({
      id,
      communityId,
      mobile: normalizedMobile,
      token,
      expiresAt,
      createdAt: new Date(),
    }).returning();

    return invite;
  },

  async getManagerInviteByToken(token: string): Promise<ManagerInvite | undefined> {
    const [invite] = await db.select().from(managerInvites)
      .where(and(
        eq(managerInvites.token, token),
        gte(managerInvites.expiresAt, new Date())
      ));
    return invite || undefined;
  },

  async claimManagerInvite(this: IStorage, token: string, userId: string): Promise<ManagerInvite | undefined> {
    const invite = await this.getManagerInviteByToken(token);
    if (!invite || invite.claimedAt) return undefined;

    // Update the invite as claimed
    const [updated] = await db.update(managerInvites)
      .set({
        claimedAt: new Date(),
        claimedByUserId: userId
      })
      .where(eq(managerInvites.id, invite.id))
      .returning();

    // Add user as manager in the community
    const existingMembership = await this.getCommunityMembership(userId, invite.communityId);
    if (existingMembership) {
      await this.updateCommunityMemberRole(existingMembership.id, "MANAGER");
    } else {
      await db.insert(communityMemberships).values({
        id: randomUUID(),
        communityId: invite.communityId,
        userId,
        role: "MANAGER",
        status: "ACTIVE",
        createdAt: new Date(),
      });
    }

    return updated || undefined;
  },
};
