import { storage } from "./storage";
import { sendSMS } from "./sms";
import { getUkDateString, getUkStartOfDay } from "./time";
import type { 
  NotificationRule, 
  NotificationEvent, 
  User, 
  CheckIn,
  AlertType,
  DeliveryChannel 
} from "@shared/schema";

interface NotificationResult {
  success: boolean;
  eventId?: string;
  deliveries?: { channel: string; success: boolean; error?: string }[];
  error?: string;
}

// Reminder dedupe keys and "have they checked in today?" windows are resolved
// against UK local time, not UTC. Under BST those differ by an hour, which is
// what used to make a 09:00 reminder arrive at 10:00 for seven months a year.
// See server/time.ts.

function parseChannels(channelsStr: string): DeliveryChannel[] {
  return channelsStr.split(",").map(c => c.trim()).filter(c => c) as DeliveryChannel[];
}

function parseRecipientGroups(groupsStr: string): string[] {
  return groupsStr.split(",").map(g => g.trim()).filter(g => g);
}

function applyTemplate(template: string | null, vars: Record<string, string>): string {
  if (!template) return "";
  let result = template;
  for (const [key, value] of Object.entries(vars)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), value);
  }
  return result;
}

async function getRecipientsForAlert(
  rule: NotificationRule,
  subjectUser: User,
  contextType: string,
  alertType: AlertType,
  contextId?: string
): Promise<User[]> {
  const recipientGroups = parseRecipientGroups(rule.recipientGroups);
  const recipients: Map<string, User> = new Map();
  
  for (const group of recipientGroups) {
    switch (group) {
      case "SUBJECT_USER":
        recipients.set(subjectUser.id, subjectUser);
        break;
        
      case "PERSONAL_CONNECTIONS":
        // For RED_ALERT, only include connections who have subscribed to receive alerts
        if (alertType === "RED_ALERT") {
          const alertSubs = await storage.getAlertSubscriptionsByTarget(subjectUser.id);
          const activeSubIds = alertSubs.filter(s => s.active).map(s => s.subscriberUserId);
          const subscribers = await storage.getUsersByIds(activeSubIds);
          for (const subscriber of subscribers) {
            recipients.set(subscriber.id, subscriber);
          }
        } else {
          // For other alert types, include all connections (batch lookup)
          const connections = await storage.getConnectionsByUser(subjectUser.id);
          const connUserIds = connections
            .filter(c => c.status === "ACCEPTED")
            .map(c => c.userAId === subjectUser.id ? c.userBId : c.userAId);
          const connUsers = await storage.getUsersByIds(connUserIds);
          for (const connUser of connUsers) {
            recipients.set(connUser.id, connUser);
          }
        }
        break;
        
      case "COMMUNITY_ADMINS":
        if (contextType === "COMMUNITY" && contextId) {
          const community = await storage.getCommunity(contextId);
          if (community) {
            const owner = await storage.getUser(community.ownerUserId);
            if (owner) {
              recipients.set(owner.id, owner);
            }
          }
        }
        break;
        
      case "COMMUNITY_MEMBERS":
        break;
        
      case "SPONSOR":
        break;
    }
  }
  
  return Array.from(recipients.values());
}

async function deliverToChannel(
  channel: DeliveryChannel,
  recipient: User,
  subjectUser: User,
  alertType: AlertType,
  rule: NotificationRule,
  checkIn?: CheckIn | null,
  hoursSince?: number
): Promise<{ success: boolean; error?: string }> {
  if (process.env.MAINTENANCE_MODE === "true") {
    console.log(`[NOTIFICATIONS] BLOCKED - maintenance mode active, not delivering ${alertType} via ${channel}`);
    return { success: false, error: "Maintenance mode active" };
  }
  const templateVars: Record<string, string> = {
    name: `${subjectUser.firstName.trim()} ${subjectUser.lastName.trim()}`,
    firstName: subjectUser.firstName.trim(),
    hours: hoursSince ? String(Math.round(hoursSince)) : "48",
  };
  
  try {
    switch (channel) {
      case "SMS":
        const smsTemplate = rule.templateSms || getDefaultSmsTemplate(alertType);
        const smsContent = applyTemplate(smsTemplate, templateVars);
        
        if (recipient.mobile) {
          const canSend = await storage.canSendSms(recipient.id);
          if (!canSend) {
            return { success: false, error: "SMS allowance exhausted" };
          }
          
          const result = await sendSMS(
            recipient.mobile,
            smsContent,
            alertType === "DAILY_REMINDER" ? "REMINDER" : alertType === "RED_ALERT" ? "RED_ALERT" : "REMINDER",
            recipient.id
          );
          
          if (result.success) {
            await storage.incrementSmsCount(recipient.id);
          }
          
          return { success: result.success, error: result.error };
        }
        return { success: false, error: "No mobile number" };
        
      case "EMAIL":
        // Email delivery is not yet implemented - log but don't fail the notification
        // This allows rules to include EMAIL for future implementation
        console.log(`[NOTIFICATIONS] Email delivery placeholder - would send to ${recipient.email}`);
        return { success: true, error: "Email delivery pending implementation" };
        
      case "IN_APP":
        const title = applyTemplate(rule.templateInappTitle || getDefaultInAppTitle(alertType), templateVars);
        const body = applyTemplate(rule.templateInappBody || getDefaultInAppBody(alertType), templateVars);
        
        await storage.createInAppNotification({
          userId: recipient.id,
          alertType,
          title,
          body,
          relatedUserId: subjectUser.id !== recipient.id ? subjectUser.id : undefined,
          relatedCheckInId: checkIn?.id,
          actionUrl: alertType === "RED_ALERT" ? "/feed" : "/",
        });
        
        return { success: true };
        
      default:
        return { success: false, error: `Unknown channel: ${channel}` };
    }
  } catch (error) {
    console.error(`[NOTIFICATIONS] Delivery error for ${channel}:`, error);
    return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}

function getDefaultSmsTemplate(alertType: AlertType): string {
  switch (alertType) {
    case "DAILY_REMINDER":
      return `Hi {firstName}, don't forget to check in today on Check-In. How are you doing? https://app.check-inapp.com/`;
    case "MISSED_CHECKIN":
      return "{name} hasn't checked in for {hours} hours. You may want to reach out to them.";
    case "RED_ALERT":
      return "{name} has checked in as \"struggling\" on Check-In. You may want to reach out.";
  }
}

function getDefaultInAppTitle(alertType: AlertType): string {
  switch (alertType) {
    case "DAILY_REMINDER":
      return "Daily Reminder";
    case "MISSED_CHECKIN":
      return "Missed Check-In";
    case "RED_ALERT":
      return "Someone needs support";
  }
}

function getDefaultInAppBody(alertType: AlertType): string {
  switch (alertType) {
    case "DAILY_REMINDER":
      return "Don't forget to check in today. How are you doing?";
    case "MISSED_CHECKIN":
      return "{name} hasn't checked in for {hours} hours.";
    case "RED_ALERT":
      return "{name} checked in as struggling.";
  }
}

export async function triggerDailyReminder(user: User): Promise<NotificationResult> {
  const rule = await storage.getNotificationRule("DAILY_REMINDER");
  if (!rule || !rule.enabled) {
    return { success: false, error: "Daily reminder disabled" };
  }
  
  // Keyed on the UK calendar day, so "one reminder per day" means the day the
  // user is actually living in rather than the UTC day.
  const dedupeKey = `DAILY_REMINDER:${user.id}:PERSONAL:${getUkDateString()}`;
  
  const existing = await storage.getNotificationEventByDedupeKey(dedupeKey);
  if (existing) {
    return { success: false, error: "Already sent today" };
  }
  
  // Uses the UK day boundary rather than storage.getTodayCheckIn(), which keys
  // off the server's own clock. Those agree only while the server runs in UTC
  // and BST is not in force.
  const checkedInToday = await storage.hasUserCheckedInSince(user.id, getUkStartOfDay());
  if (checkedInToday) {
    return { success: false, error: "User already checked in today" };
  }
  
  const event = await storage.createNotificationEvent({
    alertType: "DAILY_REMINDER",
    subjectUserId: user.id,
    contextType: "PERSONAL",
    triggeredAt: new Date(),
    dedupeKey,
    status: "PENDING",
  });
  
  const channels = parseChannels(rule.channels);
  const deliveries: { channel: string; success: boolean; error?: string }[] = [];
  
  for (const channel of channels) {
    const result = await deliverToChannel(channel, user, user, "DAILY_REMINDER", rule);
    
    await storage.createNotificationDelivery({
      eventId: event.id,
      recipientUserId: user.id,
      channel,
      status: result.success ? "SENT" : "FAILED",
      errorMessage: result.error,
    });
    
    deliveries.push({ channel, ...result });
  }
  
  const anySuccess = deliveries.some(d => d.success);
  await storage.updateNotificationEventStatus(event.id, anySuccess ? "SENT" : "FAILED", new Date());
  
  return { success: anySuccess, eventId: event.id, deliveries };
}

export async function triggerMissedCheckInAlert(
  subjectUser: User,
  lastCheckIn: CheckIn | null,
  hoursSince: number
): Promise<NotificationResult> {
  const rule = await storage.getNotificationRule("MISSED_CHECKIN");
  if (!rule || !rule.enabled) {
    return { success: false, error: "Missed check-in alerts disabled" };
  }
  
  const gapStart = lastCheckIn?.createdAt 
    ? new Date(lastCheckIn.createdAt).toISOString() 
    : new Date(subjectUser.createdAt).toISOString();
  const dedupeKey = `MISSED_CHECKIN:${subjectUser.id}:PERSONAL:${gapStart}`;
  
  const existing = await storage.getNotificationEventByDedupeKey(dedupeKey);
  if (existing) {
    return { success: false, error: "Alert already sent for this inactivity gap" };
  }
  
  const event = await storage.createNotificationEvent({
    alertType: "MISSED_CHECKIN",
    subjectUserId: subjectUser.id,
    contextType: "PERSONAL",
    checkInId: lastCheckIn?.id,
    triggeredAt: new Date(),
    dedupeKey,
    status: "PENDING",
  });
  
  const recipients = await getRecipientsForAlert(rule, subjectUser, "PERSONAL", "MISSED_CHECKIN");
  const channels = parseChannels(rule.channels);
  const deliveries: { channel: string; success: boolean; error?: string }[] = [];
  
  for (const recipient of recipients) {
    if (recipient.id === subjectUser.id) continue;
    
    for (const channel of channels) {
      const result = await deliverToChannel(
        channel, 
        recipient, 
        subjectUser, 
        "MISSED_CHECKIN", 
        rule, 
        lastCheckIn,
        hoursSince
      );
      
      await storage.createNotificationDelivery({
        eventId: event.id,
        recipientUserId: recipient.id,
        channel,
        status: result.success ? "SENT" : "FAILED",
        errorMessage: result.error,
      });
      
      deliveries.push({ channel, ...result });
    }
  }
  
  const anySuccess = deliveries.some(d => d.success);
  await storage.updateNotificationEventStatus(event.id, anySuccess ? "SENT" : "FAILED", new Date());
  
  console.log(`[NOTIFICATIONS] Missed check-in alert for ${subjectUser.firstName}: ${anySuccess ? 'sent' : 'failed'}`);
  
  return { success: anySuccess, eventId: event.id, deliveries };
}

export async function triggerRedAlert(
  subjectUser: User,
  checkIn: CheckIn
): Promise<NotificationResult> {
  const rule = await storage.getNotificationRule("RED_ALERT");
  if (!rule || !rule.enabled) {
    return { success: false, error: "Red alerts disabled" };
  }
  
  const dedupeKey = `RED_ALERT:${checkIn.id}`;
  
  const existing = await storage.getNotificationEventByDedupeKey(dedupeKey);
  if (existing) {
    return { success: false, error: "Alert already sent for this check-in" };
  }
  
  const event = await storage.createNotificationEvent({
    alertType: "RED_ALERT",
    subjectUserId: subjectUser.id,
    contextType: "PERSONAL",
    checkInId: checkIn.id,
    triggeredAt: new Date(),
    dedupeKey,
    status: "PENDING",
  });
  
  const recipients = await getRecipientsForAlert(rule, subjectUser, "PERSONAL", "RED_ALERT");
  const channels = parseChannels(rule.channels);
  const deliveries: { channel: string; success: boolean; error?: string }[] = [];
  
  for (const recipient of recipients) {
    if (recipient.id === subjectUser.id) continue;
    
    for (const channel of channels) {
      const result = await deliverToChannel(
        channel, 
        recipient, 
        subjectUser, 
        "RED_ALERT", 
        rule, 
        checkIn
      );
      
      await storage.createNotificationDelivery({
        eventId: event.id,
        recipientUserId: recipient.id,
        channel,
        status: result.success ? "SENT" : "FAILED",
        errorMessage: result.error,
      });
      
      deliveries.push({ channel, ...result });
    }
  }
  
  const anySuccess = deliveries.some(d => d.success);
  await storage.updateNotificationEventStatus(event.id, anySuccess ? "SENT" : "FAILED", new Date());
  
  console.log(`[NOTIFICATIONS] Red alert for ${subjectUser.firstName}: ${anySuccess ? 'sent' : 'failed'} to ${recipients.length - 1} recipients`);
  
  return { success: anySuccess, eventId: event.id, deliveries };
}

export async function processDailyReminders(): Promise<{ processed: number; sent: number }> {
  const rule = await storage.getNotificationRule("DAILY_REMINDER");
  if (!rule || !rule.enabled) {
    console.log("[NOTIFICATIONS] Daily reminders are disabled");
    return { processed: 0, sent: 0 };
  }
  
  const users = await storage.getUsersWithNoCheckInToday();
  console.log(`[NOTIFICATIONS] Processing daily reminders for ${users.length} users`);
  
  let sent = 0;
  for (const user of users) {
    const result = await triggerDailyReminder(user);
    if (result.success) {
      sent++;
    }
  }
  
  return { processed: users.length, sent };
}

/** `localTime` is a UK wall-clock "HH:MM", not UTC. See server/time.ts. */
export async function processDailyRemindersForTime(localTime: string): Promise<{ processed: number; sent: number }> {
  const rule = await storage.getNotificationRule("DAILY_REMINDER");
  if (!rule || !rule.enabled) {
    return { processed: 0, sent: 0 };
  }
  
  const users = await storage.getUsersDueForReminder(localTime);
  if (users.length === 0) {
    return { processed: 0, sent: 0 };
  }
  
  console.log(
    `[NOTIFICATIONS] Processing daily reminders for ${users.length} users at ${localTime} UK time`
  );
  
  // Start of the current UK day. During BST this is 23:00 UTC the day before,
  // which is why it can't be computed with setUTCHours(0,0,0,0).
  const startOfDay = getUkStartOfDay();
  
  let sent = 0;
  let skippedAlreadyCheckedIn = 0;
  
  for (const user of users) {
    // Check if user has already checked in today (since midnight GMT)
    const hasCheckedInToday = await storage.hasUserCheckedInSince(user.id, startOfDay);
    
    if (hasCheckedInToday) {
      skippedAlreadyCheckedIn++;
      console.log(`[NOTIFICATIONS] Skipping reminder for ${user.username} - already checked in today`);
      continue;
    }
    
    const result = await triggerDailyReminder(user);
    if (result.success) {
      sent++;
    }
  }
  
  if (skippedAlreadyCheckedIn > 0) {
    console.log(`[NOTIFICATIONS] Skipped ${skippedAlreadyCheckedIn} users who already checked in today`);
  }
  
  return { processed: users.length, sent };
}

export async function processMissedCheckInAlerts(): Promise<{ processed: number; sent: number }> {
  const rule = await storage.getNotificationRule("MISSED_CHECKIN");
  if (!rule || !rule.enabled) {
    console.log("[NOTIFICATIONS] Missed check-in alerts are disabled");
    return { processed: 0, sent: 0 };
  }
  
  const thresholdHours = rule.thresholdHours || 48;
  const usersWithMissedCheckIns = await storage.getUsersWithMissedCheckIns(thresholdHours);
  console.log(`[NOTIFICATIONS] Processing missed check-in alerts for ${usersWithMissedCheckIns.length} users`);
  
  let sent = 0;
  for (const { user, lastCheckIn, hoursSince } of usersWithMissedCheckIns) {
    const result = await triggerMissedCheckInAlert(user, lastCheckIn, hoursSince);
    if (result.success) {
      sent++;
    }
  }
  
  return { processed: usersWithMissedCheckIns.length, sent };
}

// ==================== DRY RUN / PREVIEW ====================
//
// The two "Run" buttons in the admin console fire real SMS at real customers
// with no way to check the scope first, which made them unusable for anything
// except a genuine emergency — you could not find out who was about to be
// texted without texting them.
//
// These previews walk exactly the same selection logic as the live runs but
// stop short of sending, creating no notification events and no deliveries.

export interface DryRunRecipient {
  userId: string;
  name: string;
  mobile: string;
  detail?: string;
}

export interface DryRunResult {
  dryRun: true;
  enabled: boolean;
  /** How many people the live run would act on. */
  processed: number;
  /** How many of those would actually be sent a message. */
  wouldSend: number;
  /** Why the rest would be skipped, keyed by reason. */
  skipped: Record<string, number>;
  /** Capped sample of who would be contacted, for eyeballing before committing. */
  recipients: DryRunRecipient[];
  channels: string[];
  note?: string;
}

const DRY_RUN_SAMPLE_LIMIT = 50;

export async function previewDailyReminders(): Promise<DryRunResult> {
  const rule = await storage.getNotificationRule("DAILY_REMINDER");
  const channels = rule ? parseChannels(rule.channels) : [];

  if (!rule || !rule.enabled) {
    return {
      dryRun: true,
      enabled: false,
      processed: 0,
      wouldSend: 0,
      skipped: {},
      recipients: [],
      channels,
      note: "Daily reminders are switched off, so a live run would send nothing.",
    };
  }

  const users = await storage.getUsersWithNoCheckInToday();
  const skipped: Record<string, number> = {};
  const recipients: DryRunRecipient[] = [];
  let wouldSend = 0;

  for (const user of users) {
    // Same two gates triggerDailyReminder applies before sending.
    const dedupeKey = `DAILY_REMINDER:${user.id}:PERSONAL:${getUkDateString()}`;
    const existing = await storage.getNotificationEventByDedupeKey(dedupeKey);
    if (existing) {
      skipped["Already reminded today"] = (skipped["Already reminded today"] ?? 0) + 1;
      continue;
    }

    const hasCheckedIn = await storage.hasUserCheckedInSince(user.id, getUkStartOfDay());
    if (hasCheckedIn) {
      skipped["Already checked in today"] = (skipped["Already checked in today"] ?? 0) + 1;
      continue;
    }

    wouldSend++;
    if (recipients.length < DRY_RUN_SAMPLE_LIMIT) {
      recipients.push({
        userId: user.id,
        name: `${user.firstName} ${user.lastName}`,
        mobile: user.mobile,
      });
    }
  }

  return {
    dryRun: true,
    enabled: true,
    processed: users.length,
    wouldSend,
    skipped,
    recipients,
    channels,
  };
}

export async function previewMissedCheckInAlerts(): Promise<DryRunResult> {
  const rule = await storage.getNotificationRule("MISSED_CHECKIN");
  const channels = rule ? parseChannels(rule.channels) : [];

  if (!rule || !rule.enabled) {
    return {
      dryRun: true,
      enabled: false,
      processed: 0,
      wouldSend: 0,
      skipped: {},
      recipients: [],
      channels,
      note: "Missed check-in alerts are switched off, so a live run would send nothing.",
    };
  }

  const thresholdHours = rule.thresholdHours || 48;
  const candidates = await storage.getUsersWithMissedCheckIns(thresholdHours);

  const skipped: Record<string, number> = {};
  const recipients: DryRunRecipient[] = [];
  let wouldSend = 0;

  for (const { user, lastCheckIn, hoursSince } of candidates) {
    // Mirrors triggerMissedCheckInAlert exactly: the key is the start of the
    // silence, not today's date, so one alert goes out per inactivity gap
    // rather than one per day.
    const gapStart = lastCheckIn?.createdAt
      ? new Date(lastCheckIn.createdAt).toISOString()
      : new Date(user.createdAt).toISOString();
    const dedupeKey = `MISSED_CHECKIN:${user.id}:PERSONAL:${gapStart}`;
    const existing = await storage.getNotificationEventByDedupeKey(dedupeKey);
    if (existing) {
      skipped["Already alerted for this gap"] =
        (skipped["Already alerted for this gap"] ?? 0) + 1;
      continue;
    }

    wouldSend++;
    if (recipients.length < DRY_RUN_SAMPLE_LIMIT) {
      recipients.push({
        userId: user.id,
        name: `${user.firstName} ${user.lastName}`,
        mobile: user.mobile,
        detail: `${Math.floor(hoursSince)}h since last check-in`,
      });
    }
  }

  return {
    dryRun: true,
    enabled: true,
    processed: candidates.length,
    wouldSend,
    skipped,
    recipients,
    channels,
    note:
      "Missed check-in alerts go to the person's connections, not to them, so the " +
      "number of texts sent depends on how many connections each person has.",
  };
}

export async function getNotificationStats(): Promise<{
  rules: NotificationRule[];
  recentEvents: NotificationEvent[];
  dailyRemindersSent: number;
  missedAlertsSent: number;
  redAlertsSent: number;
}> {
  const rules = await storage.getNotificationRules();
  
  return {
    rules,
    recentEvents: [],
    dailyRemindersSent: 0,
    missedAlertsSent: 0,
    redAlertsSent: 0,
  };
}
