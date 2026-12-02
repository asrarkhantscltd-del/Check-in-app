import { type PendingInvite, type InsertPendingInvite, pendingInvites } from "@shared/schema";
import { db } from "../db";
import { eq, inArray } from "drizzle-orm";
import { randomUUID } from "crypto";
import { toE164 } from "../lib/phone";

// Moved out of DatabaseStorage in storage.ts, unchanged logic.
export const pendingInvitesStore = {
  async getPendingInvite(id: string): Promise<PendingInvite | undefined> {
    const [invite] = await db.select().from(pendingInvites).where(eq(pendingInvites.id, id));
    return invite || undefined;
  },

  async getPendingInvitesByMobile(mobile: string): Promise<PendingInvite[]> {
    // STRICT E.164 matching - only match if targetMobileE164 is set and matches exactly
    const e164 = toE164(mobile);
    const allInvites = await db.select().from(pendingInvites);
    return allInvites.filter(invite => {
      // STRICT: Only match if targetMobileE164 exists and matches exactly
      // Legacy invites without targetMobileE164 will NOT be matched (require re-invite)
      if (!invite.targetMobileE164) {
        return false; // Reject legacy invites without E.164 target
      }
      return invite.targetMobileE164 === e164;
    });
  },

  async getPendingInvitesByInviter(inviterUserId: string): Promise<PendingInvite[]> {
    return db.select().from(pendingInvites)
      .where(eq(pendingInvites.inviterUserId, inviterUserId));
  },

  async createPendingInvite(insertInvite: InsertPendingInvite): Promise<PendingInvite> {
    const id = randomUUID();
    const [invite] = await db.insert(pendingInvites).values({
      id,
      ...insertInvite,
      willPayForInvitee: insertInvite.willPayForInvitee ?? false,
      createdAt: new Date(),
    }).returning();
    return invite;
  },

  async deletePendingInvite(id: string): Promise<void> {
    await db.delete(pendingInvites).where(eq(pendingInvites.id, id));
  },

  async updatePendingInvite(id: string, updates: Partial<PendingInvite>): Promise<PendingInvite | undefined> {
    const [updated] = await db.update(pendingInvites)
      .set(updates)
      .where(eq(pendingInvites.id, id))
      .returning();
    return updated || undefined;
  },

  async updatePendingInviteStatus(id: string, status: string): Promise<PendingInvite | undefined> {
    const [updated] = await db.update(pendingInvites)
      .set({ status })
      .where(eq(pendingInvites.id, id))
      .returning();
    return updated;
  },

  async markFamilyInviteJoined(id: string, joinedUserId: string): Promise<PendingInvite | undefined> {
    const [updated] = await db.update(pendingInvites)
      .set({ status: "JOINED", joinedUserId })
      .where(eq(pendingInvites.id, id))
      .returning();
    return updated;
  },

  async deletePendingInvitesByMobile(mobile: string): Promise<void> {
    // STRICT E.164 matching - only delete if targetMobileE164 matches exactly
    const e164 = toE164(mobile);
    const allInvites = await db.select().from(pendingInvites);
    const idsToDelete = allInvites
      .filter(invite => {
        // STRICT: Only match if targetMobileE164 exists and matches exactly
        if (!invite.targetMobileE164) {
          return false; // Skip legacy invites without E.164 target
        }
        return invite.targetMobileE164 === e164;
      })
      .map(invite => invite.id);

    if (idsToDelete.length > 0) {
      await db.delete(pendingInvites).where(inArray(pendingInvites.id, idsToDelete));
    }
  },
};
