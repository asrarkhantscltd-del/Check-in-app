import { type MessageTemplate, type InsertMessageTemplate, messageTemplates } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

export const messageTemplatesStore = {
  async getMessageTemplate(type: string): Promise<MessageTemplate | undefined> {
    const [template] = await db.select().from(messageTemplates).where(eq(messageTemplates.type, type));
    return template;
  },

  async getAllMessageTemplates(): Promise<MessageTemplate[]> {
    return db.select().from(messageTemplates).orderBy(messageTemplates.name);
  },

  async upsertMessageTemplate(template: InsertMessageTemplate & { id?: string }): Promise<MessageTemplate> {
    const id = template.id || randomUUID();
    const now = new Date();

    const [result] = await db.insert(messageTemplates)
      .values({
        ...template,
        id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: messageTemplates.type,
        set: {
          template: template.template,
          name: template.name,
          description: template.description,
          placeholders: template.placeholders,
          isActive: template.isActive,
          updatedBy: template.updatedBy,
          updatedAt: now,
        }
      })
      .returning();

    return result;
  },

  async updateMessageTemplate(type: string, updates: Partial<MessageTemplate>): Promise<MessageTemplate | undefined> {
    const [result] = await db.update(messageTemplates)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(messageTemplates.type, type))
      .returning();
    return result;
  },
};

const DEFAULT_TEMPLATES: Array<{
  type: string;
  channel: string;
  name: string;
  description: string;
  template: string;
  placeholders: string[];
}> = [
  {
    type: "VERIFY",
    channel: "SMS",
    name: "Verification Code",
    description: "Sent when a user needs to verify their mobile number",
    template: "Your Check-In verification code is: {{code}}. This code expires in 10 minutes.",
    placeholders: ["code"]
  },
  {
    type: "INVITE",
    channel: "SMS",
    name: "Invite to Join",
    description: "Sent when a user invites someone to join the app",
    template: "{{inviterName}} has invited you to Check-In, a wellbeing check-in app. Join here: {{joinUrl}}",
    placeholders: ["inviterName", "joinUrl"]
  },
  {
    type: "FAMILY_INVITE",
    channel: "SMS",
    name: "Family Plan Invite",
    description: "Sent when a family plan subscriber invites a family member",
    template: "{{inviterName}} has invited you to join their Check-In family plan. Get started here: {{joinUrl}}",
    placeholders: ["inviterName", "joinUrl"]
  },
  {
    type: "REMINDER",
    channel: "SMS",
    name: "Daily Check-in Reminder",
    description: "Sent as a daily reminder to check in",
    template: "Hi {{userName}}, don't forget to check in today on Check-In. How are you doing? {{appUrl}}",
    placeholders: ["userName", "appUrl"]
  },
  {
    type: "RED_ALERT",
    channel: "SMS",
    name: "Need Support Alert",
    description: "Sent when a connection checks in as needing support",
    template: "{{connectionName}} has checked in as \"struggling\" on Check-In. You may want to reach out to them.",
    placeholders: ["connectionName"]
  },
  {
    type: "CONNECTION_REQUEST",
    channel: "SMS",
    name: "Connection Request",
    description: "Sent when someone requests to connect",
    template: "{{requesterName}} wants to connect with you on Check-In. Open the app to accept or decline: {{appUrl}}",
    placeholders: ["requesterName", "appUrl"]
  },
  {
    type: "CONNECTION_ACCEPTED",
    channel: "SMS",
    name: "Connection Accepted",
    description: "Sent when a connection request is accepted",
    template: "{{accepterName}} has accepted your connection request on Check-In! You can now see each other's check-ins: {{appUrl}}",
    placeholders: ["accepterName", "appUrl"]
  },
  {
    type: "CARE",
    channel: "SMS",
    name: "Someone Cares",
    description: "Sent when someone sends a care gesture",
    template: "{{carerName}} cares about your recent check-in on Check-In. Someone is thinking of you!",
    placeholders: ["carerName"]
  },
  {
    type: "TEMP_PASSWORD",
    channel: "SMS",
    name: "Temporary Password",
    description: "Sent when a temporary password is generated",
    template: "Your Check-In temporary password is: {{tempPassword}}. Please sign in and reset your password immediately.",
    placeholders: ["tempPassword"]
  }
];

// Seeds the default SMS templates on first boot only (skips any type that
// already exists). Called once from server/storage/bootstrap.ts, not part of
// IStorage — nothing calls `storage.initializeDefaultTemplates()`.
export async function initializeDefaultTemplates(): Promise<void> {
  for (const def of DEFAULT_TEMPLATES) {
    // Only insert if doesn't exist
    const existing = await messageTemplatesStore.getMessageTemplate(def.type);
    if (!existing) {
      await messageTemplatesStore.upsertMessageTemplate({
        type: def.type,
        channel: def.channel,
        name: def.name,
        description: def.description,
        template: def.template,
        defaultTemplate: def.template,
        placeholders: JSON.stringify(def.placeholders),
        isActive: true,
      });
    }
  }
}
