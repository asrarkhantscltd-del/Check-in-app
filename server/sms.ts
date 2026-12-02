import { storage } from "./storage";

const SMSWORKS_API_URL = "https://api.thesmsworks.co.uk/v1";
const SMSWORKS_API_KEY = process.env.SMSWORKS_API_KEY;
const SMSWORKS_API_SECRET = process.env.SMSWORKS_API_SECRET;

interface SMSResponse {
  success: boolean;
  messageId?: string;
  error?: string;
}

type SMSType = "VERIFY" | "INVITE" | "REMINDER" | "RED_ALERT" | "CONNECTION_REQUEST" | "CONNECTION_ACCEPTED" | "CARE" | "TEMP_PASSWORD" | "FAMILY_INVITE";

// Helper function to get template content and replace placeholders
async function getTemplateContent(
  smsType: SMSType, 
  placeholders: Record<string, string>,
  fallbackTemplate: string
): Promise<string> {
  try {
    const template = await storage.getMessageTemplate(smsType);
    if (template && template.isActive && template.template) {
      // Replace placeholders in the template
      let content = template.template;
      for (const [key, value] of Object.entries(placeholders)) {
        content = content.replace(new RegExp(`{{${key}}}`, 'g'), value);
      }
      return content;
    }
  } catch (error) {
    console.error(`[SMS] Failed to get template for ${smsType}:`, error);
  }
  // Fallback to default
  return fallbackTemplate;
}

// Cache the auth token to avoid calling /auth/token on every SMS
let cachedToken: string | null = null;
let tokenExpiry: number = 0;

async function getAuthToken(): Promise<string> {
  // Return cached token if still valid (with 5 min buffer)
  if (cachedToken && Date.now() < tokenExpiry - 5 * 60 * 1000) {
    return cachedToken;
  }

  if (!SMSWORKS_API_KEY || !SMSWORKS_API_SECRET) {
    throw new Error("SMS Works API credentials not configured");
  }

  console.log("[SMS] Fetching new auth token from SMS Works API...");
  
  const response = await fetch(`${SMSWORKS_API_URL}/auth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      customerid: SMSWORKS_API_KEY,
      key: SMSWORKS_API_KEY,
      secret: SMSWORKS_API_SECRET
    })
  });

  const data = await response.json();
  
  if (!response.ok || !data.token) {
    console.error("[SMS] Failed to get auth token:", data);
    throw new Error(data.message || "Failed to authenticate with SMS Works");
  }

  // Token is returned as "JWT <token>" - we need to use it as-is
  cachedToken = data.token as string;
  // Set expiry to 24 hours (tokens are long-lived)
  tokenExpiry = Date.now() + 24 * 60 * 60 * 1000;
  
  console.log("[SMS] Auth token obtained successfully");
  return cachedToken as string;
}

export async function sendSMS(
  destination: string,
  content: string,
  smsType: SMSType,
  userId?: string | null,
  sender: string = "CheckIn"
): Promise<SMSResponse> {
  if (process.env.MAINTENANCE_MODE === "true") {
    console.log(`[SMS] BLOCKED - maintenance mode active, not sending ${smsType} SMS to ${destination}`);
    return { success: false, error: "Maintenance mode active" };
  }
  console.log(`[SMS] Attempting to send ${smsType} SMS to ${destination}`);
  
  const normalizedDestination = destination.replace(/[\s\-\(\)]/g, "");
  const formattedDestination = normalizedDestination.startsWith("0")
    ? "44" + normalizedDestination.slice(1)
    : normalizedDestination.startsWith("+")
    ? normalizedDestination.slice(1)
    : normalizedDestination;

  let smsLog: Awaited<ReturnType<typeof storage.createSmsLog>> | undefined;
  try {
    smsLog = await storage.createSmsLog({
      userId: userId || null,
      type: smsType,
      toNumber: formattedDestination,
      message: content,
      status: "PENDING"
    });
  } catch (logErr) {
    console.error("[SMS] Failed to create SMS log:", logErr);
    // Continue anyway - logging failure shouldn't block SMS sending
  }

  // Helper to safely update log status
  const updateLogStatus = async (status: string, messageId?: string, errorMessage?: string) => {
    if (!smsLog) return;
    try {
      await storage.updateSmsLogResult(smsLog.id, status, messageId, errorMessage);
    } catch (updateErr) {
      console.error("[SMS] Failed to update SMS log:", updateErr);
    }
  };

  try {
    if (!SMSWORKS_API_KEY || !SMSWORKS_API_SECRET) {
      console.error("[SMS] SMS Works credentials not configured - SMS not sent");
      await updateLogStatus("FAILED", undefined, "SMS service not configured");
      return { success: false, error: "SMS service not configured" };
    }

    const token = await getAuthToken();

    console.log(`[SMS] Formatted destination: ${formattedDestination}`);

    const response = await fetch(`${SMSWORKS_API_URL}/message/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": token
      },
      body: JSON.stringify({
        sender: sender.substring(0, 11),
        destination: formattedDestination,
        content: content
      })
    });

    const data = await response.json();
    console.log(`[SMS] API Response status: ${response.status}`, data);

    if (!response.ok) {
      console.error("[SMS] SMS Works API error:", data);
      const errorMsg = data.message || data.error || "Failed to send SMS";
      await updateLogStatus("FAILED", undefined, errorMsg);
      return {
        success: false,
        error: errorMsg
      };
    }

    console.log("[SMS] SMS sent successfully:", data);
    await updateLogStatus("SENT", data.messageid);
    return {
      success: true,
      messageId: data.messageid
    };
  } catch (error) {
    console.error("[SMS] SMS sending error:", error);
    const errorMsg = error instanceof Error ? error.message : "Unknown error";
    await updateLogStatus("FAILED", undefined, errorMsg);
    return {
      success: false,
      error: errorMsg
    };
  }
}

function getAppUrl(): string {
  return process.env.APP_URL || 
    (process.env.REPLIT_DOMAINS 
      ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}`
      : process.env.REPLIT_DEV_DOMAIN
      ? `https://${process.env.REPLIT_DEV_DOMAIN}`
      : "https://app.check-inapp.com");
}

export async function sendInviteSMS(
  mobile: string,
  inviterName: string,
  inviteId?: string,
  inviterUserId?: string
): Promise<SMSResponse> {
  const appUrl = getAppUrl();
  const joinUrl = inviteId ? `${appUrl}/welcome-invite/${inviteId}` : `${appUrl}/register`;
  
  const fallback = `${inviterName} has invited you to Check-In, a wellbeing check-in app. Join here: ${joinUrl}`;
  const content = await getTemplateContent("INVITE", { inviterName, joinUrl }, fallback);
  
  return sendSMS(mobile, content, "INVITE", inviterUserId);
}

export async function sendFamilyInviteSMS(
  mobile: string,
  inviterName: string,
  inviteId: string,
  inviterUserId?: string
): Promise<SMSResponse> {
  const appUrl = getAppUrl();
  const joinUrl = `${appUrl}/welcome-invite/${inviteId}`;
  
  const fallback = `${inviterName} has invited you to join their Check-In family plan. Get started here: ${joinUrl}`;
  const content = await getTemplateContent("FAMILY_INVITE", { inviterName, joinUrl }, fallback);
  
  return sendSMS(mobile, content, "FAMILY_INVITE", inviterUserId);
}

export async function sendReminderSMS(
  mobile: string,
  userName: string,
  userId?: string
): Promise<SMSResponse> {
  const appUrl = getAppUrl();
  
  // Bug fix: this used to link to /checkin, a route that doesn't exist — the real
  // route is /check-in, so every reminder text sent was opening a not-found page.
  const fallback = `Hi ${userName}, don't forget to check in today on Check-In. How are you doing? ${appUrl}/check-in`;
  const content = await getTemplateContent("REMINDER", { userName, appUrl: `${appUrl}/check-in` }, fallback);
  
  return sendSMS(mobile, content, "REMINDER", userId);
}

export async function sendAlertSMS(
  mobile: string,
  connectionName: string,
  subscriberUserId?: string
): Promise<SMSResponse> {
  const fallback = `${connectionName} has checked in as "struggling" on Check-In. You may want to reach out to them.`;
  const content = await getTemplateContent("RED_ALERT", { connectionName }, fallback);
  
  return sendSMS(mobile, content, "RED_ALERT", subscriberUserId);
}

export async function sendVerificationSMS(
  mobile: string,
  code: string,
  userId?: string
): Promise<SMSResponse> {
  const fallback = `Your Check-In verification code is: ${code}. This code expires in 10 minutes.`;
  const content = await getTemplateContent("VERIFY", { code }, fallback);
  
  return sendSMS(mobile, content, "VERIFY", userId);
}

export async function sendTemporaryPasswordSMS(
  mobile: string,
  tempPassword: string,
  userId?: string
): Promise<SMSResponse> {
  const fallback = `Your Check-In temporary password is: ${tempPassword}. Please sign in and reset your password immediately.`;
  const content = await getTemplateContent("TEMP_PASSWORD", { tempPassword }, fallback);
  
  return sendSMS(mobile, content, "TEMP_PASSWORD", userId);
}

export async function sendConnectionRequestSMS(
  mobile: string,
  requesterName: string,
  requesterUserId?: string
): Promise<SMSResponse> {
  const appUrl = getAppUrl();
  
  const fallback = `${requesterName} wants to connect with you on Check-In. Open the app to accept or decline: ${appUrl}/connections`;
  const content = await getTemplateContent("CONNECTION_REQUEST", { requesterName, appUrl: `${appUrl}/connections` }, fallback);
  
  return sendSMS(mobile, content, "CONNECTION_REQUEST", requesterUserId);
}

export async function sendConnectionAcceptedSMS(
  mobile: string,
  accepterName: string,
  accepterUserId?: string
): Promise<SMSResponse> {
  const appUrl = getAppUrl();
  
  const fallback = `${accepterName} has accepted your connection request on Check-In! You can now see each other's check-ins: ${appUrl}/feed`;
  const content = await getTemplateContent("CONNECTION_ACCEPTED", { accepterName, appUrl: `${appUrl}/feed` }, fallback);
  
  return sendSMS(mobile, content, "CONNECTION_ACCEPTED", accepterUserId);
}

export async function sendCareSMS(
  mobile: string,
  carerName: string,
  carerUserId?: string
): Promise<SMSResponse> {
  const fallback = `${carerName} cares about your recent check-in on Check-In. Someone is thinking of you!`;
  const content = await getTemplateContent("CARE", { carerName }, fallback);
  
  return sendSMS(mobile, content, "CARE", carerUserId);
}
