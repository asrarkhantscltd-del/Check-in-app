import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage, normalizeMobile, toE164 } from "./storage";
import { z } from "zod";
import { registrationSchema, loginSchema, checkInFormSchema, reminderUpdateSchema, alertSubscriptionCreateSchema, privacySettingsUpdateSchema, notificationRuleUpdateSchema, Community, type User, type Subscription } from "@shared/schema";
import { sendInviteSMS, sendVerificationSMS, sendTemporaryPasswordSMS, sendConnectionRequestSMS, sendSMS } from "./sms";
import { triggerRedAlert } from "./notifications";
import { runManualDailyReminders, runManualMissedCheckInAlerts } from "./scheduler";
import { previewDailyReminders, previewMissedCheckInAlerts } from "./notifications";
import { createToken, requireAuth } from "./auth";
import { requireAdmin, requireOrgManager } from "./middleware/roles";
import { randomBytes, randomInt } from "crypto";
// Password hashing lives in ./password so the admin bootstrap in storage.ts can
// share it rather than keeping a second, divergent copy.
import { hashPassword, verifyPassword, isHashed } from "./password";
import { estimateRevenue, formatPlanPrice, PLAN_ANNUAL_PENCE } from "./pricing";
import {
  toCsv,
  buildDatasetCsv,
  buildBackupArchive,
  exportTimestamp,
  isExportableDataset,
  EXPORTABLE_DATASETS,
} from "./export";
import { getUkTimeZoneAbbreviation, getUkTimeString, isUkSummerTime } from "./time";

function isMaintenanceMode(): boolean {
  return process.env.MAINTENANCE_MODE === "true";
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  app.get("/api/maintenance-status", (_req, res) => {
    res.json({ maintenance: isMaintenanceMode() });
  });

  app.use("/api", (req, res, next) => {
    if (!isMaintenanceMode()) return next();

    const allowedPaths = ["/health", "/maintenance-status", "/stripe/webhook", "/revenuecat/webhook"];
    const isAllowed = allowedPaths.some(path => req.path === path || req.path.startsWith(path + "/"));
    if (isAllowed) return next();

    return res.status(503).json({
      error: "Check-In is currently undergoing scheduled maintenance. Please try again shortly.",
      code: "MAINTENANCE_MODE"
    });
  });
  
  // Middleware to validate user still exists (for deleted user detection)
  app.use("/api", async (req, res, next) => {
    // Skip validation for public routes (auth, health, etc.)
    // Note: req.path excludes the mount point, so "/api/auth" becomes "/auth"
    const publicPaths = [
      "/health",
      "/auth",
      "/helplines",
      "/invites",
      "/signup",
      "/stripe/webhook",
      "/revenuecat/webhook",
    ];

    const isPublicPath = publicPaths.some(path => req.path === path || req.path.startsWith(path + "/"));

    if (req.userId && !isPublicPath) {
      const user = await storage.getUser(req.userId);
      if (!user) {
        return res.status(401).json({
          error: "User not found",
          code: "USER_DELETED"
        });
      }
    }

    next();
  });
  
  // Web purchasing is retired: subscriptions are sold only via in-app purchase
  // (RevenueCat) on iOS/Android. These legacy Stripe selling endpoints are
  // disabled. The Stripe webhook and read-only status endpoint stay live so
  // existing (grandfathered) Stripe subscribers keep working until they lapse.
  const RETIRED_BILLING_PATHS = new Set([
    "/stripe/create-checkout-session",
    "/billing/validate-discount",
    "/billing/sponsor/setup-session",
    "/billing/sponsor/has-payment-method",
    "/billing/self/checkout-session",
    "/signup/complete",
  ]);
  app.use("/api", (req, res, next) => {
    if (RETIRED_BILLING_PATHS.has(req.path)) {
      return res.status(410).json({
        error: "Subscriptions are now purchased in the Check-In mobile app.",
        code: "WEB_BILLING_RETIRED",
      });
    }
    next();
  });

  // Health check endpoint
  app.get("/api/health", async (_req, res) => {
    try {
      // Simple connectivity check — do not leak internal details
      await storage.getUserByUsername("__healthcheck__");
      res.json({ status: "ok" });
    } catch (error: any) {
      console.error("[HEALTH] Database error:", error);
      res.status(500).json({ status: "error" });
    }
  });
  
  // Auth routes
  
  // Username availability check
  app.get("/api/auth/username-availability", async (req, res) => {
    try {
      const username = (req.query.username as string || "").toLowerCase().replace(/[^a-z0-9_]/g, "");
      if (!username || username.length < 3) {
        return res.json({ available: false, suggestion: "" });
      }
      const result = await storage.checkUsernameAvailability(username);
      res.json(result);
    } catch (error) {
      console.error("[USERNAME-CHECK] Error:", error);
      res.status(500).json({ error: "Failed to check username availability" });
    }
  });

  // Check mobile availability
  app.get("/api/auth/check-mobile", async (req, res) => {
    try {
      const mobile = req.query.mobile as string;
      if (!mobile) {
        return res.json({ available: true });
      }
      const normalizedMobile = normalizeMobile(mobile);
      const existingUser = await storage.getUserByMobile(normalizedMobile);
      
      if (existingUser && existingUser.mobileVerified) {
        return res.json({ available: false, message: "This mobile number is already registered" });
      }
      res.json({ available: true });
    } catch (error) {
      console.error("[MOBILE-CHECK] Error:", error);
      res.status(500).json({ error: "Failed to check mobile availability" });
    }
  });
  
  // Legacy registration endpoint — rejected, use /api/auth/register/start
  app.post("/api/auth/register", (_req, res) => {
    return res.status(400).json({
      error: "Please use the new registration flow with mobile verification. Start at /register to create your account."
    });
  });

  // Step 1: Start registration - collect mobile and names, send OTP
  app.post("/api/auth/register/start", async (req, res) => {
    try {
      const { mobile, firstName, lastName } = req.body;
      
      // Validate required fields
      if (!mobile || !firstName || !lastName) {
        return res.status(400).json({ error: "Mobile, first name, and last name are required" });
      }
      
      const normalizedMobile = normalizeMobile(mobile);
      
      // Check if mobile already exists and is verified
      const existingUser = await storage.getUserByMobile(normalizedMobile);
      if (existingUser && existingUser.mobileVerified) {
        return res.status(400).json({ error: "Mobile number already registered" });
      }
      
      // An abandoned unverified account for this number is cleared out at the
      // END of registration, not here. Anyone can post this route, so deleting
      // on an unauthenticated request would let a stranger wipe someone's
      // account by typing their number into the signup form.

      // Delete any existing pending registration for this mobile
      const existingPending = await storage.getPendingRegistrationByMobile(normalizedMobile);
      if (existingPending) {
        await storage.deletePendingRegistration(existingPending.id);
      }
      
      // Generate 6-digit verification code
      const verificationCode = randomInt(100000, 999999).toString();
      const codeExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
      const registrationExpiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes
      
      // Create pending registration with partial data (no username/password yet)
      const pendingReg = await storage.createPendingRegistration({
        mobile: normalizedMobile,
        username: null, // Will be set in complete step
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        country: null, // Will be set in complete step
        password: null, // Will be set in complete step
        isAdultConfirmed: false,
        inviteId: req.body.inviteId || null,
        connectWithInviter: req.body.connectWithInviter !== false,
        verificationCode: verificationCode,
        codeExpiresAt: codeExpiresAt,
        maxAttempts: 5,
        expiresAt: registrationExpiresAt,
        mobileVerified: false,
      });
      
      // Send verification SMS
      const smsResult = await sendVerificationSMS(normalizedMobile, verificationCode);
      console.log(`[REGISTER-START] OTP sent to ${normalizedMobile}: success=${smsResult.success}`);
      
      res.status(200).json({
        pendingRegistrationId: pendingReg.id,
        mobile: normalizedMobile,
        smsSent: smsResult.success,
        message: smsResult.success 
          ? "Verification code sent to your mobile"
          : "Verification code could not be sent. Please try again."
      });
    } catch (error) {
      console.error("Register start error:", error);
      res.status(500).json({ error: "Failed to start registration" });
    }
  });

  // Step 2: Verify OTP - mark mobile as verified but don't create account yet
  app.post("/api/auth/register/verify-otp", async (req, res) => {
    try {
      const { pendingRegistrationId, code } = req.body;
      
      if (!pendingRegistrationId || !code) {
        return res.status(400).json({ error: "Registration ID and code are required" });
      }
      
      const pendingReg = await storage.getPendingRegistration(pendingRegistrationId);
      if (!pendingReg) {
        return res.status(404).json({ error: "Registration session not found or expired" });
      }
      
      // Check if registration expired
      if (new Date() > pendingReg.expiresAt) {
        await storage.deletePendingRegistration(pendingRegistrationId);
        return res.status(400).json({ error: "Registration session expired. Please start again." });
      }
      
      // Check max attempts
      if (pendingReg.attempts >= pendingReg.maxAttempts) {
        await storage.deletePendingRegistration(pendingRegistrationId);
        return res.status(400).json({ error: "Too many failed attempts. Please start again." });
      }
      
      // Check if code expired
      if (new Date() > pendingReg.codeExpiresAt) {
        return res.status(400).json({ error: "Code expired. Please request a new one." });
      }
      
      // Verify code
      if (pendingReg.verificationCode !== code) {
        await storage.incrementPendingRegistrationAttempts(pendingRegistrationId);
        const attemptsLeft = pendingReg.maxAttempts - pendingReg.attempts - 1;
        return res.status(400).json({ 
          error: `Invalid code. ${attemptsLeft} attempts remaining.` 
        });
      }
      
      // Code is valid - mark mobile as verified and clear the code to prevent replay
      await storage.updatePendingRegistration(pendingRegistrationId, {
        mobileVerified: true,
        verificationCode: "", // Clear code to prevent replay attacks
        attempts: 0, // Reset attempts
      });
      
      res.status(200).json({
        success: true,
        message: "Mobile verified successfully",
      });
    } catch (error) {
      console.error("Verify OTP error:", error);
      res.status(500).json({ error: "Failed to verify code" });
    }
  });

  // Step 3: Complete registration - create user account with all data
  app.post("/api/auth/register/complete", async (req, res) => {
    try {
      const { pendingRegistrationId, username, password, country, isAdultConfirmed, email, inviteCode, avatarUrl, connectWithInviter, inviteId } = req.body;
      
      if (!pendingRegistrationId || !username || !password || !country) {
        return res.status(400).json({ error: "All required fields must be provided" });
      }
      
      if (!isAdultConfirmed) {
        return res.status(400).json({ error: "You must confirm you are 18 or older" });
      }
      
      if (password.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters" });
      }
      
      const pendingReg = await storage.getPendingRegistration(pendingRegistrationId);
      if (!pendingReg) {
        return res.status(404).json({ error: "Registration session not found or expired" });
      }
      
      // Check if registration expired
      if (new Date() > pendingReg.expiresAt) {
        await storage.deletePendingRegistration(pendingRegistrationId);
        return res.status(400).json({ error: "Registration session expired. Please start again." });
      }
      
      // Check if mobile was verified
      if (!pendingReg.mobileVerified) {
        return res.status(400).json({ error: "Mobile number not verified. Please verify your mobile first." });
      }
      
      const normalizedUsername = username.toLowerCase();
      
      // Check if username already exists
      const existingUsername = await storage.getUserByUsername(normalizedUsername);
      if (existingUsername) {
        return res.status(400).json({ error: "Username already taken" });
      }
      
      // Hash password
      const hashedPassword = await hashPassword(password);

      // Now that the OTP proves this caller holds the number, clear out any
      // abandoned unverified account on it so the unique constraint on mobile
      // doesn't block the new one.
      const staleUser = await storage.getUserByMobile(pendingReg.mobile);
      if (staleUser) {
        if (staleUser.mobileVerified) {
          return res.status(400).json({ error: "Mobile number already registered" });
        }
        await storage.deleteUser(staleUser.id);
      }

      // Create the user account
      const user = await storage.createUser({
        username: normalizedUsername,
        firstName: pendingReg.firstName,
        lastName: pendingReg.lastName,
        mobile: pendingReg.mobile,
        mobileVerified: true,
        password: hashedPassword,
        country: country,
        isAdultConfirmed: true,
        email: email || null,
      }, avatarUrl || undefined);
      
      // Check if user is sponsored (family invite - someone else paying for them)
      let subscription = null;
      let hasSubscription = false;
      const finalInviteId = inviteId || pendingReg.inviteId;
      
      if (finalInviteId) {
        const invite = await storage.getPendingInvite(finalInviteId);
        // Use isFamilyInvite as primary trigger for family sponsorship
        if (invite?.isFamilyInvite && invite?.inviterUserId) {
          // Validate sponsor's subscription - must be FAMILY plan and ACTIVE/TRIALING
          const sponsorSubscription = await storage.getSubscriptionByUser(invite.inviterUserId);
          // The plan covers four people. This path had no cap at all, so a
          // payer could send any number of invites and cover everyone who
          // registered. Their own pending invite is excluded from the count,
          // since it is the slot they are about to take.
          const sponsorInvites = await storage.getPendingInvitesByInviter(invite.inviterUserId);
          const slotsTaken = sponsorInvites.filter(
            i => takesFamilySlot(i) && i.id !== invite.id
          ).length;
          if (slotsTaken >= FAMILY_PLAN_MAX_LINKED_USERS) {
            console.log(`[FAMILY] Invite ${invite.id} rejected: ${invite.inviterUserId}'s plan is full`);
            subscription = null;
            hasSubscription = false;
          } else if (sponsorSubscription &&
              sponsorSubscription.plan === "FAMILY" &&
              (sponsorSubscription.status === "ACTIVE" || sponsorSubscription.status === "TRIALING")) {
            // Family-sponsored user - mirror sponsor's subscription status
            // NOTE: Status is mirrored at registration time. For ongoing mirroring when
            // sponsor's subscription changes (cancellation/reactivation), implement a 
            // Stripe webhook handler or periodic sync job that cascades status changes
            // to all family members linked via subscription.payerId
            subscription = await storage.createSubscription(user.id, {
              sponsorId: invite.inviterUserId,
              plan: "FAMILY", // Family members use FAMILY plan
              status: sponsorSubscription.status // Mirror sponsor's status (ACTIVE or TRIALING)
            });
            hasSubscription = true;
            console.log(`[FAMILY] Created sponsored subscription for ${user.id}, sponsored by ${invite.inviterUserId}, status: ${sponsorSubscription.status}`);
          } else {
            // Sponsor's plan can't cover them. Leave them with no subscription
            // row, which reads as LIMITED everywhere, rather than writing an
            // INACTIVE row that nothing in the app knows how to interpret.
            // Their invite stays PENDING, so once the payer sorts their plan
            // out the invitee can accept it from /join-family.
            console.log(`[FAMILY] Sponsor ${invite.inviterUserId} has invalid subscription (plan: ${sponsorSubscription?.plan}, status: ${sponsorSubscription?.status})`);
          }
        } else if (invite?.willPayForInvitee && invite?.inviterUserId) {
          // Legacy sponsored invite (non-family)
          subscription = await storage.createSubscription(user.id);
          hasSubscription = true;
        }
      }
      
      // If not sponsored, user will be redirected to Stripe checkout
      // Subscription will be created via Stripe webhook after checkout
      
      // Handle invite connection and family invite processing
      const connectionsCreated: any[] = [];
      if (finalInviteId) {
        const invite = await storage.getPendingInvite(finalInviteId);
        if (invite && invite.inviterUserId) {
          // For family invites, always create connection and mark as joined (regardless of connectWithInviter)
          if (invite.isFamilyInvite) {
            // Check for existing connection to avoid duplicates
            const existingConnection = await storage.getConnectionBetweenUsers(invite.inviterUserId, user.id);
            if (!existingConnection) {
              const connection = await storage.createConnection({
                userAId: invite.inviterUserId,
                userBId: user.id,
                status: "ACCEPTED"
              });
              connectionsCreated.push(connection);
            }
            
            // Only consume the slot if the sponsorship was actually granted.
            // If the payer's plan was full or lapsed, the invite stays PENDING
            // so it can still be accepted later from /join-family.
            if (hasSubscription) {
              await storage.markFamilyInviteJoined(finalInviteId, user.id);
              console.log(`[FAMILY] Marked invite ${finalInviteId} as JOINED for user ${user.id}`);
            }
          } else {
            // For regular invites, ALWAYS create connection (default behavior for invite-based registration)
            // The user registered via an invite link, so connection is expected
            const shouldConnect = connectWithInviter ?? pendingReg.connectWithInviter ?? true;
            if (shouldConnect) {
              const existingConnection = await storage.getConnectionBetweenUsers(invite.inviterUserId, user.id);
              if (!existingConnection) {
                const connection = await storage.createConnection({
                  userAId: invite.inviterUserId,
                  userBId: user.id,
                  status: "ACCEPTED"
                });
                connectionsCreated.push(connection);
                console.log(`[INVITE] Created connection between inviter ${invite.inviterUserId} and new user ${user.id}`);
              }
            }
            
            // Always delete regular invite after use (regardless of connection choice)
            await storage.deletePendingInvite(finalInviteId);
            console.log(`[INVITE] Deleted invite ${finalInviteId} after user ${user.id} registered`);
          }
        }
      }

      // Anyone else who invited this number gets connected too. Only the invite
      // carried in the link was ever honoured, so if two people invited the same
      // person, the second one was silently dropped and never told: their invite
      // was hidden from their pending list the moment the invitee had an account.
      const wantsConnections = connectWithInviter ?? pendingReg.connectWithInviter ?? true;
      const otherInvites = wantsConnections
        ? (await storage.getPendingInvitesByMobile(pendingReg.mobile))
            .filter(inv => inv.id !== finalInviteId && inv.status === "PENDING" && !inv.isFamilyInvite)
        : [];
      for (const other of otherInvites) {
        const existing = await storage.getConnectionBetweenUsers(other.inviterUserId, user.id);
        if (!existing) {
          const connection = await storage.createConnection({
            userAId: other.inviterUserId,
            userBId: user.id,
            status: "ACCEPTED",
          });
          connectionsCreated.push(connection);
          console.log(`[INVITE] Connected ${other.inviterUserId} to new user ${user.id} from a second invite`);
        }
        await storage.deletePendingInvite(other.id);
      }

      // Delete pending registration
      await storage.deletePendingRegistration(pendingRegistrationId);
      
      // Issue JWT token
      const token = createToken(user.id);

      // Remove password from response
      const { password: _, ...safeUser } = user;

      res.status(201).json({
        user: safeUser,
        token,
        subscription,
        hasSubscription,
        connectionsCreated: connectionsCreated.length > 0 ? connectionsCreated : undefined,
      });
    } catch (error) {
      console.error("Complete registration error:", error);
      res.status(500).json({ error: "Failed to complete registration" });
    }
  });

  // Verify OTP and complete registration
  app.post("/api/auth/register/verify", async (req, res) => {
    try {
      const { pendingRegistrationId, code } = req.body;
      
      if (!pendingRegistrationId || !code) {
        return res.status(400).json({ error: "Registration ID and code are required" });
      }
      
      const pendingReg = await storage.getPendingRegistration(pendingRegistrationId);
      if (!pendingReg) {
        return res.status(404).json({ error: "Registration session not found or expired" });
      }
      
      // Check if registration expired
      if (new Date() > pendingReg.expiresAt) {
        await storage.deletePendingRegistration(pendingRegistrationId);
        return res.status(400).json({ error: "Registration session expired. Please start again." });
      }
      
      // Check max attempts
      if (pendingReg.attempts >= pendingReg.maxAttempts) {
        await storage.deletePendingRegistration(pendingRegistrationId);
        return res.status(400).json({ error: "Too many failed attempts. Please start again." });
      }
      
      // Check if code expired
      if (new Date() > pendingReg.codeExpiresAt) {
        return res.status(400).json({ error: "Code expired. Please request a new one." });
      }
      
      // Verify code
      if (pendingReg.verificationCode !== code) {
        await storage.incrementPendingRegistrationAttempts(pendingRegistrationId);
        const attemptsLeft = pendingReg.maxAttempts - pendingReg.attempts - 1;
        return res.status(400).json({ 
          error: `Invalid code. ${attemptsLeft} attempts remaining.` 
        });
      }
      
      // Code is valid - create the user account
      const avatarUrl = req.body.avatarUrl;
      
      // Validate required fields are present (may be null in new OTP-first flow)
      if (!pendingReg.username || !pendingReg.country || !pendingReg.password) {
        return res.status(400).json({ 
          error: "Registration incomplete. Please use the new registration flow." 
        });
      }
      
      // Check if registering with an organisation invite code
      let organisationId: string | undefined;
      if (pendingReg.inviteId) {
        const invite = await storage.getPendingInvite(pendingReg.inviteId);
        // Organisation handling would go here if needed
      }
      
      const user = await storage.createUser({
        username: pendingReg.username,
        firstName: pendingReg.firstName,
        lastName: pendingReg.lastName,
        mobile: pendingReg.mobile,
        isAdultConfirmed: pendingReg.isAdultConfirmed,
        country: pendingReg.country,
        password: pendingReg.password,
        role: "INDIVIDUAL",
        mobileVerified: true, // Already verified via OTP
        organisationId,
      }, avatarUrl);
      
      // No app-side trial: the only trial is the store's 7-day IAP intro offer,
      // which starts when the user subscribes. New users stay LIMITED (no
      // subscription row) until they buy in-app.
      const subscription = null;

      // Create default reminder preference
      await storage.upsertReminderPreference(user.id, true, "09:00");
      
      // Handle pending invites and connections
      const pendingInvites = await storage.getPendingInvitesByMobile(pendingReg.mobile);
      const connectionsCreated: string[] = [];
      
      if (pendingReg.connectWithInviter) {
        for (const invite of pendingInvites) {
          const existingConnection = await storage.getConnectionBetweenUsers(invite.inviterUserId, user.id);
          if (!existingConnection) {
            await storage.createConnection({
              userAId: invite.inviterUserId,
              userBId: user.id,
              status: "ACCEPTED",
            });
            
            try {
              await storage.createAlertSubscription({
                subscriberUserId: user.id,
                targetUserId: invite.inviterUserId,
                channel: "SMS",
                active: true,
              });
              await storage.createAlertSubscription({
                subscriberUserId: invite.inviterUserId,
                targetUserId: user.id,
                channel: "SMS",
                active: true,
              });
            } catch (subError) {
              console.log(`[ALERTS] Alert subscriptions may already exist`);
            }
            
            const inviter = await storage.getUser(invite.inviterUserId);
            if (inviter) {
              connectionsCreated.push(`${inviter.firstName} ${inviter.lastName}`);
            }
          }
        }
      }
      
      // Delete processed pending invites
      await storage.deletePendingInvitesByMobile(pendingReg.mobile);
      
      // Delete pending registration
      await storage.deletePendingRegistration(pendingRegistrationId);
      
      // Issue JWT token
      const token = createToken(user.id);

      const { password, ...safeUser } = user;

      res.status(201).json({
        user: safeUser,
        token,
        subscription,
        connectionsCreated: connectionsCreated.length > 0 ? connectionsCreated : undefined,
        verified: true,
      });
    } catch (error) {
      console.error("Register verify error:", error);
      res.status(500).json({ error: "Failed to complete registration" });
    }
  });

  // Resend OTP for pending registration
  app.post("/api/auth/register/resend", async (req, res) => {
    try {
      const { pendingRegistrationId } = req.body;
      
      if (!pendingRegistrationId) {
        return res.status(400).json({ error: "Registration ID is required" });
      }
      
      const pendingReg = await storage.getPendingRegistration(pendingRegistrationId);
      if (!pendingReg) {
        return res.status(404).json({ error: "Registration session not found or expired" });
      }
      
      // Check if registration expired
      if (new Date() > pendingReg.expiresAt) {
        await storage.deletePendingRegistration(pendingRegistrationId);
        return res.status(400).json({ error: "Registration session expired. Please start again." });
      }
      
      // Generate new code
      const newCode = randomInt(100000, 999999).toString();
      const codeExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
      
      await storage.updatePendingRegistrationCode(pendingRegistrationId, newCode, codeExpiresAt);
      
      // Send new SMS
      const smsResult = await sendVerificationSMS(pendingReg.mobile, newCode);
      console.log(`[REGISTER-RESEND] OTP resent: success=${smsResult.success}`);
      
      res.json({
        success: true,
        smsSent: smsResult.success,
        message: smsResult.success 
          ? "New verification code sent"
          : "Could not send code. Please try again."
      });
    } catch (error) {
      console.error("Register resend error:", error);
      res.status(500).json({ error: "Failed to resend code" });
    }
  });

  // Verification routes
  app.post("/api/auth/verify", async (req, res) => {
    try {
      const userId = req.userId;
      const { code } = req.body;
      
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      if (!code) {
        return res.status(400).json({ error: "Verification code is required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      const isValid = await storage.verifyCode(user.mobile, code);
      if (!isValid) {
        return res.status(400).json({ error: "Invalid or expired code" });
      }
      
      // Mark mobile as verified
      const updatedUser = await storage.setMobileVerified(userId);
      if (!updatedUser) {
        return res.status(500).json({ error: "Failed to verify mobile" });
      }
      
      const { password, ...safeUser } = updatedUser;
      res.json({ user: safeUser, verified: true });
    } catch (error) {
      console.error("Verification error:", error);
      res.status(500).json({ error: "Verification failed" });
    }
  });

  app.post("/api/auth/resend-code", async (req, res) => {
    try {
      const userId = req.userId;
      
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      if (user.mobileVerified) {
        return res.status(400).json({ error: "Mobile already verified" });
      }
      
      // Generate and send new verification code
      const verificationCode = await storage.createVerificationCode(user.mobile);
      // OTP code intentionally not logged for security
      
      const smsResult = await sendVerificationSMS(user.mobile, verificationCode);
      console.log(`[VERIFICATION] SMS result for ${user.mobile}:`, smsResult);
      
      if (!smsResult.success) {
        console.error(`[VERIFICATION] SMS failed for ${user.mobile}:`, smsResult.error);
      }
      
      res.json({ sent: true, smsSuccess: smsResult.success });
    } catch (error) {
      console.error("Resend code error:", error);
      res.status(500).json({ error: "Failed to resend code" });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      const data = loginSchema.parse(req.body);
      
      let user;
      const input = data.mobile.trim();
      
      // Check if input looks like a mobile number (starts with 0, +, or digits only)
      const isMobileNumber = /^[0-9+]/.test(input);
      
      if (isMobileNumber) {
        const normalizedMobile = normalizeMobile(input);
        user = await storage.getUserByMobile(normalizedMobile);
      } else {
        // Try to find by username
        user = await storage.getUserByUsername(input.toLowerCase());
      }
      
      if (!user) {
        return res.status(401).json({ error: "That mobile number or password isn't right. Please try again." });
      }
      
      // Check password - support both hashed (new) and plaintext (legacy) passwords
      let passwordValid = false;
      if (isHashed(user.password)) {
        // New hashed password format (salt:hash)
        passwordValid = await verifyPassword(data.password, user.password);
      } else {
        // Legacy plaintext password — verify then migrate to hashed
        passwordValid = user.password === data.password;
        if (passwordValid) {
          // Auto-migrate: hash the plaintext password on successful login
          const hashed = await hashPassword(data.password);
          await storage.updateUserPassword(user.id, hashed);
          console.log(`[AUTH] Migrated plaintext password to hashed for user ${user.id}`);
        }
      }

      if (!passwordValid) {
        return res.status(401).json({ error: "That mobile number or password isn't right. Please try again." });
      }

      // Issue JWT token
      const token = createToken(user.id);

      const { password, ...safeUser } = user;
      // Check if password reset is required (set when a temporary password was issued)
      const requirePasswordReset = user.requiresPasswordReset === true;

      // Check if user is a manager of any community OR an organisation manager
      const managedCommunities = await storage.getUserManagedCommunities(user.id);
      const isCommunityManager = managedCommunities.length > 0;
      const isOrgManager = user.role === "ORG_MANAGER";
      const isManager = isCommunityManager || isOrgManager;

      console.log(`[LOGIN] User ${user.id}: role=${user.role}, isManager=${isManager}`);

      res.json({ user: safeUser, token, requirePasswordReset, isManager });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0].message });
      }
      console.error("Login error:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  // Forgot password - sends temporary password via SMS
  app.post("/api/auth/forgot-password", async (req, res) => {
    try {
      const { mobile } = req.body;
      
      if (!mobile) {
        return res.status(400).json({ error: "Mobile number is required" });
      }
      
      const normalizedMobile = normalizeMobile(mobile);
      const user = await storage.getUserByMobile(normalizedMobile);
      
      if (!user) {
        // Don't reveal if user exists - just say sent
        return res.json({ sent: true });
      }
      
      // Generate temporary password (8 characters alphanumeric)
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let tempPassword = '';
      for (let i = 0; i < 8; i++) {
        tempPassword += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      
      // Send the text FIRST, and only replace their password if it actually
      // went out. This used to be the other way round, so a failed send still
      // changed their password to something they never received. Three failed
      // sends in a row meant three silent password changes and an account
      // nobody could get into, which is exactly what happened on 2026-07-21
      // when the SMS provider suspended the account.
      const smsResult = await sendTemporaryPasswordSMS(user.mobile, tempPassword);

      if (!smsResult.success) {
        console.error(`[AUTH] Temp password SMS failed for ${user.id}; password left unchanged`);
        return res.json({ sent: false, smsSuccess: false });
      }

      const hashedTempPassword = await hashPassword(tempPassword);
      await storage.setTempPassword(user.id, hashedTempPassword);

      res.json({ sent: true, smsSuccess: true });
    } catch (error) {
      console.error("Forgot password error:", error);
      res.status(500).json({ error: "Failed to send temporary password" });
    }
  });

  // Reset password - for users who logged in with temp password
  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const userId = req.userId;
      const { newPassword } = req.body;
      
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      if (!newPassword || newPassword.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      // Hash and reset the password, clear the requirePasswordReset flag
      const hashedNewPassword = await hashPassword(newPassword);
      const updatedUser = await storage.resetPassword(userId, hashedNewPassword);
      if (!updatedUser) {
        return res.status(500).json({ error: "Failed to reset password" });
      }
      
      const { password, ...safeUser } = updatedUser;
      res.json({ user: safeUser, success: true });
    } catch (error) {
      console.error("Reset password error:", error);
      res.status(500).json({ error: "Failed to reset password" });
    }
  });

  // Mark welcome as seen
  app.post("/api/user/welcome-seen", async (req, res) => {
    try {
      const userId = req.userId;
      console.log("[Welcome] Marking welcome as seen for user:", userId);
      
      if (!userId) {
        console.log("[Welcome] No user ID provided");
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const updatedUser = await storage.setHasSeenWelcome(userId);
      if (!updatedUser) {
        console.log("[Welcome] User not found:", userId);
        return res.status(404).json({ error: "User not found" });
      }
      
      console.log("[Welcome] Successfully marked welcome as seen for:", userId, "hasSeenWelcome:", updatedUser.hasSeenWelcome);
      const { password, ...safeUser } = updatedUser;
      res.json({ user: safeUser, success: true });
    } catch (error) {
      console.error("Mark welcome seen error:", error);
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  // Delete account - permanently removes user and all associated data
  app.delete("/api/account", async (req, res) => {
    try {
      const userId = req.userId;
      
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      // Cancel any active Stripe subscription before deleting the user
      const subscription = await storage.getSubscriptionByUser(userId);
      if (subscription?.stripeSubscriptionId) {
        try {
          const { cancelSubscription } = await import("./stripe");
          await cancelSubscription(subscription.stripeSubscriptionId);
          console.log(`[ACCOUNT] Cancelled Stripe subscription ${subscription.stripeSubscriptionId} for user ${userId}`);
        } catch (stripeError) {
          console.error(`[ACCOUNT] Failed to cancel Stripe subscription:`, stripeError);
          // Continue with deletion even if Stripe cancellation fails
        }
      }
      
      // Delete user and all associated data (cascading delete in storage)
      await storage.deleteUser(userId);
      
      res.json({ success: true, message: "Account deleted successfully" });
    } catch (error) {
      console.error("Delete account error:", error);
      res.status(500).json({ error: "Failed to delete account" });
    }
  });

  // Check-in routes
  app.get("/api/checkins/today", async (req, res) => {
    try {
      if (!req.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      const checkIn = await storage.getTodayCheckIn(req.userId);
      res.json(checkIn);
    } catch (error) {
      console.error("Get today check-in error:", error);
      res.status(500).json({ error: "Failed to get check-in" });
    }
  });

  app.post("/api/checkins", requireAuth, async (req, res) => {
    try {
      const data = checkInFormSchema.parse(req.body);
      const userId = req.userId!;
      
      // Allow multiple check-ins per day - each one is valid and shown in feed
      const checkIn = await storage.createCheckIn({
        userId,
        status: data.status,
        note: data.note,
        imageUrl: data.imageUrl,
        isAnonymous: false,
      });
      
      // If RED status, trigger the notification system to alert subscribers
      if (data.status === "RED") {
        const user = await storage.getUser(userId);
        if (user) {
          const result = await triggerRedAlert(user, checkIn);
          console.log(`[CHECK-IN] Red alert triggered: ${result.success ? 'sent' : 'failed'}`);
        }
      }
      
      // Cancel any pending missed check-in alerts for this user (they've checked in)
      await storage.cancelScheduledJobsForUser(userId, "MISSED_CHECKIN_CHECK");
      await storage.cancelNotificationEventsForUser(userId, "MISSED_CHECKIN");
      
      res.status(201).json(checkIn);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0].message });
      }
      console.error("Create check-in error:", error);
      res.status(500).json({ error: "Failed to create check-in" });
    }
  });

  // Check-in history for one user. You may read your own, or a connection's
  // from the point you connected onwards, matching /api/users/:userId/checkins.
  // Check-in notes and photos are the most sensitive data in the app, so this
  // must never answer an unauthenticated or unconnected caller.
  app.get("/api/checkins/:userId", requireAuth, async (req, res) => {
    try {
      const currentUserId = req.userId!;
      const targetUserId = req.params.userId;

      if (targetUserId === currentUserId) {
        return res.json(await storage.getCheckInsByUser(targetUserId));
      }

      const connection = await storage.getConnectionBetweenUsers(currentUserId, targetUserId);
      if (!connection || connection.status !== "ACCEPTED") {
        return res.status(403).json({ error: "You are not connected with this user" });
      }

      const checkIns = await storage.getCheckInsByUser(targetUserId);
      const connectionDate = new Date(connection.acceptedAt || connection.createdAt);
      res.json(checkIns.filter(ci => new Date(ci.createdAt) >= connectionDate));
    } catch (error) {
      console.error("Get check-ins error:", error);
      res.status(500).json({ error: "Failed to get check-ins" });
    }
  });

  // Care routes (likes for check-ins)
  app.post("/api/cares/:checkInId", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      
      const { checkInId } = req.params;
      
      // Verify the check-in exists
      const checkIn = await storage.getCheckIn(checkInId);
      if (!checkIn) {
        return res.status(404).json({ error: "Check-in not found" });
      }
      
      await storage.addCare(checkInId, userId);
      const careCount = await storage.getCareCount(checkInId);
      
      res.json({ success: true, careCount });
    } catch (error) {
      console.error("Add care error:", error);
      res.status(500).json({ error: "Failed to add care" });
    }
  });

  app.delete("/api/cares/:checkInId", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      
      const { checkInId } = req.params;
      
      await storage.removeCare(checkInId, userId);
      const careCount = await storage.getCareCount(checkInId);
      
      res.json({ success: true, careCount });
    } catch (error) {
      console.error("Remove care error:", error);
      res.status(500).json({ error: "Failed to remove care" });
    }
  });

  app.get("/api/cares/:checkInId", async (req, res) => {
    try {
      const userId = req.userId;
      const { checkInId } = req.params;
      
      const careCount = await storage.getCareCount(checkInId);
      const hasCared = userId ? await storage.hasCared(checkInId, userId) : false;
      
      // Get the list of carers with their names (batch lookup)
      const caresData = await storage.getCaresForCheckIn(checkInId);
      const carerUserIds = caresData.map(c => c.userId);
      const carerUsers = await storage.getUsersByIds(carerUserIds);
      const userMap = new Map(carerUsers.map(u => [u.id, u]));

      const carers = caresData
        .map(care => {
          const u = userMap.get(care.userId);
          return u ? { id: u.id, firstName: u.firstName, lastName: u.lastName } : null;
        })
        .filter(c => c !== null);

      res.json({ careCount, hasCared, carers });
    } catch (error) {
      console.error("Get cares error:", error);
      res.status(500).json({ error: "Failed to get cares" });
    }
  });

  // Feed routes
  app.get("/api/feed", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const feed = await storage.getFeedForUser(userId);
      
      // Remove passwords from user objects
      const safeFeed = feed.map(item => {
        const { password, ...safeUser } = item.user;
        return {
          ...item,
          user: safeUser
        };
      });
      
      res.json(safeFeed);
    } catch (error) {
      console.error("Get feed error:", error);
      res.status(500).json({ error: "Failed to get feed" });
    }
  });

  // Get check-ins for a specific user (must be a connection)
  app.get("/api/users/:userId/checkins", requireAuth, async (req, res) => {
    try {
      const currentUserId = req.userId!;
      const targetUserId = req.params.userId;
      
      // Check if users are connected
      const connection = await storage.getConnectionBetweenUsers(currentUserId, targetUserId);
      if (!connection || connection.status !== "ACCEPTED") {
        return res.status(403).json({ error: "You are not connected with this user" });
      }
      
      // Get check-ins for the target user
      const checkIns = await storage.getCheckInsByUser(targetUserId);
      
      // Filter to only include check-ins after the connection was established
      const connectionDate = new Date(connection.acceptedAt || connection.createdAt);
      const filteredCheckIns = checkIns.filter(ci => new Date(ci.createdAt) >= connectionDate);
      
      // Return simplified check-in data
      const result = filteredCheckIns.map(ci => ({
        id: ci.id,
        status: ci.status,
        note: ci.note,
        imageUrl: ci.imageUrl,
        createdAt: ci.createdAt,
      }));
      
      res.json(result);
    } catch (error) {
      console.error("Get user check-ins error:", error);
      res.status(500).json({ error: "Failed to get check-ins" });
    }
  });

  // Connections routes
  app.get("/api/connections", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const connections = await storage.getConnectionsByUser(userId);
      
      // Deduplicate by connected user ID (keep oldest connection)
      const seenUserIds = new Set<string>();
      const uniqueConnections = connections.filter(conn => {
        const connectedUserId = conn.userAId === userId ? conn.userBId : conn.userAId;
        if (seenUserIds.has(connectedUserId)) {
          return false;
        }
        seenUserIds.add(connectedUserId);
        return true;
      });
      
      const connectionsWithUsers = await Promise.all(
        uniqueConnections.map(async (conn) => {
          const connectedUserId = conn.userAId === userId ? conn.userBId : conn.userAId;
          const connectedUser = await storage.getUser(connectedUserId);
          return {
            ...conn,
            connectedUser: connectedUser ? {
              id: connectedUser.id,
              username: connectedUser.username,
              firstName: connectedUser.firstName,
              lastName: connectedUser.lastName,
              avatarUrl: connectedUser.avatarUrl,
            } : null,
          };
        })
      );
      
      res.json(connectionsWithUsers);
    } catch (error) {
      console.error("Get connections error:", error);
      res.status(500).json({ error: "Failed to get connections" });
    }
  });

  app.get("/api/connections/pending", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      
      const pendingConnections = await storage.getPendingConnectionRequests(userId);
      
      const connectionsWithUsers = await Promise.all(
        pendingConnections.map(async (conn) => {
          const requesterUser = await storage.getUser(conn.userAId);
          return {
            ...conn,
            requesterUser: requesterUser ? {
              id: requesterUser.id,
              username: requesterUser.username,
              firstName: requesterUser.firstName,
              lastName: requesterUser.lastName,
              avatarUrl: requesterUser.avatarUrl,
            } : null,
          };
        })
      );
      
      res.json(connectionsWithUsers);
    } catch (error) {
      console.error("Get pending connections error:", error);
      res.status(500).json({ error: "Failed to get pending connections" });
    }
  });

  app.get("/api/connections/sent", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      
      const sentConnections = await storage.getSentConnectionRequests(userId);
      
      const connectionsWithUsers = await Promise.all(
        sentConnections.map(async (conn) => {
          const targetUser = await storage.getUser(conn.userBId);
          return {
            ...conn,
            targetUser: targetUser ? {
              id: targetUser.id,
              username: targetUser.username,
              firstName: targetUser.firstName,
              lastName: targetUser.lastName,
              avatarUrl: targetUser.avatarUrl,
            } : null,
          };
        })
      );
      
      res.json(connectionsWithUsers);
    } catch (error) {
      console.error("Get sent connections error:", error);
      res.status(500).json({ error: "Failed to get sent connections" });
    }
  });

  // Accept an ordinary invite when you already have an account. The invite link
  // only ever led to registration, so anyone who had signed up in the meantime
  // was told their number was already registered and sent to log in, which
  // dropped the invite entirely: no connection, and the inviter never knew.
  app.post("/api/invites/:id/accept", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const invite = await storage.getPendingInvite(req.params.id);

      if (!invite) {
        return res.status(404).json({ error: "Invite not found" });
      }
      if (invite.isFamilyInvite) {
        // Family invites carry a subscription with them, so they go through
        // their own endpoint.
        return res.status(400).json({
          error: "This is a family plan invite.",
          code: "IS_FAMILY_INVITE",
        });
      }
      if (invite.status !== "PENDING") {
        return res.status(410).json({ error: "This invite has already been used." });
      }
      if (invite.expiresAt && new Date(invite.expiresAt) < new Date()) {
        await storage.updatePendingInviteStatus(invite.id, "EXPIRED");
        return res.status(410).json({ error: "This invite has expired. Please ask for a new one." });
      }
      if (invite.inviterUserId === userId) {
        return res.status(400).json({ error: "You can't accept your own invite" });
      }

      const user = await storage.getUser(userId);
      const inviteE164 = invite.targetMobileE164 || toE164(invite.inviteeMobile);
      if (!user || !inviteE164 || toE164(user.mobile) !== inviteE164) {
        return res.status(403).json({
          error: "This invite was sent to a different phone number.",
          code: "WRONG_ACCOUNT",
        });
      }

      const existing = await storage.getConnectionBetweenUsers(invite.inviterUserId, userId);
      if (!existing) {
        await storage.createConnection({
          userAId: invite.inviterUserId,
          userBId: userId,
          status: "ACCEPTED",
        });

        // Same bidirectional alert setup as accepting a connection request.
        try {
          await storage.createAlertSubscription({
            subscriberUserId: userId,
            targetUserId: invite.inviterUserId,
            channel: "SMS",
            active: true,
          });
          await storage.createAlertSubscription({
            subscriberUserId: invite.inviterUserId,
            targetUserId: userId,
            channel: "SMS",
            active: true,
          });
        } catch (subError) {
          console.log("[ALERTS] Alert subscriptions may already exist");
        }
      } else if (existing.status !== "ACCEPTED") {
        await storage.updateConnectionStatus(existing.id, "ACCEPTED");
      }

      await storage.deletePendingInvite(invite.id);
      const inviter = await storage.getUser(invite.inviterUserId);
      console.log(`[INVITE] ${userId} accepted invite ${invite.id} from ${invite.inviterUserId}`);

      res.json({
        success: true,
        inviterName: inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : null,
      });
    } catch (error) {
      console.error("Accept invite error:", error);
      res.status(500).json({ error: "Failed to accept the invite" });
    }
  });

  app.post("/api/connections/:id/accept", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      
      const connection = await storage.getConnection(req.params.id);
      if (!connection) {
        return res.status(404).json({ error: "Connection not found" });
      }
      
      if (connection.userBId !== userId) {
        return res.status(403).json({ error: "Not authorized to accept this connection" });
      }
      
      const updated = await storage.updateConnectionStatus(req.params.id, "ACCEPTED");
      
      // Create bidirectional alert subscriptions (default to enabled)
      try {
        await storage.createAlertSubscription({
          subscriberUserId: userId,
          targetUserId: connection.userAId,
          channel: "SMS",
          active: true,
        });
        await storage.createAlertSubscription({
          subscriberUserId: connection.userAId,
          targetUserId: userId,
          channel: "SMS",
          active: true,
        });
        console.log(`[ALERTS] Created bidirectional alert subscriptions for connection ${req.params.id}`);
      } catch (subError) {
        console.log(`[ALERTS] Alert subscriptions may already exist for connection ${req.params.id}`);
      }
      
      // Create in-app activity event for the inviter's feed (no SMS)
      const accepter = await storage.getUser(userId);
      const inviter = await storage.getUser(connection.userAId);
      if (inviter && accepter) {
        const accepterName = `${accepter.firstName} ${accepter.lastName}`.trim() || accepter.username;
        console.log(`Connection accepted: ${accepterName} accepted ${inviter.firstName}'s request.`);
        
        // Create activity event for the inviter's feed
        await storage.createActivityEvent({
          type: "CONNECTION_ACCEPTED",
          actorUserId: userId,
          targetUserId: inviter.id,
          message: `${accepterName} has joined Check-In and connected with you!`,
        });
      }
      
      res.json(updated);
    } catch (error) {
      console.error("Accept connection error:", error);
      res.status(500).json({ error: "Failed to accept connection" });
    }
  });

  app.post("/api/connections/:id/decline", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      
      const connection = await storage.getConnection(req.params.id);
      if (!connection) {
        return res.status(404).json({ error: "Connection not found" });
      }
      
      if (connection.userBId !== userId) {
        return res.status(403).json({ error: "Not authorized to decline this connection" });
      }
      
      await storage.deleteConnection(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Decline connection error:", error);
      res.status(500).json({ error: "Failed to decline connection" });
    }
  });

  app.post("/api/connections/:id/resend", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      
      const connection = await storage.getConnection(req.params.id);
      if (!connection) {
        return res.status(404).json({ error: "Connection not found" });
      }
      
      // Only the requester (userA) can resend
      if (connection.userAId !== userId) {
        return res.status(403).json({ error: "Not authorized to resend this request" });
      }
      
      // Only resend for pending connections
      if (connection.status !== "PENDING") {
        return res.status(400).json({ error: "Connection is not pending" });
      }
      
      // Get the target user to send SMS
      const targetUser = await storage.getUser(connection.userBId);
      const inviter = await storage.getUser(userId);
      
      if (!targetUser || !inviter) {
        return res.status(404).json({ error: "User not found" });
      }
      
      const inviterName = `${inviter.firstName} ${inviter.lastName}`.trim() || inviter.username;
      const smsResult = await sendConnectionRequestSMS(targetUser.mobile, inviterName);
      
      console.log(`Connection request reminder sent to ${targetUser.firstName} from ${inviterName}. SMS sent: ${smsResult.success}`);
      
      res.json({ 
        success: true, 
        message: `Reminder sent to ${targetUser.firstName}`,
        smsSent: smsResult.success
      });
    } catch (error) {
      console.error("Resend connection request error:", error);
      res.status(500).json({ error: "Failed to resend connection request" });
    }
  });

  app.delete("/api/connections/:id", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      
      const connection = await storage.getConnection(req.params.id);
      if (!connection) {
        return res.status(404).json({ error: "Connection not found" });
      }
      
      if (connection.userAId !== userId && connection.userBId !== userId) {
        return res.status(403).json({ error: "Not authorized to remove this connection" });
      }
      
      await storage.deleteConnection(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete connection error:", error);
      res.status(500).json({ error: "Failed to delete connection" });
    }
  });

  // Alert subscriptions routes
  app.get("/api/alert-subscriptions", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      const subscriptions = await storage.getAlertSubscriptionsBySubscriber(userId);
      res.json(subscriptions);
    } catch (error) {
      console.error("Get alert subscriptions error:", error);
      res.status(500).json({ error: "Failed to get alert subscriptions" });
    }
  });

  app.post("/api/alert-subscriptions", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      
      const { targetUserId } = req.body;
      if (!targetUserId) {
        return res.status(400).json({ error: "Target user ID is required" });
      }
      
      const subscription = await storage.createAlertSubscription({
        subscriberUserId: userId,
        targetUserId: String(targetUserId),
      });
      res.status(201).json(subscription);
    } catch (error) {
      console.error("Create alert subscription error:", error);
      res.status(500).json({ error: "Failed to create alert subscription" });
    }
  });

  app.delete("/api/alert-subscriptions/:targetUserId", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      
      // Set subscription to inactive instead of deleting
      const subscription = await storage.setAlertSubscriptionActive(userId, req.params.targetUserId, false);
      res.json({ success: true, subscription });
    } catch (error) {
      console.error("Delete alert subscription error:", error);
      res.status(500).json({ error: "Failed to delete alert subscription" });
    }
  });

  // Communities routes
  app.get("/api/communities", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      
      // Get communities the user is a member of
      const communities = await storage.getUserMemberCommunities(userId);
      
      // Also check if user belongs to an organisation and include it
      const user = await storage.getUser(userId);
      if (user?.organisationId) {
        const org = await storage.getOrganisation(user.organisationId);
        if (org) {
          // Get member count for the organisation
          const orgMembers = await storage.getOrganisationMembers(org.id);
          // Add org as a "community" entry if not already in list
          const orgAsCommunity = {
            id: org.id,
            name: org.name,
            description: null,
            organisationId: org.id,
            inviteCode: org.inviteCode,
            inviteLinkToken: null,
            visibilityMode: "ADMIN_ONLY",
            isActive: true,
            createdAt: org.createdAt,
            memberCount: orgMembers.length,
            role: user.role === "ORG_MANAGER" ? "MANAGER" : "MEMBER",
            isOrganisation: true
          };
          // Only add if not already present
          if (!communities.find(c => c.id === org.id)) {
            communities.unshift(orgAsCommunity as any);
          }
        }
      }
      
      res.json(communities);
    } catch (error) {
      console.error("Get communities error:", error);
      res.status(500).json({ error: "Failed to get communities" });
    }
  });

  // Get communities where user is a manager
  app.get("/api/communities/managed", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      const managedCommunities = await storage.getUserManagedCommunities(userId);
      res.json(managedCommunities);
    } catch (error) {
      console.error("Get managed communities error:", error);
      res.status(500).json({ error: "Failed to get managed communities" });
    }
  });

  // Join community via invite code (checks both communities and organisations)
  app.post("/api/communities/join", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { inviteCode } = req.body;
      if (!inviteCode || typeof inviteCode !== "string") {
        return res.status(400).json({ error: "Invite code is required" });
      }

      // First try to find a community with this invite code
      const community = await storage.getCommunityByInviteCode(inviteCode);
      if (community) {
        const alreadyMember = await storage.isUserInCommunity(userId, community.id);
        if (alreadyMember) {
          return res.status(400).json({ error: "You're already a member of this community" });
        }

        try {
          await storage.joinCommunity(userId, community.id);
        } catch (joinError) {
          if (joinError instanceof Error && joinError.message === "REMOVED_FROM_COMMUNITY") {
            return res.status(403).json({
              error: "You've been removed from this community. Ask a manager to add you back.",
              code: "REMOVED_FROM_COMMUNITY",
            });
          }
          throw joinError;
        }

        const updatedCommunities = await storage.getUserMemberCommunities(userId);
        return res.status(201).json({ 
          success: true, 
          message: `You've joined ${community.name}`,
          community,
          communities: updatedCommunities,
          visibilityMode: community.visibilityMode,
          visibilityExplanation: community.visibilityMode === "ALL_SEE_ALL" 
            ? "Your check-ins are visible to all members of this community"
            : "Your check-ins are only visible to community managers"
        });
      }

      // If no community found, try organisation invite code
      const organisation = await storage.getOrganisationByInviteCode(inviteCode);
      if (organisation) {
        const user = await storage.getUser(userId);
        if (user?.organisationId === organisation.id) {
          return res.status(400).json({ error: "You're already a member of this community" });
        }

        await storage.addUserToOrganisation(userId, organisation.id);
        
        return res.status(201).json({ 
          success: true, 
          message: `You've joined ${organisation.name}`,
          organisation,
          visibilityMode: "ADMIN_ONLY",
          visibilityExplanation: "Your check-ins are visible to community managers"
        });
      }

      return res.status(404).json({ error: "Invalid invite code. Please check and try again." });
    } catch (error) {
      console.error("Join community error:", error);
      res.status(500).json({ error: "Failed to join community" });
    }
  });

  // Join community via invite link token
  app.get("/api/communities/join/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const community = await storage.getCommunityByLinkToken(token);
      
      if (!community || !community.isActive) {
        return res.status(404).json({ error: "Invalid or expired invite link" });
      }
      
      res.json({
        community: {
          id: community.id,
          name: community.name,
          description: community.description,
          visibilityMode: community.visibilityMode,
          visibilityExplanation: community.visibilityMode === "ALL_SEE_ALL" 
            ? "Your check-ins will be visible to all members of this community"
            : "Your check-ins will only be visible to community managers"
        }
      });
    } catch (error) {
      console.error("Get community by link token error:", error);
      res.status(500).json({ error: "Failed to get community info" });
    }
  });

  // Get community details
  app.get("/api/communities/:id", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { id } = req.params;
      const community = await storage.getCommunity(id);
      
      // If not found as community, check if it's an organisation
      if (!community) {
        const org = await storage.getOrganisation(id);
        if (org) {
          // Check if user is a member of this organisation
          const user = await storage.getUser(userId);
          if (!user || user.organisationId !== id) {
            return res.status(403).json({ error: "You are not a member of this organisation" });
          }
          
          const orgMembers = await storage.getOrganisationMembers(id);
          return res.json({
            id: org.id,
            name: org.name,
            description: null,
            organisationId: org.id,
            inviteCode: org.inviteCode,
            inviteLinkToken: null,
            visibilityMode: "ADMIN_ONLY",
            isActive: true,
            createdAt: org.createdAt,
            memberCount: orgMembers.length,
            role: user.role === "ORG_MANAGER" ? "MANAGER" : "MEMBER",
            isOrganisation: true,
            visibilityExplanation: "Only managers can see members' check-ins"
          });
        }
        return res.status(404).json({ error: "Community not found" });
      }

      const membership = await storage.getCommunityMembership(userId, id);
      if (!membership) {
        return res.status(403).json({ error: "You are not a member of this community" });
      }

      const members = await storage.getCommunityMembers(id);
      
      res.json({
        ...community,
        memberCount: members.length,
        role: membership.role,
        visibilityExplanation: community.visibilityMode === "ALL_SEE_ALL" 
          ? "All members can see each other's check-ins"
          : "Only managers can see members' check-ins"
      });
    } catch (error) {
      console.error("Get community error:", error);
      res.status(500).json({ error: "Failed to get community" });
    }
  });

  // Get community feed
  app.get("/api/communities/:id/feed", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { id } = req.params;
      
      // Check if user is a member (community or organisation)
      const membership = await storage.getCommunityMembership(userId, id);
      if (!membership) {
        // Check if it's an organisation
        const user = await storage.getUser(userId);
        if (!user || user.organisationId !== id) {
          return res.status(403).json({ error: "You are not a member of this community" });
        }
        // User is in the organisation - get organisation feed. A manager sees
        // other people's rows here, so those are stripped to status only.
        const orgFeed = await storage.getOrganisationFeed(id, userId);
        const enrichedFeed = await Promise.all(orgFeed.map(async (checkIn) => {
          const checkInUser = await storage.getUser(checkIn.userId);
          const visible = checkIn.userId === userId ? checkIn : forOrgManager(checkIn);
          return {
            ...visible,
            userName: checkInUser ? `${checkInUser.firstName} ${checkInUser.lastName}` : "Unknown",
            userAvatar: checkInUser?.avatarUrl || null,
          };
        }));
        return res.json(enrichedFeed);
      }

      const feed = await storage.getCommunityFeed(id, userId);
      
      // Enrich with user info
      const enrichedFeed = await Promise.all(feed.map(async (checkIn) => {
        const user = await storage.getUser(checkIn.userId);
        return {
          ...checkIn,
          userName: user ? `${user.firstName} ${user.lastName}` : "Unknown",
          userAvatar: user?.avatarUrl || null,
        };
      }));
      
      res.json(enrichedFeed);
    } catch (error) {
      console.error("Get community feed error:", error);
      res.status(500).json({ error: "Failed to get community feed" });
    }
  });

  // Get community members
  app.get("/api/communities/:id/members", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { id } = req.params;
      const community = await storage.getCommunity(id);
      
      // If not found as community, check if it's an organisation
      if (!community) {
        const org = await storage.getOrganisation(id);
        if (org) {
          const user = await storage.getUser(userId);
          if (!user || user.organisationId !== id) {
            return res.status(403).json({ error: "You are not a member of this organisation" });
          }
          
          // Organisations use ADMIN_ONLY visibility - non-managers see empty list
          if (user.role !== "ORG_MANAGER") {
            return res.json([]);
          }
          
          const orgMembers = await storage.getOrganisationMembers(id);
          const safeMembers = orgMembers.map(m => ({
            id: m.id,
            firstName: m.firstName,
            lastName: m.lastName,
            avatarUrl: m.avatarUrl,
            role: m.role === "ORG_MANAGER" ? "MANAGER" : "MEMBER",
            joinedAt: m.createdAt,
          }));
          return res.json(safeMembers);
        }
        return res.status(404).json({ error: "Community not found" });
      }

      const membership = await storage.getCommunityMembership(userId, id);
      if (!membership) {
        return res.status(403).json({ error: "You are not a member of this community" });
      }

      // If visibility mode is ADMIN_ONLY and user is not a manager, return limited info
      if (community.visibilityMode === "ADMIN_ONLY" && membership.role !== "MANAGER") {
        return res.json([]);
      }

      const members = await storage.getCommunityMembers(id);
      
      const safeMembers = members.map(m => ({
        id: m.user.id,
        firstName: m.user.firstName,
        lastName: m.user.lastName,
        avatarUrl: m.user.avatarUrl,
        role: m.role,
        joinedAt: m.createdAt,
      }));
      
      res.json(safeMembers);
    } catch (error) {
      console.error("Get community members error:", error);
      res.status(500).json({ error: "Failed to get community members" });
    }
  });

  // Create community check-in
  app.post("/api/communities/:id/checkins", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { id } = req.params;
      const { status, note, imageUrl } = req.body;

      if (!status || !["GREEN", "AMBER", "RED"].includes(status)) {
        return res.status(400).json({ error: "Valid status (GREEN, AMBER, RED) is required" });
      }

      const membership = await storage.getCommunityMembership(userId, id);
      if (!membership) {
        return res.status(403).json({ error: "You are not a member of this community" });
      }

      const checkIn = await storage.createCheckIn({
        userId,
        communityId: id,
        status,
        note: note || null,
        imageUrl: imageUrl || null,
        isAnonymous: false,
      });

      // A check-in is a check-in wherever it was made. This path did neither of
      // these, so pressing the red button inside a community alerted nobody and
      // still left the person marked as having missed their check-in.
      if (status === "RED") {
        const user = await storage.getUser(userId);
        if (user) {
          const result = await triggerRedAlert(user, checkIn);
          console.log(`[CHECK-IN] Red alert triggered from community ${id}: ${result.success ? "sent" : "failed"}`);
        }
      }

      await storage.cancelScheduledJobsForUser(userId, "MISSED_CHECKIN_CHECK");
      await storage.cancelNotificationEventsForUser(userId, "MISSED_CHECKIN");

      res.status(201).json(checkIn);
    } catch (error) {
      console.error("Create community check-in error:", error);
      res.status(500).json({ error: "Failed to create check-in" });
    }
  });

  // Rotate community invite (manager only)
  app.post("/api/communities/:id/rotate-invite", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { id } = req.params;
      const membership = await storage.getCommunityMembership(userId, id);
      if (!membership || membership.role !== "MANAGER") {
        return res.status(403).json({ error: "Manager access required" });
      }

      const community = await storage.rotateCommunityInvite(id);
      res.json({ 
        success: true, 
        inviteCode: community?.inviteCode,
        inviteLinkToken: community?.inviteLinkToken
      });
    } catch (error) {
      console.error("Rotate invite error:", error);
      res.status(500).json({ error: "Failed to rotate invite" });
    }
  });

  // Remove community member (manager only)
  app.delete("/api/communities/:id/members/:memberId", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { id, memberId } = req.params;
      const membership = await storage.getCommunityMembership(userId, id);
      if (!membership || membership.role !== "MANAGER") {
        return res.status(403).json({ error: "Manager access required" });
      }

      // Cannot remove yourself
      if (memberId === userId) {
        return res.status(400).json({ error: "You cannot remove yourself" });
      }

      await storage.removeCommunityMember(id, memberId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Remove member error:", error);
      res.status(500).json({ error: "Failed to remove member" });
    }
  });

  // Leave community
  app.post("/api/communities/:id/leave", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { id } = req.params;
      const membership = await storage.getCommunityMembership(userId, id);
      if (!membership) {
        return res.status(400).json({ error: "You are not a member of this community" });
      }

      await storage.leaveCommunity(id, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Leave community error:", error);
      res.status(500).json({ error: "Failed to leave community" });
    }
  });

  // Invite routes
  app.post("/api/invites", requireAuth, async (req, res) => {
    try {
      const { name, mobile, willPay, plan, sponsorConsent } = req.body;
      const userId = req.userId!;
      
      if (!name || !mobile) {
        return res.status(400).json({ error: "Name and mobile are required" });
      }
      
      // If willPay is true, check that sponsor has given consent and has payment method
      if (willPay && !sponsorConsent) {
        return res.status(400).json({ error: "Sponsor consent required to pay for invitee" });
      }
      
      // If willPay is true, verify sponsor has a payment method on file (backend enforcement)
      if (willPay) {
        const sponsor = await storage.getUser(userId);
        if (!sponsor?.stripeCustomerId) {
          return res.status(400).json({ error: "You must add a payment method before sponsoring someone" });
        }
        // Dynamically import stripe to check payment method
        const { hasPaymentMethod } = await import("./stripe");
        const hasPM = await hasPaymentMethod(sponsor.stripeCustomerId);
        if (!hasPM) {
          return res.status(400).json({ error: "You must add a payment method before sponsoring someone" });
        }
      }
      
      const normalizedMobile = normalizeMobile(mobile);
      
      // Check if user is trying to invite themselves
      const inviter = await storage.getUser(userId);
      if (inviter && normalizeMobile(inviter.mobile) === normalizedMobile) {
        return res.status(400).json({ error: "You cannot invite yourself" });
      }
      
      // Check if connection already exists with an existing user
      const existingUser = await storage.getUserByMobile(normalizedMobile);
      if (existingUser) {
        const existingConnection = await storage.getConnectionBetweenUsers(userId, existingUser.id);
        if (existingConnection) {
          if (existingConnection.status === "PENDING") {
            // Resend the SMS reminder for pending connections
            const inviter = await storage.getUser(userId);
            const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : "Someone";
            const smsResult = await sendConnectionRequestSMS(existingUser.mobile, inviterFullName);
            
            console.log(`Reminder SMS sent to ${existingUser.firstName} for pending connection from ${userId}. SMS sent: ${smsResult.success}`);
            
            return res.status(200).json({ 
              connection: existingConnection,
              matched: false,
              reminderSent: true,
              matchedUser: {
                firstName: existingUser.firstName,
                lastName: existingUser.lastName
              },
              smsSent: smsResult.success,
              message: `Reminder sent to ${existingUser.firstName}` 
            });
          }
          return res.status(400).json({ error: "Connection already exists" });
        }
        
        // Create connection with existing user as PENDING so they can accept/decline
        const connection = await storage.createConnection({
          userAId: userId,
          userBId: existingUser.id,
          status: "PENDING",
        });
        
        // Send SMS to notify existing user of connection request
        const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}` : "Someone";
        const smsResult = await sendConnectionRequestSMS(existingUser.mobile, inviterFullName);
        
        console.log(`Connection request sent to existing user ${existingUser.id} from ${userId}. SMS sent: ${smsResult.success}`);
        
        return res.status(201).json({ 
          connection, 
          matched: false,
          pendingApproval: true,
          matchedUser: {
            firstName: existingUser.firstName,
            lastName: existingUser.lastName
          },
          smsSent: smsResult.success,
          message: `Connection request sent to ${existingUser.firstName} ${existingUser.lastName}. They will be notified to accept.` 
        });
      }
      
      // Block only on an invite that is still live. Matching every row meant a
      // stale EXPIRED invite, or a family invite ended when a member was
      // removed, permanently blocked ever inviting that person again.
      const existingPendingInvites = await storage.getPendingInvitesByInviter(userId);
      const alreadyInvited = existingPendingInvites.find(
        invite =>
          invite.status === "PENDING" &&
          normalizeMobile(invite.inviteeMobile) === normalizedMobile
      );

      if (alreadyInvited) {
        return res.status(400).json({ error: "Already invited this person" });
      }
      
      // Create pending invite for user who hasn't registered yet
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 14); // 14 day expiry
      
      const pendingInvite = await storage.createPendingInvite({
        inviterUserId: userId,
        inviteeName: name,
        inviteeMobile: normalizedMobile,
        targetMobileE164: toE164(mobile), // Store in E.164 format (+447XXXXXXXXX)
        willPayForInvitee: willPay || false,
        expiresAt,
        status: "PENDING",
      });
      
      // If sponsor agreed to pay, create sponsorship commitment
      let sponsorshipCommitment = null;
      if (willPay && sponsorConsent) {
        const selectedPlan = (plan === "MONTHLY_2" || plan === "ANNUAL_20") ? plan : "ANNUAL_20";
        sponsorshipCommitment = await storage.createSponsorshipCommitment({
          inviteId: pendingInvite.id,
          sponsorUserId: userId,
          plan: selectedPlan,
          trialDays: 7,
          sponsorConsentAt: new Date(),
          sponsorConsentVersion: "v1.0",
          status: "ACTIVE",
        });
        console.log(`Created sponsorship commitment for invite ${pendingInvite.id} from sponsor ${userId}`);
      }
      
      // Send SMS invite with invite ID for welcome page
      const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}` : "Someone";
      const smsResult = await sendInviteSMS(mobile, inviterFullName, pendingInvite.id);
      
      // Track SMS usage
      if (smsResult.success) {
        await storage.incrementSmsCount(userId);
      }
      
      console.log(`Created pending invite for ${name} (${normalizedMobile}) from user ${userId}. SMS sent: ${smsResult.success}`);
      
      res.status(201).json({ 
        pendingInvite,
        matched: false,
        smsSent: smsResult.success,
        sponsored: !!sponsorshipCommitment,
        plan: sponsorshipCommitment?.plan || null,
        message: smsResult.success 
          ? `Invite SMS sent to ${name}. They will be connected when they register.`
          : `Invite created for ${name}. SMS could not be sent - they can still register to connect.`
      });
    } catch (error) {
      console.error("Create invite error:", error);
      res.status(500).json({ error: "Failed to send invite" });
    }
  });

  // Get pending invites for current user
  app.get("/api/invites/pending", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const pendingInvites = await storage.getPendingInvitesByInviter(userId);

      // Filter out invites where invitee has registered or connection exists
      const filteredInvites = [];
      for (const invite of pendingInvites) {
        // Skip non-pending invites
        if (invite.status !== "PENDING") {
          continue;
        }

        // Family invites belong to the Family Members list in Settings, not the
        // ordinary sent-invites list. They have their own lifecycle (PENDING →
        // JOINED / EXPIRED) so this read must leave them alone entirely.
        if (invite.isFamilyInvite) {
          continue;
        }

        // Check if invitee has registered using both mobile formats
        const normalizedMobile = normalizeMobile(invite.inviteeMobile);
        const e164Mobile = invite.targetMobileE164 || toE164(invite.inviteeMobile);

        let inviteeUser = await storage.getUserByMobile(normalizedMobile);
        if (!inviteeUser && e164Mobile) {
          inviteeUser = await storage.getUserByMobile(e164Mobile);
        }

        if (inviteeUser) {
          // They already have an account, so the invite link is spent - whether
          // or not a connection was made. Hide it from the list but leave the
          // row in place: this is a GET, and it runs on every app launch.
          continue;
        }

        filteredInvites.push(invite);
      }

      res.json(filteredInvites);
    } catch (error) {
      console.error("Get pending invites error:", error);
      res.status(500).json({ error: "Failed to get pending invites" });
    }
  });

  // Resend invite SMS
  app.post("/api/invites/resend", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { inviteId } = req.body;
      if (!inviteId) {
        return res.status(400).json({ error: "Invite ID is required" });
      }

      const pendingInvites = await storage.getPendingInvitesByInviter(userId);
      const invite = pendingInvites.find(i => i.id === inviteId);
      
      if (!invite) {
        return res.status(404).json({ error: "Invite not found" });
      }

      // Give them another 14 days, in place. Resending without this sent a
      // fresh text pointing at a link that was already dead.
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 14);
      await storage.updatePendingInvite(invite.id, { status: "PENDING", expiresAt });

      const inviter = await storage.getUser(userId);
      const inviterFullName = inviter ? `${inviter.firstName} ${inviter.lastName}` : "Someone";
      const smsResult = await sendInviteSMS(invite.inviteeMobile, inviterFullName, invite.id);
      
      // Track SMS usage
      if (smsResult.success) {
        await storage.incrementSmsCount(userId);
      }
      
      if (smsResult.success) {
        res.json({ 
          success: true, 
          message: `Invite resent to ${invite.inviteeName}` 
        });
      } else {
        res.status(500).json({ 
          error: "Could not send SMS. Please try again later." 
        });
      }
    } catch (error) {
      console.error("Resend invite error:", error);
      res.status(500).json({ error: "Failed to resend invite" });
    }
  });

  // Get invite details for welcome page (public endpoint)
  app.get("/api/invites/:inviteId", async (req, res) => {
    try {
      const { inviteId } = req.params;
      const invite = await storage.getPendingInvite(inviteId);
      
      if (!invite) {
        return res.status(404).json({ error: "Invite not found or has expired" });
      }
      
      // V1: Check if invite has expired (14-day expiry for family invites)
      if (invite.expiresAt && new Date() > new Date(invite.expiresAt)) {
        // Mark as expired
        await storage.updatePendingInviteStatus(inviteId, "EXPIRED");
        return res.status(410).json({ error: "This invite has expired. Please ask for a new invite." });
      }
      
      // Check if already used
      if (invite.status === "JOINED" || invite.status === "EXPIRED") {
        return res.status(410).json({ error: invite.status === "JOINED" ? "This invite has already been used." : "This invite has expired." });
      }

      // Get inviter details
      const inviter = await storage.getUser(invite.inviterUserId);
      
      if (!inviter) {
        return res.status(404).json({ error: "Inviter not found" });
      }

      // Tells the client which door to send them through: registration for a new
      // person, the in-app accept screen for someone who's already signed up.
      const inviteeUser = await storage.getUserByMobile(invite.targetMobileE164 || invite.inviteeMobile);

      res.json({
        id: invite.id,
        inviteeName: invite.inviteeName,
        inviteeMobile: invite.inviteeMobile,
        willPayForInvitee: invite.willPayForInvitee,
        expiresAt: invite.expiresAt,
        isFamilyInvite: invite.isFamilyInvite,
        inviteeHasAccount: !!inviteeUser,
        inviter: {
          firstName: inviter.firstName,
          lastName: inviter.lastName,
          avatarUrl: inviter.avatarUrl,
        }
      });
    } catch (error) {
      console.error("Get invite details error:", error);
      res.status(500).json({ error: "Failed to get invite details" });
    }
  });

  // User profile
  app.get("/api/users/me", async (req, res) => {
    try {
      const userId = req.userId!;
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      const { password, ...safeUser } = user;
      res.json(safeUser);
    } catch (error) {
      console.error("Get user error:", error);
      res.status(500).json({ error: "Failed to get user" });
    }
  });

  // Update user profile (avatar, name, email)
  app.put("/api/user/profile", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { avatarUrl, firstName, lastName, email } = req.body;
      
      const updates: Record<string, string | undefined> = {};
      if (avatarUrl !== undefined) updates.avatarUrl = avatarUrl;
      if (firstName !== undefined) updates.firstName = firstName;
      if (lastName !== undefined) updates.lastName = lastName;
      if (email !== undefined) updates.email = email;
      
      const updatedUser = await storage.updateUser(userId, updates);
      
      if (!updatedUser) {
        return res.status(404).json({ error: "User not found" });
      }
      
      const { password, ...safeUser } = updatedUser;
      res.json(safeUser);
    } catch (error) {
      console.error("Update profile error:", error);
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  // V1: Account state computation helper
  function computeAccountState(subscription: any): "LIMITED" | "TRIALING" | "ACTIVE" | "INACTIVE" {
    if (!subscription) {
      return "LIMITED"; // No subscription at all
    }
    
    const now = new Date();
    
    switch (subscription.status) {
      case "TRIALING":
        // Check if trial has expired
        if (subscription.trialEndAt && new Date(subscription.trialEndAt) < now) {
          return "INACTIVE"; // Trial expired
        }
        return "TRIALING";
        
      case "ACTIVE":
        return "ACTIVE";
        
      case "PAST_DUE":
        // In grace period - still has access but billing issue
        if (subscription.graceEndAt && new Date(subscription.graceEndAt) > now) {
          return "ACTIVE"; // Still in grace period
        }
        return "INACTIVE";
        
      case "CANCELLED":
      case "EXPIRED":
        return "INACTIVE";
        
      default:
        return "LIMITED";
    }
  }
  
  // V1: Account state endpoint - returns current state and feature gates
  app.get("/api/account-state", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const subscription = await storage.getSubscriptionByUser(userId);

      const accountState = computeAccountState(subscription);
      
      // Feature gating based on account state
      const features = {
        canCheckIn: accountState !== "LIMITED", // All except LIMITED can check in
        canConnect: accountState !== "LIMITED" && accountState !== "INACTIVE",
        canViewFeed: true, // Everyone can view feed
        canSendInvites: accountState === "ACTIVE" || accountState === "TRIALING",
        canCreateAlertSubscriptions: accountState === "ACTIVE" || accountState === "TRIALING",
        showUpgradeBanner: accountState === "LIMITED" || accountState === "INACTIVE",
        showTrialBanner: accountState === "TRIALING",
      };
      
      res.json({
        state: accountState,
        features,
        subscription: subscription ? {
          status: subscription.status,
          plan: subscription.plan,
          trialEndAt: subscription.trialEndAt,
          payerType: subscription.payerType,
        } : null,
      });
    } catch (error) {
      console.error("Get account state error:", error);
      res.status(500).json({ error: "Failed to get account state" });
    }
  });

  // Subscription routes
  app.get("/api/subscription", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const subscription = await storage.getSubscriptionByUser(userId);
      res.json(subscription || null);
    } catch (error) {
      console.error("Get subscription error:", error);
      res.status(500).json({ error: "Failed to get subscription" });
    }
  });

  // Stripe checkout endpoints
  app.post("/api/stripe/create-checkout-session", async (req, res) => {
    try {
      const { stripe } = await import("./stripe");
      const userId = req.userId;
      
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      if (!stripe) {
        return res.status(500).json({ error: "Payment system not configured" });
      }
      
      const { priceType } = req.body; // 'monthly' or 'yearly'
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const existingSub = await storage.getSubscriptionByUser(userId);
      if (existingSub && (existingSub.status === "ACTIVE" || existingSub.status === "TRIALING")) {
        return res.status(400).json({ error: "You already have an active subscription" });
      }
      
      // Get the base URL for redirects
      const baseUrl = process.env.APP_URL || `https://${req.get('host')}`;
      
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [
          {
            price_data: {
              currency: 'gbp',
              product_data: {
                name: priceType === 'yearly' ? 'Check-In Yearly' : 'Check-In Monthly',
                description: 'Wellbeing check-in service',
              },
              unit_amount: priceType === 'yearly' ? 2000 : 200, // £20 or £2 in pence
              recurring: {
                interval: priceType === 'yearly' ? 'year' : 'month',
              },
            },
            quantity: 1,
          },
        ],
        subscription_data: {
          trial_period_days: 7,
          metadata: {
            userId: userId,
          },
        },
        customer_email: user.email || undefined,
        success_url: `${baseUrl}/check-in?payment=success`,
        cancel_url: `${baseUrl}/choose-plan?payment=cancelled`,
        metadata: {
          userId: userId,
        },
      });
      
      res.json({ url: session.url });
    } catch (error) {
      console.error("Create checkout session error:", error);
      res.status(500).json({ error: "Failed to create checkout session" });
    }
  });

  // Stripe webhook for subscription updates (URL: /api/stripe/webhook)
  app.post("/api/stripe/webhook", async (req, res) => {
    try {
      const { stripe, verifyWebhookSignature, mapStripeStatusToDbStatus } = await import("./stripe");
      
      if (!stripe || !process.env.STRIPE_SECRET_KEY) {
        return res.status(503).json({ error: "Payment system not configured" });
      }
      
      const sig = req.headers['stripe-signature'] as string;
      if (!sig) {
        return res.status(400).json({ error: "Missing Stripe signature" });
      }
      
      const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
      if (!webhookSecret) {
        return res.status(503).json({ error: "Webhook secret not configured" });
      }
      
      let event;
      try {
        // Use raw body for signature verification (stored by express.json verify option)
        const rawBody = (req as any).rawBody;
        if (!rawBody) {
          console.error("Webhook error: Raw body not available");
          return res.status(400).send("Webhook Error: Raw body not available");
        }
        event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
      } catch (err: any) {
        console.error("Webhook signature verification failed:", err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
      }
      
      console.log(`[STRIPE] Received webhook event: ${event.type}, id: ${event.id}`);
      
      // Check for idempotency - skip if already processed
      const existingEvent = await storage.getBillingEventByStripeId(event.id);
      if (existingEvent) {
        console.log(`[STRIPE] Event ${event.id} already processed, skipping`);
        return res.json({ received: true, message: "Already processed" });
      }
      
      // Store billing event for idempotency
      await storage.createBillingEvent({
        stripeEventId: event.id,
        type: event.type,
        payloadJson: JSON.stringify(event.data),
        status: "PROCESSED",
      });
      
      // Handle the event
      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object as any;
          const userId = session.metadata?.userId;
          const stripeCustomerId = session.customer;
          const stripeSubscriptionId = session.subscription;
          
          console.log(`[STRIPE] Checkout completed for user ${userId}, subscription: ${stripeSubscriptionId}, customer: ${stripeCustomerId}`);
          
          if (userId) {
            // Save Stripe customer ID on the user record for future lookups
            if (stripeCustomerId) {
              try {
                await storage.updateUserStripeCustomerId(userId, stripeCustomerId);
                console.log(`[STRIPE] Saved stripe customer ID ${stripeCustomerId} on user ${userId}`);
              } catch (err) {
                console.error(`[STRIPE] Failed to save stripe customer ID on user:`, err);
              }
            }

            // Check if subscription exists, create if not
            const existingSub = await storage.getSubscriptionByUser(userId);
            if (existingSub) {
              // Update existing subscription with Stripe IDs and status
              await storage.updateBillingSubscription(existingSub.id, {
                status: "TRIALING",
                stripeSubscriptionId: stripeSubscriptionId || undefined,
                stripeCustomerId: stripeCustomerId || undefined,
              });
              console.log(`[STRIPE] Updated existing subscription for user ${userId}, stripeSubId: ${stripeSubscriptionId}`);
            } else {
              // Determine plan from session metadata or line items
              const plan = session.metadata?.plan || "INDIVIDUAL";
              await storage.createSubscription(userId, {
                status: "TRIALING",
                plan,
                stripeSubscriptionId: stripeSubscriptionId || undefined,
                stripeCustomerId: stripeCustomerId || undefined,
              });
              console.log(`[STRIPE] Created new subscription for user ${userId}, plan: ${plan}, stripeSubId: ${stripeSubscriptionId}`);
            }
          }
          
          // Increment discount code usage if a promotion was applied
          // Try multiple paths since Stripe may structure discount data differently
          let discountTracked = false;
          if (session.total_details?.breakdown?.discounts?.length > 0) {
            for (const discount of session.total_details.breakdown.discounts) {
              const promotionCodeId = discount.discount?.promotion_code;
              if (promotionCodeId) {
                const allCodes = await storage.getAllDiscountCodes();
                const matchingCode = allCodes.find(c => c.stripePromotionCodeId === promotionCodeId);
                if (matchingCode) {
                  await storage.incrementDiscountCodeUsage(matchingCode.id);
                  console.log(`[STRIPE] Incremented usage for discount code ${matchingCode.code}`);
                  discountTracked = true;
                }
              }
            }
          }
          // Fallback: check session.discounts array
          if (!discountTracked && session.discounts?.length > 0) {
            for (const discountRef of session.discounts) {
              const promoId = typeof discountRef === 'string' ? discountRef : discountRef?.promotion_code;
              if (promoId) {
                const allCodes = await storage.getAllDiscountCodes();
                const matchingCode = allCodes.find(c => c.stripePromotionCodeId === promoId);
                if (matchingCode) {
                  await storage.incrementDiscountCodeUsage(matchingCode.id);
                  console.log(`[STRIPE] Incremented usage (fallback) for discount code ${matchingCode.code}`);
                  discountTracked = true;
                }
              }
            }
          }
          if (!discountTracked) {
            console.log(`[STRIPE] No discount found in checkout session to track`);
          }
          break;
        }
        case 'customer.subscription.created':
        case 'customer.subscription.updated': {
          const subscription = event.data.object as any;
          const newStatus = mapStripeStatusToDbStatus(subscription.status);
          const userId = subscription.metadata?.beneficiary_user_id;
          const planType = subscription.metadata?.plan_type || "INDIVIDUAL";
          const stripeCustomerId = subscription.customer;
          
          console.log(`[STRIPE] Subscription event for user ${userId}, stripe status: ${subscription.status}, our status: ${newStatus}`);
          
          // Try to find existing subscription by Stripe ID
          let dbSub = await storage.getSubscriptionByStripeId(subscription.id);
          
          if (dbSub) {
            // Update existing subscription
            await storage.updateBillingSubscription(dbSub.id, {
              status: newStatus,
              trialEndAt: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
              currentPeriodEndAt: subscription.current_period_end ? new Date(subscription.current_period_end * 1000) : null,
            });
            console.log(`[STRIPE] Subscription updated for ${dbSub.userId}: ${newStatus}`);
            
            // Cascade status to linked family members (if this is a FAMILY plan)
            if (dbSub.plan === "FAMILY" && dbSub.userId) {
              const linkedSubs = await storage.getSubscriptionsByPayerId(dbSub.userId);
              for (const linkedSub of linkedSubs) {
                await storage.updateBillingSubscription(linkedSub.id, { status: newStatus });
                console.log(`[STRIPE] Cascaded status ${newStatus} to family member ${linkedSub.userId}`);
              }
            }
          } else if (userId && event.type === 'customer.subscription.created') {
            // Create new subscription if we have user ID and this is a creation event
            const existingUserSub = await storage.getSubscriptionByUser(userId);
            if (!existingUserSub) {
              await storage.createSubscription(userId, {
                status: newStatus,
                plan: planType,
              });
              console.log(`[STRIPE] Created new subscription for user ${userId}, status: ${newStatus}, plan: ${planType}`);
            } else {
              // Update existing subscription with Stripe ID
              await storage.updateSubscriptionStatus(userId, newStatus);
              console.log(`[STRIPE] Updated existing subscription for user ${userId} to ${newStatus}`);
            }
          } else if (!userId && stripeCustomerId) {
            // No user ID in metadata - try to find user by Stripe customer ID
            const userByCustomer = await storage.getUserByStripeCustomerId(stripeCustomerId);
            if (userByCustomer) {
              console.log(`[STRIPE] Found user ${userByCustomer.id} by Stripe customer ID ${stripeCustomerId} (metadata was missing)`);
              const existingUserSub = await storage.getSubscriptionByUser(userByCustomer.id);
              if (existingUserSub) {
                await storage.updateBillingSubscription(existingUserSub.id, {
                  status: newStatus,
                  stripeSubscriptionId: subscription.id,
                  stripeCustomerId: stripeCustomerId,
                  trialEndAt: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
                  currentPeriodEndAt: subscription.current_period_end ? new Date(subscription.current_period_end * 1000) : null,
                });
                console.log(`[STRIPE] Updated subscription for user ${userByCustomer.id} via customer ID lookup: ${newStatus}`);
              } else {
                console.log(`[STRIPE] User ${userByCustomer.id} found by customer ID but has no subscription record`);
              }
            } else {
              console.log(`[STRIPE] No user ID in metadata and no user found for Stripe customer ${stripeCustomerId}, skipping`);
            }
          } else {
            console.log(`[STRIPE] No user ID in subscription metadata and no customer ID, cannot process`);
          }
          break;
        }
        case 'customer.subscription.deleted': {
          const subscription = event.data.object as any;
          const subUserId = subscription.metadata?.userId;
          
          // Try to find by Stripe subscription ID first
          const dbSub = await storage.getSubscriptionByStripeId(subscription.id);
          if (dbSub) {
            await storage.updateBillingSubscription(dbSub.id, { status: "CANCELLED" });
            
            // Cascade cancellation to linked family members (if this is a FAMILY plan)
            if (dbSub.plan === "FAMILY" && dbSub.userId) {
              const linkedSubs = await storage.getSubscriptionsByPayerId(dbSub.userId);
              for (const linkedSub of linkedSubs) {
                await storage.updateBillingSubscription(linkedSub.id, { status: "CANCELLED" });
                console.log(`[STRIPE] Cascaded CANCELLED to family member ${linkedSub.userId}`);
              }
            }
            
            // Update sponsorship if applicable
            if (dbSub.payerType === "SPONSOR" && dbSub.beneficiaryUserId) {
              const sponsorships = await storage.getSponsorshipsByDependent(dbSub.beneficiaryUserId);
              for (const s of sponsorships) {
                if (s.subscriptionId === dbSub.id) {
                  await storage.updateSponsorshipStatus(s.id, "CANCELLED");
                }
              }
            }
            console.log(`[STRIPE] Subscription cancelled for user ${dbSub.userId}`);
          } else if (subUserId) {
            await storage.updateSubscriptionStatus(subUserId, "EXPIRED");
            console.log(`[STRIPE] Subscription expired for user ${subUserId}`);
          }
          break;
        }
        case 'invoice.payment_succeeded': {
          const invoice = event.data.object as any;
          if (invoice.subscription) {
            const dbSub = await storage.getSubscriptionByStripeId(invoice.subscription);
            if (dbSub) {
              await storage.updateBillingSubscription(dbSub.id, { status: "ACTIVE" });
              console.log(`[STRIPE] Payment succeeded for subscription ${dbSub.id}`);
            }
          }
          break;
        }
        case 'invoice.payment_failed': {
          const invoice = event.data.object as any;
          if (invoice.subscription) {
            const dbSub = await storage.getSubscriptionByStripeId(invoice.subscription);
            if (dbSub) {
              await storage.updateBillingSubscription(dbSub.id, { status: "PAST_DUE" });
              console.log(`[STRIPE] Payment failed for subscription ${dbSub.id}`);
            }
          }
          break;
        }
        default:
          console.log(`[STRIPE] Unhandled event type ${event.type}`);
      }
      
      res.json({ received: true });
    } catch (error) {
      console.error("[STRIPE] Webhook error:", error);
      res.status(500).json({ error: "Webhook processing failed" });
    }
  });

  // --- RevenueCat (in-app purchases) ---------------------------------------

  // Cascade a status to a payer's linked family members.
  // Members mirror the payer, including the grace window. Cascading the status
  // alone locked all four members out the instant a card failed, while the
  // payer themselves kept working for the whole store grace period, because
  // computeAccountState reads PAST_DUE against graceEndAt and members had none.
  async function cascadeToFamily(payerUserId: string, status: string, graceEndAt?: Date | null) {
    const linked = await storage.getSubscriptionsByPayerId(payerUserId);
    for (const s of linked) {
      await storage.updateBillingSubscription(s.id, { status, graceEndAt: graceEndAt ?? null });
      console.log(`[REVENUECAT] Cascaded ${status} to family member ${s.userId}`);
    }
  }

  // True when this row's access is paid for by somebody else's Family plan. An
  // existing subscriber who joins a family keeps their old store subscription
  // running until it lapses, and those store events are about the purchase they
  // no longer need - they must not revoke the access the payer is providing.
  function isSponsoredByAnother(sub: { payerType: string; payerId: string | null }, appUserId: string) {
    return sub.payerType === "SPONSOR" && !!sub.payerId && sub.payerId !== appUserId;
  }

  // Free a sponsor's family slot for a member who has left (self-purchased or removed).
  async function freeFamilySlot(sponsorUserId: string, memberUserId: string) {
    const invites = await storage.getPendingInvitesByInviter(sponsorUserId);
    const inv = invites.find(
      i => i.isFamilyInvite && i.joinedUserId === memberUserId && i.status === "JOINED"
    );
    if (inv) await storage.updatePendingInviteStatus(inv.id, "EXPIRED");
  }

  // Upsert an active (or trialing) IAP grant for a user, then cascade if Family.
  // The purchaser always pays for themselves, so an active self-purchase detaches
  // a previously-sponsored user from their Family plan and frees that slot (rule 10).
  async function upsertActiveGrant(opts: {
    userId: string;
    plan: "INDIVIDUAL" | "FAMILY";
    store: string;
    productId: string | null;
    status: "ACTIVE" | "TRIALING";
    expiresAt: Date | null;
    entitlement: string;
  }) {
    const isTrial = opts.status === "TRIALING";
    const existing = await storage.getSubscriptionByUser(opts.userId);
    const priorSponsorId =
      existing && existing.payerType === "SPONSOR" && existing.payerId && existing.payerId !== opts.userId
        ? existing.payerId
        : null;

    const updates: Partial<import("@shared/schema").Subscription> = {
      status: opts.status,
      plan: opts.plan,
      store: opts.store,
      productId: opts.productId,
      entitlement: opts.entitlement,
      revenuecatUserId: opts.userId,
      currentPeriodEndAt: opts.expiresAt,
      trialEndAt: isTrial ? opts.expiresAt : null,
      graceEndAt: null,
      // The buyer now pays for themselves.
      payerType: "SELF",
      payerId: opts.userId,
      payerUserId: opts.userId,
    };
    if (existing) {
      await storage.updateBillingSubscription(existing.id, updates);
    } else {
      await storage.createBillingSubscription({
        userId: opts.userId,
        beneficiaryUserId: opts.userId,
        ...updates,
      } as any);
    }

    // Rule 10: a linked member bought their own plan — free the sponsor's slot.
    if (priorSponsorId) {
      await freeFamilySlot(priorSponsorId, opts.userId);
      console.log(`[REVENUECAT] Detached ${opts.userId} from ${priorSponsorId}'s Family plan (self-purchase)`);
    }

    if (opts.plan === "FAMILY") {
      await cascadeToFamily(opts.userId, opts.status);
    } else {
      // Payer is no longer on Family (e.g. downgraded Family -> Individual): any
      // members they were covering lose their sponsored access and their slots
      // free. A brand-new Individual buyer simply has no members, so this no-ops.
      const members = await storage.getSubscriptionsByPayerId(opts.userId);
      for (const m of members) {
        await storage.updateBillingSubscription(m.id, { status: "EXPIRED" });
        if (m.userId) await freeFamilySlot(opts.userId, m.userId);
        console.log(`[REVENUECAT] Ended sponsored access for ${m.userId}: payer no longer on Family`);
      }
    }
  }

  // RevenueCat webhook. Authenticated by a shared secret in the Authorization
  // header (set in the RevenueCat dashboard), NOT by our user session.
  app.post("/api/revenuecat/webhook", async (req, res) => {
    try {
      const rc = await import("./revenuecat");

      if (!rc.verifyWebhookAuth(req.headers["authorization"] as string | undefined)) {
        console.warn("[REVENUECAT] Rejected webhook with bad Authorization header");
        return res.status(401).json({ error: "Unauthorized" });
      }

      const event = (req.body as import("./revenuecat").RevenueCatEventBody)?.event;
      if (!event || !event.id || !event.app_user_id || !event.type) {
        return res.status(400).json({ error: "Malformed event" });
      }

      // Idempotency.
      const seen = await storage.getRevenuecatEventById(event.id);
      if (seen) {
        return res.json({ received: true, message: "Already processed" });
      }
      await storage.createRevenuecatEvent({
        eventId: event.id,
        type: event.type,
        appUserId: event.app_user_id,
        payloadJson: JSON.stringify(event),
        status: "PROCESSED",
      });

      console.log(`[REVENUECAT] Event ${event.type} for ${event.app_user_id} (${event.environment || "?"})`);

      const appUserId = event.app_user_id;
      if (appUserId.startsWith("$RCAnonymousID")) {
        // Purchase made before the user logged in; a SUBSCRIBER_ALIAS/TRANSFER
        // event will follow with the real id, or the client sync will pick it up.
        return res.json({ received: true, message: "Anonymous user ignored" });
      }

      const user = await storage.getUser(appUserId);
      if (!user) {
        console.warn(`[REVENUECAT] No user for app_user_id ${appUserId}`);
        return res.json({ received: true, message: "Unknown user" });
      }

      const plan = rc.planForProduct(event.product_id);
      const store = rc.normaliseStore(event.store);
      const expiresAt = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null;

      switch (event.type) {
        case "INITIAL_PURCHASE":
        case "RENEWAL":
        case "UNCANCELLATION":
        case "PRODUCT_CHANGE":
        case "NON_RENEWING_PURCHASE": {
          await upsertActiveGrant({
            userId: appUserId,
            plan,
            store,
            productId: event.product_id || null,
            status: rc.statusForActiveGrant(event),
            expiresAt,
            entitlement: rc.REVENUECAT_ENTITLEMENT,
          });
          break;
        }
        case "BILLING_ISSUE": {
          const existing = await storage.getSubscriptionByUser(appUserId);
          if (existing && isSponsoredByAnother(existing, appUserId)) {
            console.log(`[REVENUECAT] Ignoring ${event.type} for ${appUserId}: covered by ${existing.payerId}'s Family plan`);
            break;
          }
          if (existing) {
            const graceEnd = event.grace_period_expiration_at_ms
              ? new Date(event.grace_period_expiration_at_ms)
              : expiresAt;
            await storage.updateBillingSubscription(existing.id, {
              status: "PAST_DUE",
              graceEndAt: graceEnd,
            });
            if (existing.plan === "FAMILY") await cascadeToFamily(appUserId, "PAST_DUE", graceEnd);
          }
          break;
        }
        case "CANCELLATION": {
          // A plain cancellation just turns auto-renew off; the user keeps access
          // until the period ends (rule 8). Only a refund revokes immediately (rule 13).
          if (rc.isRefund(event)) {
            const existing = await storage.getSubscriptionByUser(appUserId);
            if (existing && isSponsoredByAnother(existing, appUserId)) {
              console.log(`[REVENUECAT] Ignoring refund for ${appUserId}: covered by ${existing.payerId}'s Family plan`);
            } else if (existing) {
              await storage.updateBillingSubscription(existing.id, { status: "EXPIRED" });
              if (existing.plan === "FAMILY") await cascadeToFamily(appUserId, "EXPIRED");
            }
          } else {
            console.log(`[REVENUECAT] Auto-renew off for ${appUserId}; access retained until expiry`);
          }
          break;
        }
        case "REFUND":
        case "EXPIRATION": {
          const existing = await storage.getSubscriptionByUser(appUserId);
          if (existing && isSponsoredByAnother(existing, appUserId)) {
            console.log(`[REVENUECAT] Ignoring ${event.type} for ${appUserId}: covered by ${existing.payerId}'s Family plan`);
            break;
          }
          if (existing) {
            await storage.updateBillingSubscription(existing.id, { status: "EXPIRED" });
            if (existing.plan === "FAMILY") await cascadeToFamily(appUserId, "EXPIRED");
          }
          break;
        }
        default:
          console.log(`[REVENUECAT] No-op event type ${event.type}`);
      }

      res.json({ received: true });
    } catch (error) {
      console.error("[REVENUECAT] Webhook error:", error);
      res.status(500).json({ error: "Webhook processing failed" });
    }
  });

  // Client calls this right after a purchase/restore. We verify the entitlement
  // server-side against RevenueCat (never trusting the client) and unlock
  // immediately rather than waiting for the webhook.
  app.post("/api/revenuecat/sync", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });

      const rc = await import("./revenuecat");
      const ent = await rc.getSubscriberEntitlement(userId);
      if (!ent) return res.status(502).json({ error: "Could not verify with RevenueCat" });

      if (ent.active) {
        const plan = rc.planForProduct(ent.productId);
        const p = (ent.periodType || "").toLowerCase();
        const status = p === "trial" || p === "intro" ? "TRIALING" : "ACTIVE";
        await upsertActiveGrant({
          userId,
          plan,
          store: ent.store || "APP_STORE",
          productId: ent.productId,
          status,
          expiresAt: ent.expiresAt,
          entitlement: rc.REVENUECAT_ENTITLEMENT,
        });
      } else {
        // The store says there is no entitlement. This used to be ignored
        // entirely, so a row that missed its expiry webhook stayed live for
        // good. Someone else's Family plan is left alone: this call is about
        // the caller's own purchase, not the access they were given.
        const existing = await storage.getSubscriptionByUser(userId);
        if (
          existing &&
          !isSponsoredByAnother(existing, userId) &&
          (existing.store === "APP_STORE" || existing.store === "PLAY_STORE") &&
          ["ACTIVE", "TRIALING", "PAST_DUE"].includes(existing.status)
        ) {
          await storage.updateBillingSubscription(existing.id, { status: "EXPIRED" });
          if (existing.plan === "FAMILY") await cascadeToFamily(userId, "EXPIRED");
          console.log(`[REVENUECAT] Sync expired ${userId}: no active entitlement at the store`);
        }
      }

      const subscription = await storage.getSubscriptionByUser(userId);
      res.json({
        entitled: ent.active,
        subscription: subscription
          ? { status: subscription.status, plan: subscription.plan }
          : null,
      });
    } catch (error) {
      console.error("[REVENUECAT] Sync error:", error);
      res.status(500).json({ error: "Sync failed" });
    }
  });

  // Reminder preferences routes
  app.get("/api/reminders", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const preference = await storage.getReminderPreference(userId);
      res.json(preference || { enabled: true, time: "09:00" });
    } catch (error) {
      console.error("Get reminders error:", error);
      res.status(500).json({ error: "Failed to get reminder preferences" });
    }
  });

  app.put("/api/reminders", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const data = reminderUpdateSchema.parse(req.body);
      
      const preference = await storage.upsertReminderPreference(
        userId, 
        data.enabled, 
        data.time
      );
      res.json(preference);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0].message });
      }
      console.error("Update reminders error:", error);
      res.status(500).json({ error: "Failed to update reminder preferences" });
    }
  });

  // V1: Notification preferences routes (spec section 8)
  app.get("/api/notification-preferences", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const prefs = await storage.getUserNotificationPreferences(userId);
      // Default to red SMS OFF
      res.json(prefs || { redSmsEnabled: false });
    } catch (error) {
      console.error("Get notification preferences error:", error);
      res.status(500).json({ error: "Failed to get notification preferences" });
    }
  });

  app.put("/api/notification-preferences", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const { redSmsEnabled } = req.body;
      const prefs = await storage.upsertUserNotificationPreferences(userId, { redSmsEnabled });
      res.json(prefs);
    } catch (error) {
      console.error("Update notification preferences error:", error);
      res.status(500).json({ error: "Failed to update notification preferences" });
    }
  });

  // V1: Helplines API (data-driven, spec section 7)
  app.get("/api/helplines", async (req, res) => {
    try {
      const helplines = await storage.getHelplines();
      res.json(helplines);
    } catch (error) {
      console.error("Get helplines error:", error);
      res.status(500).json({ error: "Failed to get helplines" });
    }
  });

  // Alert subscriptions routes
  app.get("/api/alerts", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      // Ensure all connections have subscriptions (backfill missing ones with active=true)
      const alerts = await storage.ensureAlertSubscriptionsForUser(userId);
      res.json(alerts);
    } catch (error) {
      console.error("Get alerts error:", error);
      res.status(500).json({ error: "Failed to get alert subscriptions" });
    }
  });

  app.post("/api/alerts", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const data = alertSubscriptionCreateSchema.parse(req.body);
      
      const alert = await storage.createAlertSubscription({
        subscriberUserId: userId,
        targetUserId: data.targetUserId,
        channel: "SMS",
        active: true,
      });
      res.status(201).json(alert);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0].message });
      }
      console.error("Create alert error:", error);
      res.status(500).json({ error: "Failed to create alert subscription" });
    }
  });

  app.put("/api/alerts/:id", requireAuth, async (req, res) => {
    try {
      const { active } = req.body;
      const alert = await storage.toggleAlertSubscription(req.params.id, req.userId!, active);

      if (!alert) {
        return res.status(404).json({ error: "Alert subscription not found" });
      }
      
      res.json(alert);
    } catch (error) {
      console.error("Update alert error:", error);
      res.status(500).json({ error: "Failed to update alert subscription" });
    }
  });

  // Privacy settings routes
  app.get("/api/privacy", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const settings = await storage.getPrivacySettings(userId);
      if (!settings) {
        // Return default settings
        const defaultSettings = await storage.upsertPrivacySettings(userId, {});
        return res.json(defaultSettings);
      }
      res.json(settings);
    } catch (error) {
      console.error("Get privacy settings error:", error);
      res.status(500).json({ error: "Failed to get privacy settings" });
    }
  });

  app.put("/api/privacy", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const data = privacySettingsUpdateSchema.parse(req.body);
      const settings = await storage.upsertPrivacySettings(userId, data);
      res.json(settings);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0].message });
      }
      console.error("Update privacy settings error:", error);
      res.status(500).json({ error: "Failed to update privacy settings" });
    }
  });

  // Admin routes
  app.get("/api/admin/stats", requireAdmin, async (req, res) => {
    try {
      const allUsers = await storage.getAllUsers();
      const checkIns = await storage.getAllCheckIns();
      const subscriptions = await storage.getAllSubscriptions();
      
      // Filter out admin users - only count regular users
      const users = allUsers.filter(u => u.role !== "ADMIN");
      
      const now = new Date();
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      
      const activeUsers = users.filter(u => 
        checkIns.some(c => c.userId === u.id && new Date(c.createdAt) > sevenDaysAgo)
      ).length;
      
      // The app writes "TRIALING"; this used to look for "TRIAL", which the app
      // has never written, so the trial count was permanently zero and dragged
      // the conversion figure down with it. Both spellings are accepted so any
      // historical rows using the schema's older enum value still count.
      const trialingSubs = subscriptions.filter(
        s => s.status === "TRIALING" || s.status === "TRIAL"
      );
      const activeSubsList = subscriptions.filter(s => s.status === "ACTIVE");
      const trialSubs = trialingSubs.length;
      const activeSubs = activeSubsList.length;

      const recentCheckIns = checkIns.filter(c => new Date(c.createdAt) > thirtyDaysAgo);
      const greenCount = recentCheckIns.filter(c => c.status === "GREEN").length;
      const amberCount = recentCheckIns.filter(c => c.status === "AMBER").length;
      const redCount = recentCheckIns.filter(c => c.status === "RED").length;

      // Was `activeSubs * 2`, from the retired £2/month web plan. Revenue is now
      // derived from each subscription's actual plan, so legacy subscribers are
      // costed at what they really pay rather than at a single flat rate.
      const revenue = estimateRevenue(activeSubsList);

      // Trial-to-paid, which is what "conversion rate" should mean. The old
      // paying ÷ total-users figure is kept as signupConversionRate so the
      // existing bar has something to render.
      const conversionBase = activeSubs + trialSubs;
      const trialConversionRate = conversionBase > 0 ? (activeSubs / conversionBase) * 100 : 0;

      res.json({
        totalUsers: users.length,
        activeUsers,
        totalCheckIns: checkIns.length,
        trialSubscriptions: trialSubs,
        activeSubscriptions: activeSubs,
        checkInBreakdown: { green: greenCount, amber: amberCount, red: redCount },
        estimatedMonthlyRevenue: revenue.monthly,
        estimatedAnnualRevenue: revenue.annual,
        revenueByPlan: revenue.byPlan,
        trialConversionRate,
        signupConversionRate: users.length > 0 ? (activeSubs / users.length) * 100 : 0,
      });
    } catch (error) {
      console.error("Admin stats error:", error);
      res.status(500).json({ error: "Failed to get admin stats" });
    }
  });

  app.get("/api/admin/users", requireAdmin, async (req, res) => {
    try {
      const users = await storage.getAllUsers();
      const subscriptions = await storage.getAllSubscriptions();
      const checkIns = await storage.getAllCheckIns();
      
      // Filter out admin users - only show regular users
      const regularUsers = users.filter(user => user.role !== "ADMIN");
      
      const usersWithData = regularUsers.map(user => {
        const { password, ...safeUser } = user;
        const subscription = subscriptions.find(s => s.userId === user.id);
        const userCheckIns = checkIns.filter(c => c.userId === user.id);
        const latestCheckIn = userCheckIns[0] || null;
        
        return {
          ...safeUser,
          subscription,
          latestCheckIn,
          totalCheckIns: userCheckIns.length,
        };
      });
      
      res.json(usersWithData);
    } catch (error) {
      console.error("Admin get users error:", error);
      res.status(500).json({ error: "Failed to get users" });
    }
  });

  app.get("/api/admin/activity", requireAdmin, async (req, res) => {
    try {
      const checkIns = await storage.getAllCheckIns();
      const users = await storage.getAllUsers();
      
      const activityWithUsers = checkIns.slice(0, 100).map(checkIn => {
        const user = users.find(u => u.id === checkIn.userId);
        return {
          ...checkIn,
          userName: user ? `${user.firstName} ${user.lastName}` : "Unknown",
          userMobile: user?.mobile || "Unknown",
        };
      });
      
      res.json(activityWithUsers);
    } catch (error) {
      console.error("Admin get activity error:", error);
      res.status(500).json({ error: "Failed to get activity" });
    }
  });

  // Searchable, filterable, paged activity.
  //
  // Deliberately a separate route rather than a change to /api/admin/activity
  // above: that one returns a bare array and is called by admin console builds
  // already shipped inside the iOS and Android binaries. Changing its response
  // shape would break the activity tab for anyone on an older app version, so it
  // stays exactly as it was and new capability lands here.
  app.get("/api/admin/activity/search", requireAdmin, async (req, res) => {
    try {
      const parseDate = (value: unknown): Date | undefined => {
        if (typeof value !== "string" || !value.trim()) return undefined;
        const parsed = new Date(value);
        return isNaN(parsed.getTime()) ? undefined : parsed;
      };

      const status =
        typeof req.query.status === "string" &&
        ["GREEN", "AMBER", "RED"].includes(req.query.status)
          ? req.query.status
          : undefined;

      const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "50"), 10) || 50, 1), 500);
      const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);

      // `to` is treated as inclusive of the whole day the caller named, which is
      // what a date picker implies — otherwise "to 20 Aug" silently excludes
      // everything that happened on the 20th.
      const to = parseDate(req.query.to);
      if (to) {
        to.setHours(23, 59, 59, 999);
      }

      const result = await storage.searchCheckIns({
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        status,
        from: parseDate(req.query.from),
        to,
        limit,
        offset,
      });

      res.json({ items: result.items, total: result.total, limit, offset });
    } catch (error) {
      console.error("Admin search activity error:", error);
      res.status(500).json({ error: "Failed to search activity" });
    }
  });

  // The current activity view as CSV, honouring the same filters, so what you
  // see on screen is what lands in the file.
  app.get("/api/admin/activity/export.csv", requireAdmin, async (req, res) => {
    try {
      const parseDate = (value: unknown): Date | undefined => {
        if (typeof value !== "string" || !value.trim()) return undefined;
        const parsed = new Date(value);
        return isNaN(parsed.getTime()) ? undefined : parsed;
      };

      const status =
        typeof req.query.status === "string" &&
        ["GREEN", "AMBER", "RED"].includes(req.query.status)
          ? req.query.status
          : undefined;

      const to = parseDate(req.query.to);
      if (to) {
        to.setHours(23, 59, 59, 999);
      }

      const { items } = await storage.searchCheckIns({
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        status,
        from: parseDate(req.query.from),
        to,
        // Generous but bounded: enough for any realistic filtered view without
        // letting one request try to serialise the entire table into memory.
        limit: 20000,
        offset: 0,
      });

      const csv = toCsv(items, [
        { header: "created_at", value: r => r.createdAt },
        { header: "user_name", value: r => r.userName },
        { header: "user_mobile", value: r => r.userMobile },
        { header: "status", value: r => r.status },
        { header: "note", value: r => r.note },
        { header: "is_anonymous", value: r => r.isAnonymous },
        { header: "check_in_id", value: r => r.id },
        { header: "user_id", value: r => r.userId },
      ]);

      console.log(`[ADMIN] Activity export by ${req.userId}: ${items.length} rows`);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="check-in-activity-${exportTimestamp()}.csv"`
      );
      res.send(csv);
    } catch (error) {
      console.error("Admin export activity error:", error);
      res.status(500).json({ error: "Failed to export activity" });
    }
  });

  // ==================== DATA EXPORT ====================
  //
  // Every extraction used to need a developer with a database client. These two
  // routes cover the console side of that: a CSV per dataset for day-to-day
  // questions, and a full JSON backup that also acts as the safety net for the
  // Clear All User Data button.

  app.get("/api/admin/export/datasets", requireAdmin, async (_req, res) => {
    res.json({ datasets: EXPORTABLE_DATASETS });
  });

  app.get("/api/admin/export/:dataset.csv", requireAdmin, async (req, res) => {
    try {
      const dataset = req.params.dataset;
      if (!isExportableDataset(dataset)) {
        return res.status(404).json({ error: "Unknown dataset" });
      }

      const csv = await buildDatasetCsv(dataset);
      // Exports carry names, numbers and check-in notes, so every one is logged.
      console.log(`[ADMIN] Dataset export "${dataset}" by ${req.userId}`);

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="check-in-${dataset}-${exportTimestamp()}.csv"`
      );
      res.send(csv);
    } catch (error) {
      console.error("Admin dataset export error:", error);
      res.status(500).json({ error: "Failed to export data" });
    }
  });

  app.get("/api/admin/export/backup.json", requireAdmin, async (req, res) => {
    try {
      const archive = await buildBackupArchive();

      // Recorded so Clear All User Data can tell whether a backup was actually
      // taken, and refuse to wipe if one wasn't.
      await storage.setSystemSetting("last_backup_at", archive.exportedAt);
      await storage.setSystemSetting("last_backup_by", req.userId || "unknown");

      console.log(
        `[ADMIN] Full backup by ${req.userId}: ` +
          Object.entries(archive.counts)
            .map(([k, v]) => `${k}=${v}`)
            .join(" ")
      );

      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="check-in-backup-${exportTimestamp()}.json"`
      );
      res.send(JSON.stringify(archive, null, 2));
    } catch (error) {
      console.error("Admin backup error:", error);
      res.status(500).json({ error: "Failed to build backup" });
    }
  });

  app.delete("/api/admin/users/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteUser(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Admin delete user error:", error);
      res.status(500).json({ error: "Failed to delete user" });
    }
  });

  // Admin: edit a user's profile and subscription
  app.patch("/api/admin/users/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const target = await storage.getUser(id);
      if (!target) {
        return res.status(404).json({ error: "User not found" });
      }
      if (target.role === "ADMIN") {
        return res.status(403).json({ error: "Cannot edit an admin account" });
      }

      const { firstName, lastName, email, mobile, country, role, mobileVerified, subscription } = req.body;

      // --- User field updates ---
      const userUpdates: Partial<User> = {};

      if (firstName !== undefined) {
        if (typeof firstName !== "string" || !firstName.trim()) {
          return res.status(400).json({ error: "First name cannot be empty" });
        }
        userUpdates.firstName = firstName.trim();
      }
      if (lastName !== undefined) {
        if (typeof lastName !== "string" || !lastName.trim()) {
          return res.status(400).json({ error: "Last name cannot be empty" });
        }
        userUpdates.lastName = lastName.trim();
      }
      if (email !== undefined) {
        userUpdates.email = email === "" || email === null ? null : String(email).trim();
      }
      if (country !== undefined) {
        if (typeof country !== "string" || !country.trim()) {
          return res.status(400).json({ error: "Country cannot be empty" });
        }
        userUpdates.country = country.trim();
      }
      if (mobileVerified !== undefined) {
        userUpdates.mobileVerified = !!mobileVerified;
      }
      if (role !== undefined) {
        // ADMIN is now grantable from the console. Without it there was no way
        // to create a second platform admin, which in turn meant there was
        // nowhere to rotate the shared admin account to — it needed a developer
        // with direct database access.
        const allowedRoles = ["INDIVIDUAL", "ORG_MEMBER", "ORG_ADMIN", "ADMIN"];
        if (!allowedRoles.includes(role)) {
          return res.status(400).json({ error: "Invalid role" });
        }
        if (role === "ADMIN") {
          // Promoting someone hands them every check-in, note and phone number
          // in the system, so require the account to be a usable, verified login
          // rather than a half-finished registration.
          const willBeVerified =
            mobileVerified !== undefined ? !!mobileVerified : target.mobileVerified;
          if (!willBeVerified) {
            return res.status(400).json({
              error:
                "Only a user with a verified mobile number can be made a platform admin. " +
                "Verify their number first, or tick 'Mobile verified' in this dialog.",
            });
          }
          console.warn(
            `[ADMIN] User ${target.id} (${target.mobile}) promoted to platform admin by ${req.userId}`
          );
        }
        userUpdates.role = role;
      }
      if (mobile !== undefined) {
        const trimmed = String(mobile).trim();
        if (!trimmed) {
          return res.status(400).json({ error: "Mobile cannot be empty" });
        }
        if (trimmed !== target.mobile) {
          const existing = await storage.getUserByMobile(trimmed);
          if (existing && existing.id !== id) {
            return res.status(409).json({ error: "Another user already has that mobile number" });
          }
        }
        userUpdates.mobile = trimmed;
      }

      if (Object.keys(userUpdates).length > 0) {
        await storage.updateUser(id, userUpdates);
      }

      // --- Subscription updates (update existing or create if missing) ---
      if (subscription && typeof subscription === "object") {
        const allowedStatuses = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED"];
        // INDIVIDUAL and FAMILY are the current plans; the other two are
        // legacy Stripe ones. Without them an admin could not change the
        // status of any post-migration subscriber, because the modal always
        // sends the plan alongside it.
        const allowedPlans = ["INDIVIDUAL", "FAMILY", "MONTHLY_2", "ANNUAL_20"];
        const { status, plan, trialEndAt, currentPeriodEndAt } = subscription;

        if (status !== undefined && !allowedStatuses.includes(status)) {
          return res.status(400).json({ error: "Invalid subscription status" });
        }
        if (plan !== undefined && plan !== null && !allowedPlans.includes(plan)) {
          return res.status(400).json({ error: "Invalid subscription plan" });
        }

        const subUpdates: Partial<Subscription> = {};
        if (status !== undefined) subUpdates.status = status;
        if (plan !== undefined) subUpdates.plan = plan;
        if (trialEndAt !== undefined) {
          if (trialEndAt === null || trialEndAt === "") {
            subUpdates.trialEndAt = null;
          } else {
            const d = new Date(trialEndAt);
            if (isNaN(d.getTime())) return res.status(400).json({ error: "Invalid trial end date" });
            subUpdates.trialEndAt = d;
          }
        }
        if (currentPeriodEndAt !== undefined) {
          if (currentPeriodEndAt === null || currentPeriodEndAt === "") {
            subUpdates.currentPeriodEndAt = null;
          } else {
            const d = new Date(currentPeriodEndAt);
            if (isNaN(d.getTime())) return res.status(400).json({ error: "Invalid period end date" });
            subUpdates.currentPeriodEndAt = d;
          }
        }

        const existingSub = await storage.getSubscriptionByUser(id);
        if (existingSub) {
          if (Object.keys(subUpdates).length > 0) {
            await storage.updateSubscriptionByUser(id, subUpdates);
          }
        } else {
          // Create if missing, then apply any date fields
          await storage.createSubscription(id, {
            plan: subUpdates.plan ?? undefined,
            status: subUpdates.status ?? undefined,
          });
          const dateUpdates: Partial<Subscription> = {};
          if (subUpdates.trialEndAt !== undefined) dateUpdates.trialEndAt = subUpdates.trialEndAt;
          if (subUpdates.currentPeriodEndAt !== undefined) dateUpdates.currentPeriodEndAt = subUpdates.currentPeriodEndAt;
          if (Object.keys(dateUpdates).length > 0) {
            await storage.updateSubscriptionByUser(id, dateUpdates);
          }
        }
      }

      // Return updated user data mirroring GET /api/admin/users shape
      const updated = await storage.getUser(id);
      if (!updated) {
        return res.status(404).json({ error: "User not found" });
      }
      const { password, ...safeUser } = updated;
      const sub = await storage.getSubscriptionByUser(id);
      res.json({ ...safeUser, subscription: sub || undefined });
    } catch (error) {
      console.error("Admin update user error:", error);
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  // Organisation management routes (Admin only for creation)
  app.get("/api/admin/organisations", requireAdmin, async (req, res) => {
    try {
      const orgs = await storage.getAllOrganisations();
      const orgsWithStats = await Promise.all(
        orgs.map(async (org) => {
          const stats = await storage.getOrganisationStats(org.id);
          const members = await storage.getOrganisationMembers(org.id);
          const managers = members
            .filter(m => m.role === "ORG_MANAGER")
            .map(({ password, ...rest }) => rest);
          return { ...org, stats, managers };
        })
      );
      res.json(orgsWithStats);
    } catch (error) {
      console.error("Admin get organisations error:", error);
      res.status(500).json({ error: "Failed to get organisations" });
    }
  });

  app.post("/api/admin/organisations", requireAdmin, async (req, res) => {
    try {
      const { name, type } = req.body;
      if (!name || !type) {
        return res.status(400).json({ error: "Name and type are required" });
      }
      const org = await storage.createOrganisation(name, type);
      res.json(org);
    } catch (error) {
      console.error("Admin create organisation error:", error);
      res.status(500).json({ error: "Failed to create organisation" });
    }
  });

  app.get("/api/admin/organisations/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const org = await storage.getOrganisation(id);
      if (!org) {
        return res.status(404).json({ error: "Organisation not found" });
      }
      const members = await storage.getOrganisationMembers(id);
      const stats = await storage.getOrganisationStats(id);
      const safeMem = members.map(({ password, ...rest }) => rest);
      res.json({ ...org, members: safeMem, stats });
    } catch (error) {
      console.error("Admin get organisation error:", error);
      res.status(500).json({ error: "Failed to get organisation" });
    }
  });

  app.post("/api/admin/organisations/:id/managers", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { userId } = req.body;
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // The console can now offer a wider list of candidates than the old
      // "INDIVIDUAL with no organisation" filter, so guard here instead:
      // making a platform admin an org manager would silently strip their
      // admin role, since this overwrites role outright.
      if (user.role === "ADMIN") {
        return res.status(400).json({
          error: "A platform admin can't also be an organisation manager.",
        });
      }

      const organisation = await storage.getOrganisation(id);
      if (!organisation) {
        return res.status(404).json({ error: "Organisation not found" });
      }

      await storage.addUserToOrganisation(userId, id);
      const updated = await storage.updateUser(userId, { role: "ORG_MANAGER" });
      
      res.json({ success: true, user: updated });
    } catch (error) {
      console.error("Admin add org manager error:", error);
      res.status(500).json({ error: "Failed to add manager" });
    }
  });

  // Create community for an organisation (Admin only)
  app.post("/api/admin/communities", requireAdmin, async (req, res) => {
    try {
      const { name, description, organisationId, visibilityMode, managerMobile } = req.body;
      
      if (!name || !organisationId || !visibilityMode) {
        return res.status(400).json({ error: "Name, organisationId, and visibilityMode are required" });
      }
      
      if (!["ALL_SEE_ALL", "ADMIN_ONLY"].includes(visibilityMode)) {
        return res.status(400).json({ error: "visibilityMode must be ALL_SEE_ALL or ADMIN_ONLY" });
      }
      
      // Verify organisation exists
      const org = await storage.getOrganisation(organisationId);
      if (!org) {
        return res.status(404).json({ error: "Organisation not found" });
      }
      
      // Get admin user ID for owner
      const adminUser = await storage.getUserByUsername("admin");
      if (!adminUser) {
        return res.status(500).json({ error: "Admin user not found" });
      }
      
      const community = await storage.createCommunity({
        name,
        description,
        organisationId,
        ownerUserId: adminUser.id,
        visibilityMode,
      });
      
      // If manager mobile provided, send manager invite
      if (managerMobile) {
        const normalizedMobile = normalizeMobile(managerMobile);
        const invite = await storage.createManagerInvite(community.id, normalizedMobile);
        
        // Send SMS with manager claim link
        const appUrl = process.env.APP_URL || "https://app.check-inapp.com";
        const claimLink = `${appUrl}/claim-manager/${invite.token}`;
        await sendInviteSMS(
          toE164(normalizedMobile),
          `You've been invited to manage "${community.name}" on Check-In. Claim your manager role: ${claimLink}`
        );
      }
      
      res.status(201).json(community);
    } catch (error) {
      console.error("Admin create community error:", error);
      res.status(500).json({ error: "Failed to create community" });
    }
  });

  // Get all communities (Admin only)
  app.get("/api/admin/communities", requireAdmin, async (req, res) => {
    try {
      const orgs = await storage.getAllOrganisations();
      const allCommunities = [];
      
      for (const org of orgs) {
        const orgCommunities = await storage.getCommunitiesByOrganisation(org.id);
        
        for (const community of orgCommunities) {
          const members = await storage.getCommunityMembers(community.id);
          const managers = members
            .filter(m => m.role === "MANAGER")
            .map(m => ({
              id: m.user.id,
              firstName: m.user.firstName,
              lastName: m.user.lastName,
              mobile: m.user.mobile,
            }));
          allCommunities.push({
            ...community,
            organisationName: org.name,
            memberCount: members.length,
            managers,
          });
        }
      }
      
      res.json(allCommunities);
    } catch (error) {
      console.error("Admin get communities error:", error);
      res.status(500).json({ error: "Failed to get communities" });
    }
  });

  // Get community details (Admin only)
  app.get("/api/admin/communities/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const community = await storage.getCommunity(id);
      
      if (!community) {
        return res.status(404).json({ error: "Community not found" });
      }
      
      const members = await storage.getCommunityMembers(id);
      const org = community.organisationId ? await storage.getOrganisation(community.organisationId) : null;
      
      res.json({
        ...community,
        organisationName: org?.name || null,
        members: members.map(m => ({
          id: m.user.id,
          firstName: m.user.firstName,
          lastName: m.user.lastName,
          mobile: m.user.mobile,
          role: m.role,
          joinedAt: m.createdAt,
        })),
      });
    } catch (error) {
      console.error("Admin get community error:", error);
      res.status(500).json({ error: "Failed to get community" });
    }
  });

  // Update community (Admin only)
  app.patch("/api/admin/communities/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { name, description, visibilityMode, isActive } = req.body;
      
      const updates: Partial<Community> = {};
      if (name !== undefined) updates.name = name;
      if (description !== undefined) updates.description = description;
      if (visibilityMode !== undefined) {
        if (!["ALL_SEE_ALL", "ADMIN_ONLY"].includes(visibilityMode)) {
          return res.status(400).json({ error: "Invalid visibility mode" });
        }
        updates.visibilityMode = visibilityMode;
      }
      if (isActive !== undefined) updates.isActive = isActive;
      
      const community = await storage.updateCommunity(id, updates);
      res.json(community);
    } catch (error) {
      console.error("Admin update community error:", error);
      res.status(500).json({ error: "Failed to update community" });
    }
  });

  // Rotate community invite (Admin only)
  app.post("/api/admin/communities/:id/rotate-invite", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const community = await storage.rotateCommunityInvite(id);
      
      if (!community) {
        return res.status(404).json({ error: "Community not found" });
      }
      
      res.json({ 
        success: true, 
        inviteCode: community.inviteCode,
        inviteLinkToken: community.inviteLinkToken
      });
    } catch (error) {
      console.error("Admin rotate invite error:", error);
      res.status(500).json({ error: "Failed to rotate invite" });
    }
  });

  // Send manager invite (Admin only)
  app.post("/api/admin/communities/:id/manager-invites", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { mobile } = req.body;
      
      if (!mobile) {
        return res.status(400).json({ error: "Mobile number is required" });
      }
      
      const community = await storage.getCommunity(id);
      if (!community) {
        return res.status(404).json({ error: "Community not found" });
      }
      
      const normalizedMobile = normalizeMobile(mobile);
      const invite = await storage.createManagerInvite(id, normalizedMobile);
      
      // Send SMS with manager claim link
      const appUrl = process.env.APP_URL || "https://app.check-inapp.com";
      const claimLink = `${appUrl}/claim-manager/${invite.token}`;
      await sendInviteSMS(
        toE164(normalizedMobile),
        `You've been invited to manage "${community.name}" on Check-In. Claim your manager role: ${claimLink}`
      );
      
      res.status(201).json({ 
        success: true, 
        message: `Manager invite sent to ${mobile}`,
        expiresAt: invite.expiresAt
      });
    } catch (error) {
      console.error("Admin send manager invite error:", error);
      res.status(500).json({ error: "Failed to send manager invite" });
    }
  });

  // Remove community member (Admin only)
  app.delete("/api/admin/communities/:id/members/:userId", requireAdmin, async (req, res) => {
    try {
      const { id, userId: memberId } = req.params;
      const adminUserId = req.userId;
      
      await storage.removeCommunityMember(id, memberId, adminUserId || "admin");
      res.json({ success: true });
    } catch (error) {
      console.error("Admin remove member error:", error);
      res.status(500).json({ error: "Failed to remove member" });
    }
  });

  // Claim manager invite
  app.post("/api/claim-manager/:token", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const { token } = req.params;
      const invite = await storage.getManagerInviteByToken(token);
      
      if (!invite) {
        return res.status(404).json({ error: "Invalid or expired manager invite" });
      }
      
      if (invite.claimedAt) {
        return res.status(400).json({ error: "This invite has already been claimed" });
      }
      
      // Verify user's mobile matches the invite
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      const normalizedUserMobile = normalizeMobile(user.mobile);
      if (normalizedUserMobile !== invite.mobile) {
        return res.status(403).json({ error: "This invite was sent to a different mobile number" });
      }
      
      const claimed = await storage.claimManagerInvite(token, userId);
      if (!claimed) {
        return res.status(500).json({ error: "Failed to claim manager invite" });
      }
      
      const community = await storage.getCommunity(invite.communityId);
      res.json({ 
        success: true, 
        message: `You are now a manager of ${community?.name}`,
        community
      });
    } catch (error) {
      console.error("Claim manager invite error:", error);
      res.status(500).json({ error: "Failed to claim manager invite" });
    }
  });

  // Get manager invite info (for claim page)
  app.get("/api/claim-manager/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const invite = await storage.getManagerInviteByToken(token);
      
      if (!invite) {
        return res.status(404).json({ error: "Invalid or expired manager invite" });
      }
      
      if (invite.claimedAt) {
        return res.status(400).json({ error: "This invite has already been claimed" });
      }
      
      const community = await storage.getCommunity(invite.communityId);
      res.json({
        communityName: community?.name,
        communityDescription: community?.description,
        expiresAt: invite.expiresAt,
      });
    } catch (error) {
      console.error("Get manager invite info error:", error);
      res.status(500).json({ error: "Failed to get invite info" });
    }
  });

  // SMS Logs endpoint for admin
  app.get("/api/admin/sms-logs", requireAdmin, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 100;
      const logs = await storage.getSmsLogs(limit);
      
      // Enrich with user info where available
      const allUsers = await storage.getAllUsers();
      const userMap = new Map(allUsers.map(u => [u.id, u]));
      
      const enrichedLogs = logs.map(log => {
        const user = log.userId ? userMap.get(log.userId) : null;
        return {
          ...log,
          userName: user ? `${user.firstName} ${user.lastName}` : null,
        };
      });
      
      res.json(enrichedLogs);
    } catch (error) {
      console.error("Admin get SMS logs error:", error);
      res.status(500).json({ error: "Failed to get SMS logs" });
    }
  });

  // Org Manager middleware
  app.get("/api/org/dashboard", requireOrgManager, async (req: any, res) => {
    try {
      const user = req.user;
      if (!user.organisationId) {
        return res.status(400).json({ error: "Not assigned to an organisation" });
      }
      
      const org = await storage.getOrganisation(user.organisationId);
      const stats = await storage.getOrganisationStats(user.organisationId);
      
      res.json({ organisation: org, stats });
    } catch (error) {
      console.error("Org dashboard error:", error);
      res.status(500).json({ error: "Failed to get dashboard" });
    }
  });

  // What a workplace manager is allowed to see of a member's check-in: the
  // traffic-light status and when it was posted, never the note or the photo.
  // Those are written for the person's own connections, not their employer.
  function forOrgManager(checkIn: import("@shared/schema").CheckIn) {
    const { note, imageUrl, ...safe } = checkIn;
    return safe;
  }

  app.get("/api/org/members", requireOrgManager, async (req: any, res) => {
    try {
      const user = req.user;
      if (!user.organisationId) {
        return res.status(400).json({ error: "Not assigned to an organisation" });
      }
      
      const members = await storage.getOrganisationMembers(user.organisationId);
      const checkIns = await storage.getOrganisationCheckIns(user.organisationId);

      const membersWithStatus = members.map(m => {
        const latestCheckIn = checkIns.find(c => c.userId === m.id);
        const { password, ...safeMember } = m;
        return {
          ...safeMember,
          latestCheckIn: latestCheckIn ? forOrgManager(latestCheckIn) : null,
        };
      });
      
      res.json(membersWithStatus);
    } catch (error) {
      console.error("Org members error:", error);
      res.status(500).json({ error: "Failed to get members" });
    }
  });

  app.get("/api/org/checkins", requireOrgManager, async (req: any, res) => {
    try {
      const user = req.user;
      if (!user.organisationId) {
        return res.status(400).json({ error: "Not assigned to an organisation" });
      }
      
      const checkIns = await storage.getOrganisationCheckIns(user.organisationId);
      const members = await storage.getOrganisationMembers(user.organisationId);
      
      const checkInsWithUser = checkIns.map(c => {
        const member = members.find(m => m.id === c.userId);
        return {
          ...forOrgManager(c),
          userName: member ? `${member.firstName} ${member.lastName}` : "Unknown",
        };
      });
      
      res.json(checkInsWithUser);
    } catch (error) {
      console.error("Org checkins error:", error);
      res.status(500).json({ error: "Failed to get check-ins" });
    }
  });

  app.delete("/api/org/members/:memberId", requireOrgManager, async (req: any, res) => {
    try {
      const user = req.user;
      const { memberId } = req.params;
      
      if (!user.organisationId) {
        return res.status(400).json({ error: "Not assigned to an organisation" });
      }
      
      const member = await storage.getUser(memberId);
      if (!member || member.organisationId !== user.organisationId) {
        return res.status(404).json({ error: "Member not found in your organisation" });
      }
      
      await storage.removeUserFromOrganisation(memberId);
      res.json({ success: true });
    } catch (error) {
      console.error("Remove member error:", error);
      res.status(500).json({ error: "Failed to remove member" });
    }
  });

  // Get current user's organisation
  app.get("/api/user/organisation", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user || !user.organisationId) {
        return res.json(null);
      }
      
      const org = await storage.getOrganisation(user.organisationId);
      if (!org) {
        return res.json(null);
      }
      
      res.json({ id: org.id, name: org.name, type: org.type });
    } catch (error) {
      console.error("Get user org error:", error);
      res.status(500).json({ error: "Failed to get organisation" });
    }
  });

  // Join organisation by invite code (for members)
  app.post("/api/org/join", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const { inviteCode } = req.body;
      if (!inviteCode) {
        return res.status(400).json({ error: "Invite code required" });
      }
      
      const org = await storage.getOrganisationByInviteCode(inviteCode.toUpperCase());
      if (!org) {
        return res.status(404).json({ error: "Invalid invite code" });
      }
      
      const user = await storage.getUser(userId);
      if (user?.organisationId) {
        return res.status(400).json({ error: "Already a member of an organisation" });
      }
      
      const updated = await storage.addUserToOrganisation(userId, org.id);
      res.json({ 
        success: true, 
        organisationId: org.id, 
        organisationName: org.name 
      });
    } catch (error) {
      console.error("Join org error:", error);
      res.status(500).json({ error: "Failed to join organisation" });
    }
  });

  // Leave organisation (for members)
  app.post("/api/org/leave", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user?.organisationId) {
        return res.status(400).json({ error: "Not a member of any organisation" });
      }
      
      if (user.role === "ORG_MANAGER") {
        return res.status(400).json({ error: "Managers cannot leave their organisation" });
      }
      
      await storage.removeUserFromOrganisation(userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Leave org error:", error);
      res.status(500).json({ error: "Failed to leave organisation" });
    }
  });

  // Reminder trigger endpoint (for scheduled cron jobs)
  app.post("/api/reminders/trigger", async (req, res) => {
    try {
      // This endpoint would be called by a scheduled job
      // For now, just acknowledge the request
      // In production, this would iterate through all users with reminders enabled for the current time
      const { time } = req.body;
      
      if (!time || !/^\d{2}:\d{2}$/.test(time)) {
        return res.status(400).json({ error: "Valid time in HH:mm format required" });
      }
      
      console.log(`Reminder trigger called for time: ${time}`);
      // TODO: In production, query users with this reminder time and send SMS
      
      res.json({ 
        success: true, 
        message: `Reminder trigger processed for ${time}`,
        note: "SMS reminders would be sent to users with this time configured"
      });
    } catch (error) {
      console.error("Reminder trigger error:", error);
      res.status(500).json({ error: "Failed to process reminder trigger" });
    }
  });

  // ==================== NOTIFICATION INBOX ROUTES ====================
  
  // Get user's in-app notifications
  app.get("/api/notifications", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const notifications = await storage.getInAppNotificationsForUser(userId);
      const unreadCount = await storage.getUnreadNotificationCount(userId);
      
      res.json({ notifications, unreadCount });
    } catch (error) {
      console.error("Get notifications error:", error);
      res.status(500).json({ error: "Failed to get notifications" });
    }
  });
  
  // Get unread notification count
  app.get("/api/notifications/unread-count", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const count = await storage.getUnreadNotificationCount(userId);
      res.json({ count });
    } catch (error) {
      console.error("Get unread count error:", error);
      res.status(500).json({ error: "Failed to get unread count" });
    }
  });
  
  // Mark notification as read
  app.post("/api/notifications/:id/read", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const notification = await storage.markNotificationAsRead(req.params.id, userId);
      if (!notification) {
        return res.status(404).json({ error: "Notification not found" });
      }
      
      res.json(notification);
    } catch (error) {
      console.error("Mark notification read error:", error);
      res.status(500).json({ error: "Failed to mark notification as read" });
    }
  });
  
  // Mark all notifications as read
  app.post("/api/notifications/read-all", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      await storage.markAllNotificationsAsRead(userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Mark all read error:", error);
      res.status(500).json({ error: "Failed to mark all as read" });
    }
  });
  
  // Delete a notification
  app.delete("/api/notifications/:id", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      await storage.deleteInAppNotification(req.params.id, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete notification error:", error);
      res.status(500).json({ error: "Failed to delete notification" });
    }
  });

  // ==================== SYSTEM SETTINGS ROUTES ====================
  
  // Public endpoint: Get default theme (no auth required)
  app.get("/api/system/default-theme", async (req, res) => {
    try {
      const defaultTheme = await storage.getSystemSetting("default_theme");
      res.json({ defaultTheme: defaultTheme || "system" });
    } catch (error) {
      console.error("Get default theme error:", error);
      res.json({ defaultTheme: "system" }); // Fallback to system
    }
  });

  // ==================== PLATFORM ADMIN ACCOUNTS ====================
  //
  // Admin accounts are deliberately filtered out of /api/admin/users so they
  // don't skew the statistics, which previously left the console with no view
  // of who holds admin at all. These three routes are that view: list, demote,
  // and change your own password.

  app.get("/api/admin/admins", requireAdmin, async (req, res) => {
    try {
      const allUsers = await storage.getAllUsersIncludingAdmins();
      const admins = allUsers
        .filter(u => u.role === "ADMIN")
        .map(({ password, ...safe }) => ({
          ...safe,
          isCurrentUser: safe.id === req.userId,
          // Flags the account that still has the password that used to be
          // reseeded on every boot, so the console can nag about it.
          usingLegacyDefaultPassword: false as boolean,
        }));

      // Checked per account rather than trusted from the log line at boot.
      for (const admin of admins) {
        const full = allUsers.find(u => u.id === admin.id);
        if (!full) continue;
        admin.usingLegacyDefaultPassword = isHashed(full.password)
          ? await verifyPassword("Admin123!", full.password)
          : full.password === "Admin123!";
      }

      res.json(admins);
    } catch (error) {
      console.error("Get admins error:", error);
      res.status(500).json({ error: "Failed to get admin accounts" });
    }
  });

  // Change your own admin password. Requires the current password, so a stolen
  // session alone can't lock the real owner out.
  app.post("/api/admin/change-password", requireAdmin, async (req, res) => {
    try {
      const userId = req.userId!;
      const { currentPassword, newPassword } = req.body;

      if (!currentPassword || !newPassword) {
        return res
          .status(400)
          .json({ error: "Both the current and the new password are required" });
      }
      if (typeof newPassword !== "string" || newPassword.length < 12) {
        return res
          .status(400)
          .json({ error: "The new password must be at least 12 characters" });
      }
      if (newPassword === currentPassword) {
        return res
          .status(400)
          .json({ error: "The new password must be different from the current one" });
      }
      if (newPassword === "Admin123!") {
        return res
          .status(400)
          .json({ error: "That password was published in the repository. Choose another." });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const currentValid = isHashed(user.password)
        ? await verifyPassword(currentPassword, user.password)
        : user.password === currentPassword;
      if (!currentValid) {
        return res.status(401).json({ error: "Your current password isn't right" });
      }

      await storage.updateUserPassword(user.id, await hashPassword(newPassword));
      console.log(`[ADMIN] Admin ${user.id} changed their own password`);
      res.json({ success: true });
    } catch (error) {
      console.error("Admin change password error:", error);
      res.status(500).json({ error: "Failed to change password" });
    }
  });

  // Demote another admin back to a normal account. The generic user PATCH
  // refuses to touch admin accounts, so without this a promotion would be
  // irreversible from the console.
  app.post("/api/admin/admins/:id/demote", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;

      if (id === req.userId) {
        return res.status(400).json({
          error: "You can't remove your own admin access. Ask another admin to do it.",
        });
      }

      const target = await storage.getUser(id);
      if (!target || target.role !== "ADMIN") {
        return res.status(404).json({ error: "Admin account not found" });
      }

      // The bootstrap account is what ensureAdminUser recreates and what the
      // recovery path via ADMIN_PASSWORD targets. Demoting it strands that path.
      if (target.username === "admin") {
        return res.status(400).json({
          error:
            "The built-in 'admin' account can't be demoted — it's the recovery account. " +
            "Change its password instead.",
        });
      }

      const allUsers = await storage.getAllUsersIncludingAdmins();
      if (allUsers.filter(u => u.role === "ADMIN").length <= 1) {
        return res.status(400).json({ error: "You can't remove the last platform admin" });
      }

      const updated = await storage.updateUser(id, { role: "INDIVIDUAL" });
      if (!updated) {
        return res.status(500).json({ error: "Failed to update user" });
      }
      console.warn(`[ADMIN] User ${id} demoted from platform admin by ${req.userId}`);
      res.json({ success: true });
    } catch (error) {
      console.error("Demote admin error:", error);
      res.status(500).json({ error: "Failed to remove admin access" });
    }
  });

  // Admin: Get all system settings
  app.get("/api/admin/system-settings", requireAdmin, async (req, res) => {
    try {
      const settings = await storage.getAllSystemSettings();
      res.json(settings);
    } catch (error) {
      console.error("Get system settings error:", error);
      res.status(500).json({ error: "Failed to get system settings" });
    }
  });

  // Admin: Update a system setting
  app.put("/api/admin/system-settings/:key", requireAdmin, async (req, res) => {
    try {
      const { key } = req.params;
      const { value } = req.body;
      
      if (!value || typeof value !== "string") {
        return res.status(400).json({ error: "Value is required" });
      }
      
      // Validate specific settings
      if (key === "default_theme" && !["system", "light", "dark"].includes(value)) {
        return res.status(400).json({ error: "Invalid theme value. Must be system, light, or dark" });
      }
      
      await storage.setSystemSetting(key, value);
      res.json({ key, value });
    } catch (error) {
      console.error("Update system setting error:", error);
      res.status(500).json({ error: "Failed to update system setting" });
    }
  });

  // ==================== ADMIN DISCOUNT CODES ROUTES ====================
  
  // Get all discount codes (admin only)
  app.get("/api/admin/discount-codes", requireAdmin, async (req, res) => {
    try {
      const codes = await storage.getAllDiscountCodes();
      res.json(codes);
    } catch (error) {
      console.error("Get discount codes error:", error);
      res.status(500).json({ error: "Failed to get discount codes" });
    }
  });

  // Create a new discount code (admin only)
  //
  // Closed off deliberately. Discount codes are only ever applied and counted
  // inside the Stripe checkout webhook, and web purchasing has been retired —
  // subscriptions are sold as in-app purchases through the App Store and Play
  // Store via RevenueCat, which never sees these codes. A code created here
  // would reduce nobody's price, so the form used to accept input and produce
  // something inert.
  //
  // Listing, deactivating and deleting stay available for the grandfathered
  // Stripe subscribers who still have live codes.
  app.post("/api/admin/discount-codes", requireAdmin, async (req, res) => {
    try {
      const userId = req.userId!;
      const { code, percentOff, description, maxUses, validFrom, validUntil, isActive } = req.body;

      // 410 Gone rather than 403: the capability existed and has been withdrawn.
      // ALLOW_LEGACY_STRIPE_DISCOUNTS=true reopens it if a grandfathered Stripe
      // subscriber genuinely needs a new code.
      if (process.env.ALLOW_LEGACY_STRIPE_DISCOUNTS !== "true") {
        return res.status(410).json({
          error:
            "Discount codes only apply to Stripe web checkout, which has been retired. " +
            "A code created here would not reduce anyone's price. Use promotional offers " +
            "in App Store Connect and promo codes in Google Play Console instead, or set a " +
            "user's trial end date forward in the Users tab to give one person free access.",
          code: "DISCOUNTS_LEGACY_ONLY",
        });
      }

      if (!code || !percentOff) {
        return res.status(400).json({ error: "Code and percentage are required" });
      }

      if (percentOff < 1 || percentOff > 100) {
        return res.status(400).json({ error: "Percentage must be between 1 and 100" });
      }

      // Check if code already exists
      const existing = await storage.getDiscountCodeByCode(code);
      if (existing) {
        return res.status(400).json({ error: "Discount code already exists" });
      }

      // Create Stripe coupon and promotion code
      let stripeCouponId: string | undefined;
      let stripePromotionCodeId: string | undefined;
      
      try {
        const { stripe } = await import("./stripe");
        if (stripe) {
          // Create Stripe coupon
          const coupon = await stripe.coupons.create({
            percent_off: percentOff,
            duration: 'forever',
            metadata: { code: code.toUpperCase() }
          });
          stripeCouponId = coupon.id;

          // Create promotion code using new API format
          const promoParams: any = {
            promotion: {
              type: 'coupon',
              coupon: coupon.id
            },
            code: code.toUpperCase(),
            active: isActive !== false,
          };
          if (maxUses) {
            promoParams.max_redemptions = maxUses;
          }
          if (validUntil) {
            promoParams.expires_at = Math.floor(new Date(validUntil).getTime() / 1000);
          }
          const promotionCode = await stripe.promotionCodes.create(promoParams);
          stripePromotionCodeId = promotionCode.id;
        }
      } catch (stripeError) {
        console.error("[STRIPE] Failed to create coupon:", stripeError);
        // Continue without Stripe integration - code will work locally
      }

      const discountCode = await storage.createDiscountCode({
        code: code.toUpperCase(),
        percentOff,
        description: description || null,
        maxUses: maxUses || null,
        validFrom: validFrom ? new Date(validFrom) : null,
        validUntil: validUntil ? new Date(validUntil) : null,
        isActive: isActive !== false,
        stripeCouponId: stripeCouponId || null,
        stripePromotionCodeId: stripePromotionCodeId || null,
        createdBy: userId,
      });

      res.json(discountCode);
    } catch (error) {
      console.error("Create discount code error:", error);
      res.status(500).json({ error: "Failed to create discount code" });
    }
  });

  // Update a discount code (admin only)
  app.patch("/api/admin/discount-codes/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { isActive, maxUses, validUntil } = req.body;

      const discountCode = await storage.getDiscountCodeById(id);
      if (!discountCode) {
        return res.status(404).json({ error: "Discount code not found" });
      }

      // Update Stripe promotion code if exists
      if (discountCode.stripePromotionCodeId && isActive !== undefined) {
        try {
          const { stripe } = await import("./stripe");
          if (stripe) {
            await stripe.promotionCodes.update(discountCode.stripePromotionCodeId, {
              active: isActive
            });
          }
        } catch (stripeError) {
          console.error("[STRIPE] Failed to update promotion code:", stripeError);
        }
      }

      const updated = await storage.updateDiscountCode(id, {
        isActive: isActive !== undefined ? isActive : discountCode.isActive,
        maxUses: maxUses !== undefined ? maxUses : discountCode.maxUses,
        validUntil: validUntil ? new Date(validUntil) : discountCode.validUntil,
      });

      res.json(updated);
    } catch (error) {
      console.error("Update discount code error:", error);
      res.status(500).json({ error: "Failed to update discount code" });
    }
  });

  // Delete a discount code (admin only)
  app.delete("/api/admin/discount-codes/:id", requireAdmin, async (req, res) => {
    try {
      const discountCode = await storage.getDiscountCodeById(req.params.id);
      if (!discountCode) {
        return res.status(404).json({ error: "Discount code not found" });
      }

      // Deactivate Stripe promotion code if exists
      if (discountCode.stripePromotionCodeId) {
        try {
          const { stripe } = await import("./stripe");
          if (stripe) {
            await stripe.promotionCodes.update(discountCode.stripePromotionCodeId, {
              active: false
            });
          }
        } catch (stripeError) {
          console.error("[STRIPE] Failed to deactivate promotion code:", stripeError);
        }
      }

      await storage.deleteDiscountCode(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete discount code error:", error);
      res.status(500).json({ error: "Failed to delete discount code" });
    }
  });

  // Sync a discount code to Stripe (admin only)
  app.post("/api/admin/discount-codes/:id/sync-stripe", requireAdmin, async (req, res) => {
    try {
      console.log(`[STRIPE SYNC] Starting sync for discount code ID: ${req.params.id}`);
      
      const discountCode = await storage.getDiscountCodeById(req.params.id);
      if (!discountCode) {
        console.log(`[STRIPE SYNC] Discount code not found: ${req.params.id}`);
        return res.status(404).json({ error: "Discount code not found" });
      }

      console.log(`[STRIPE SYNC] Found discount code: ${discountCode.code}, percentOff: ${discountCode.percentOff}`);

      // If already has Stripe IDs, return success
      if (discountCode.stripePromotionCodeId) {
        console.log(`[STRIPE SYNC] Already synced: ${discountCode.stripePromotionCodeId}`);
        return res.json({ 
          success: true, 
          message: "Already synced to Stripe",
          stripePromotionCodeId: discountCode.stripePromotionCodeId 
        });
      }

      const { stripe } = await import("./stripe");
      if (!stripe) {
        console.log(`[STRIPE SYNC] Stripe not configured`);
        return res.status(500).json({ error: "Stripe is not configured. Please ensure STRIPE_SECRET_KEY is set." });
      }

      let stripeCouponId: string;
      let stripePromotionCodeId: string;

      // First, check if a promotion code with this name already exists in Stripe
      console.log(`[STRIPE SYNC] Checking for existing promotion code: ${discountCode.code}`);
      
      const existingPromoCodes = await stripe.promotionCodes.list({
        code: discountCode.code,
        limit: 1
      });
      
      console.log(`[STRIPE SYNC] Found ${existingPromoCodes.data.length} existing codes`);
      
      if (existingPromoCodes.data.length > 0) {
        // Use existing promotion code
        const existingPromo = existingPromoCodes.data[0] as any;
        stripeCouponId = typeof existingPromo.coupon === 'string' ? existingPromo.coupon : existingPromo.coupon.id;
        stripePromotionCodeId = existingPromo.id;
        
        console.log(`[STRIPE SYNC] Using existing promotion code ${stripePromotionCodeId}`);
      } else {
        // Create new Stripe coupon
        console.log(`[STRIPE SYNC] Creating new coupon with ${discountCode.percentOff}% off`);
        const coupon = await stripe.coupons.create({
          percent_off: discountCode.percentOff,
          duration: 'forever',
          metadata: { code: discountCode.code }
        });
        stripeCouponId = coupon.id;
        console.log(`[STRIPE SYNC] Created coupon: ${coupon.id}`);

        // Create promotion code using the new API format
        console.log(`[STRIPE SYNC] Creating promotion code: ${discountCode.code}`);
        const promoParams: any = {
          promotion: {
            type: 'coupon',
            coupon: coupon.id
          },
          code: discountCode.code,
          active: discountCode.isActive,
        };
        if (discountCode.maxUses) {
          promoParams.max_redemptions = discountCode.maxUses;
        }
        if (discountCode.validUntil) {
          promoParams.expires_at = Math.floor(new Date(discountCode.validUntil).getTime() / 1000);
        }
        const promotionCode = await stripe.promotionCodes.create(promoParams);
        stripePromotionCodeId = promotionCode.id;
        
        console.log(`[STRIPE SYNC] Created promotion code ${stripePromotionCodeId}`);
      }

      // Update database with Stripe IDs
      console.log(`[STRIPE SYNC] Updating database with Stripe IDs`);
      await storage.updateDiscountCode(discountCode.id, {
        stripeCouponId,
        stripePromotionCodeId
      });

      console.log(`[STRIPE SYNC] Sync complete for ${discountCode.code}`);
      res.json({ 
        success: true, 
        message: "Synced to Stripe",
        stripeCouponId,
        stripePromotionCodeId
      });
    } catch (error: any) {
      console.error("[STRIPE SYNC] Error:", error);
      console.error("[STRIPE SYNC] Error stack:", error.stack);
      res.status(500).json({ 
        error: error.message || "Failed to sync discount code to Stripe",
        details: error.type || error.code || "Unknown error"
      });
    }
  });

  // Validate a discount code (any authenticated user)
  app.post("/api/billing/validate-discount", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { code } = req.body;
      if (!code) {
        return res.status(400).json({ error: "Discount code is required" });
      }

      const discountCode = await storage.getDiscountCodeByCode(code);
      if (!discountCode) {
        return res.status(404).json({ error: "Invalid discount code", valid: false });
      }

      // Check if code is active
      if (!discountCode.isActive) {
        return res.status(400).json({ error: "This discount code is no longer active", valid: false });
      }

      // Check if code has reached max uses
      if (discountCode.maxUses && discountCode.usedCount >= discountCode.maxUses) {
        return res.status(400).json({ error: "This discount code has reached its usage limit", valid: false });
      }

      // Check if code is within valid date range
      const now = new Date();
      if (discountCode.validFrom && new Date(discountCode.validFrom) > now) {
        return res.status(400).json({ error: "This discount code is not yet valid", valid: false });
      }
      if (discountCode.validUntil && new Date(discountCode.validUntil) < now) {
        return res.status(400).json({ error: "This discount code has expired", valid: false });
      }

      res.json({
        valid: true,
        percentOff: discountCode.percentOff,
        code: discountCode.code,
        stripePromotionCodeId: discountCode.stripePromotionCodeId,
      });
    } catch (error) {
      console.error("Validate discount code error:", error);
      res.status(500).json({ error: "Failed to validate discount code" });
    }
  });

  // ==================== ADMIN NOTIFICATION RULES ROUTES ====================
  
  // Get all notification rules (admin only)
  // What the server thinks the time is, so the console can label scheduled
  // times with the zone actually in force instead of hard-coding "GMT".
  app.get("/api/admin/server-time", requireAdmin, async (_req, res) => {
    res.json({
      ukTime: getUkTimeString(),
      timeZone: "Europe/London",
      abbreviation: getUkTimeZoneAbbreviation(),
      isSummerTime: isUkSummerTime(),
      utcTime: new Date().toISOString(),
    });
  });

  app.get("/api/admin/notification-rules", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
      const rules = await storage.getNotificationRules();
      res.json(rules);
    } catch (error) {
      console.error("Get notification rules error:", error);
      res.status(500).json({ error: "Failed to get notification rules" });
    }
  });
  
  // Get a specific notification rule
  app.get("/api/admin/notification-rules/:alertType", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
      const rule = await storage.getNotificationRule(req.params.alertType);
      if (!rule) {
        return res.status(404).json({ error: "Rule not found" });
      }
      
      res.json(rule);
    } catch (error) {
      console.error("Get notification rule error:", error);
      res.status(500).json({ error: "Failed to get notification rule" });
    }
  });
  
  // Update a notification rule (admin only)
  app.patch("/api/admin/notification-rules/:alertType", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
      const updates = notificationRuleUpdateSchema.parse(req.body);
      const rule = await storage.upsertNotificationRule(req.params.alertType, {
        ...updates,
        updatedByAdminId: userId,
      });
      
      res.json(rule);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0].message });
      }
      console.error("Update notification rule error:", error);
      res.status(500).json({ error: "Failed to update notification rule" });
    }
  });
  
  // Manually trigger daily reminders (admin only)
  app.post("/api/admin/trigger-daily-reminders", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
      // Dry run by default is not possible without breaking older admin builds
      // that POST with no body, so the live send stays the default and the
      // preview is opt-in. The console always previews first.
      if (req.body?.dryRun === true) {
        const preview = await previewDailyReminders();
        return res.json({ success: true, ...preview });
      }

      const result = await runManualDailyReminders();
      console.warn(
        `[ADMIN] Live daily reminders triggered by ${req.userId}: ` +
          `processed ${result.processed}, sent ${result.sent}`
      );
      res.json({ success: true, dryRun: false, ...result });
    } catch (error) {
      console.error("Trigger daily reminders error:", error);
      res.status(500).json({ error: "Failed to trigger daily reminders" });
    }
  });
  
  // Manually trigger missed check-in alerts (admin only)
  app.post("/api/admin/trigger-missed-checkin-alerts", async (req, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      
      if (!user || user.role !== "ADMIN") {
        return res.status(403).json({ error: "Admin access required" });
      }
      
      if (req.body?.dryRun === true) {
        const preview = await previewMissedCheckInAlerts();
        return res.json({ success: true, ...preview });
      }

      const result = await runManualMissedCheckInAlerts();
      console.warn(
        `[ADMIN] Live missed check-in alerts triggered by ${req.userId}: ` +
          `processed ${result.processed}, sent ${result.sent}`
      );
      res.json({ success: true, dryRun: false, ...result });
    } catch (error) {
      console.error("Trigger missed check-in alerts error:", error);
      res.status(500).json({ error: "Failed to trigger missed check-in alerts" });
    }
  });

  // ==================== MESSAGE TEMPLATES API ENDPOINTS ====================
  
  // Get all message templates (admin only)
  app.get("/api/admin/message-templates", requireAdmin, async (req, res) => {
    try {
      const templates = await storage.getAllMessageTemplates();
      res.json(templates);
    } catch (error) {
      console.error("Get message templates error:", error);
      res.status(500).json({ error: "Failed to get message templates" });
    }
  });

  // Get single message template by type (admin only)
  app.get("/api/admin/message-templates/:type", requireAdmin, async (req, res) => {
    try {
      const { type } = req.params;
      const template = await storage.getMessageTemplate(type);
      
      if (!template) {
        return res.status(404).json({ error: "Template not found" });
      }
      
      res.json(template);
    } catch (error) {
      console.error("Get message template error:", error);
      res.status(500).json({ error: "Failed to get message template" });
    }
  });

  // Update message template (admin only)
  app.patch("/api/admin/message-templates/:type", requireAdmin, async (req, res) => {
    try {
      const { type } = req.params;
      const userId = req.userId;
      const { template: templateText, isActive } = req.body;
      
      const existing = await storage.getMessageTemplate(type);
      if (!existing) {
        return res.status(404).json({ error: "Template not found" });
      }
      
      const updates: any = { updatedBy: userId };
      if (templateText !== undefined) updates.template = templateText;
      if (isActive !== undefined) updates.isActive = isActive;
      
      const updated = await storage.updateMessageTemplate(type, updates);
      res.json(updated);
    } catch (error) {
      console.error("Update message template error:", error);
      res.status(500).json({ error: "Failed to update message template" });
    }
  });

  // Reset template to default (admin only)
  app.post("/api/admin/message-templates/:type/reset", requireAdmin, async (req, res) => {
    try {
      const { type } = req.params;
      const userId = req.userId;
      
      const existing = await storage.getMessageTemplate(type);
      if (!existing) {
        return res.status(404).json({ error: "Template not found" });
      }
      
      const updated = await storage.updateMessageTemplate(type, {
        template: existing.defaultTemplate,
        updatedBy: userId,
      });
      
      res.json(updated);
    } catch (error) {
      console.error("Reset message template error:", error);
      res.status(500).json({ error: "Failed to reset message template" });
    }
  });

  // Admin: Clear all user data (except admin)
  // How recent a backup has to be for the wipe to accept it. Long enough to
  // download the file and read the confirmation dialog, short enough that a
  // backup from last month doesn't authorise today's deletion.
  const BACKUP_FRESHNESS_MS = 60 * 60 * 1000; // 1 hour

  // Tells the console whether a backup exists and how old it is, so the danger
  // zone can show the state before anything is typed.
  app.get("/api/admin/backup-status", requireAdmin, async (_req, res) => {
    try {
      const lastBackupAt = await storage.getSystemSetting("last_backup_at");
      const lastBackupBy = await storage.getSystemSetting("last_backup_by");

      const ageMs = lastBackupAt ? Date.now() - new Date(lastBackupAt).getTime() : null;
      res.json({
        lastBackupAt,
        lastBackupBy,
        ageMs,
        isFresh: ageMs !== null && ageMs >= 0 && ageMs < BACKUP_FRESHNESS_MS,
        freshnessWindowMs: BACKUP_FRESHNESS_MS,
      });
    } catch (error) {
      console.error("Backup status error:", error);
      res.status(500).json({ error: "Failed to read backup status" });
    }
  });

  app.post("/api/admin/clear-user-data", requireAdmin, async (req, res) => {
    try {
      // This deletes every account, every check-in and every subscription, and
      // it used to do so with no backup, no export and no recovery — two taps
      // from the daily statistics screen. It now refuses unless a full backup
      // was downloaded in the last hour.
      //
      // `skipBackup` is the deliberate override for wiping a test database that
      // has nothing worth keeping. It has to be sent explicitly; the console
      // makes you tick a separate box for it.
      const skipBackup = req.body?.skipBackup === true;

      if (!skipBackup) {
        const lastBackupAt = await storage.getSystemSetting("last_backup_at");
        const ageMs = lastBackupAt ? Date.now() - new Date(lastBackupAt).getTime() : null;
        const isFresh = ageMs !== null && ageMs >= 0 && ageMs < BACKUP_FRESHNESS_MS;

        if (!isFresh) {
          return res.status(412).json({
            error: lastBackupAt
              ? "The last backup is too old to cover this wipe. Download a fresh backup first."
              : "No backup has ever been taken. Download a backup before wiping user data.",
            code: "BACKUP_REQUIRED",
            lastBackupAt,
          });
        }
      }

      const result = await storage.clearAllUserData();
      console.warn(
        `[ADMIN] Clear user data by ${req.userId}: deleted ${result.deletedUsers} users` +
          (skipBackup ? " (backup requirement explicitly skipped)" : "")
      );

      // A backup taken before this wipe describes a database that no longer
      // exists, so it must not also authorise the next one.
      await storage.setSystemSetting("last_backup_at", "");

      res.json({ success: true, deletedUsers: result.deletedUsers });
    } catch (error) {
      console.error("Clear user data error:", error);
      res.status(500).json({ error: "Failed to clear user data" });
    }
  });

  // ==================== BILLING API ENDPOINTS ====================

  // Import stripe helpers dynamically
  const stripeModule = await import("./stripe");
  const { 
    stripe,
    createStripeCustomer, 
    getOrCreateStripeCustomer,
    hasPaymentMethod, 
    createSetupSession, 
    createSubscriptionCheckoutSession,
    createSponsoredSubscription,
    mapStripeStatusToDbStatus,
    verifyWebhookSignature,
    TRIAL_DAYS,
    getPlanDescription,
  } = stripeModule;

  // Helper to check if Stripe is configured
  const isStripeConfigured = () => {
    return !!process.env.STRIPE_SECRET_KEY && !!stripe;
  };

  // Sponsor billing setup - create setup session for payment method
  app.post("/api/billing/sponsor/setup-session", async (req, res) => {
    try {
      if (!isStripeConfigured()) {
        return res.status(503).json({ error: "Billing is not configured. Please contact support." });
      }
      
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Get or create Stripe customer
      const customerId = await getOrCreateStripeCustomer(
        user.stripeCustomerId,
        user.email,
        `${user.firstName} ${user.lastName}`,
        userId
      );
      
      if (!customerId) {
        return res.status(500).json({ error: "Failed to create Stripe customer" });
      }
      
      // Update user with Stripe customer ID if needed
      if (!user.stripeCustomerId) {
        await storage.updateUserStripeCustomerId(userId, customerId);
      }
      
      const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
      const session = await createSetupSession(
        customerId,
        `${baseUrl}/invite?billing_setup=success`,
        `${baseUrl}/invite?billing_setup=cancelled`
      );
      
      if (!session) {
        return res.status(500).json({ error: "Failed to create setup session" });
      }
      
      res.json({ checkout_url: session.url });
    } catch (error) {
      console.error("[BILLING] Sponsor setup session error:", error);
      res.status(500).json({ error: "Failed to create billing setup session" });
    }
  });

  // Check if sponsor has payment method on file
  app.get("/api/billing/sponsor/has-payment-method", async (req, res) => {
    try {
      if (!isStripeConfigured()) {
        return res.json({ hasPaymentMethod: false });
      }
      
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user?.stripeCustomerId) {
        return res.json({ hasPaymentMethod: false });
      }
      
      const hasMethod = await hasPaymentMethod(user.stripeCustomerId);
      res.json({ hasPaymentMethod: hasMethod });
    } catch (error) {
      console.error("[BILLING] Check payment method error:", error);
      res.status(500).json({ error: "Failed to check payment method" });
    }
  });

  // Self-paid checkout session
  app.post("/api/billing/self/checkout-session", async (req, res) => {
    console.log("[BILLING] Checkout session request received");
    try {
      if (!isStripeConfigured()) {
        console.log("[BILLING] Stripe not configured");
        return res.status(503).json({ error: "Billing is not configured. Please contact support." });
      }
      
      const userId = req.userId;
      if (!userId) {
        console.log("[BILLING] No user ID provided");
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const { plan, discountCode } = req.body;
      console.log(`[BILLING] Creating checkout for user ${userId}, plan: ${plan}, discountCode: ${discountCode || 'none'}`);
      const validPlans = ["INDIVIDUAL", "FAMILY", "MONTHLY_2", "ANNUAL_20"];
      if (!validPlans.includes(plan)) {
        console.log(`[BILLING] Invalid plan: ${plan}`);
        return res.status(400).json({ error: "Invalid plan. Must be INDIVIDUAL or FAMILY" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const existingSubCheck = await storage.getSubscriptionByUser(userId);
      if (existingSubCheck && (existingSubCheck.status === "ACTIVE" || existingSubCheck.status === "TRIALING")) {
        console.log(`[BILLING] User ${userId} already has active subscription ${existingSubCheck.id}, blocking duplicate checkout`);
        return res.status(400).json({ error: "You already have an active subscription" });
      }
      
      // Validate and get promotion code ID if discount code provided
      let promotionCodeId: string | undefined;
      let discountCodeId: string | undefined;
      if (discountCode) {
        console.log(`[BILLING] Looking up discount code: ${discountCode}`);
        const discountCodeRecord = await storage.getDiscountCodeByCode(discountCode);
        console.log(`[BILLING] Discount code record:`, discountCodeRecord ? {
          code: discountCodeRecord.code,
          stripePromotionCodeId: discountCodeRecord.stripePromotionCodeId,
          isActive: discountCodeRecord.isActive
        } : 'not found');
        if (discountCodeRecord && discountCodeRecord.isActive) {
          // Check usage limits
          if (discountCodeRecord.maxUses && discountCodeRecord.usedCount >= discountCodeRecord.maxUses) {
            return res.status(400).json({ error: "This discount code has reached its usage limit" });
          }
          // Check date validity
          const now = new Date();
          if (discountCodeRecord.validFrom && new Date(discountCodeRecord.validFrom) > now) {
            return res.status(400).json({ error: "This discount code is not yet valid" });
          }
          if (discountCodeRecord.validUntil && new Date(discountCodeRecord.validUntil) < now) {
            return res.status(400).json({ error: "This discount code has expired" });
          }
          
          // If Stripe promotion code doesn't exist, create it on the fly
          if (!discountCodeRecord.stripePromotionCodeId) {
            console.log(`[BILLING] No Stripe promotion code found, creating one for ${discountCode}`);
            try {
              const { stripe } = await import("./stripe");
              if (stripe) {
                const coupon = await stripe.coupons.create({
                  percent_off: discountCodeRecord.percentOff,
                  duration: 'forever',
                  metadata: { code: discountCodeRecord.code }
                });
                
                // Create promotion code using new API format
                const promoParams: any = {
                  promotion: {
                    type: 'coupon',
                    coupon: coupon.id
                  },
                  code: discountCodeRecord.code,
                  active: true,
                };
                if (discountCodeRecord.maxUses) {
                  promoParams.max_redemptions = discountCodeRecord.maxUses;
                }
                if (discountCodeRecord.validUntil) {
                  promoParams.expires_at = Math.floor(new Date(discountCodeRecord.validUntil).getTime() / 1000);
                }
                const promoCode = await stripe.promotionCodes.create(promoParams);
                
                // Update the discount code record with Stripe IDs
                await storage.updateDiscountCode(discountCodeRecord.id, {
                  stripeCouponId: coupon.id,
                  stripePromotionCodeId: promoCode.id
                });
                
                promotionCodeId = promoCode.id;
                console.log(`[BILLING] Created Stripe promotion code ${promoCode.id} for ${discountCode}`);
              }
            } catch (stripeError) {
              console.error("[BILLING] Failed to create Stripe coupon on the fly:", stripeError);
            }
          } else {
            promotionCodeId = discountCodeRecord.stripePromotionCodeId;
            
            // Verify existing coupon has duration 'forever' - fix if it's 'once'
            if (discountCodeRecord.stripeCouponId) {
              try {
                const { stripe } = await import("./stripe");
                if (stripe) {
                  const existingCoupon = await stripe.coupons.retrieve(discountCodeRecord.stripeCouponId);
                  if (existingCoupon.duration !== 'forever') {
                    console.log(`[BILLING] WARNING: Coupon ${discountCodeRecord.stripeCouponId} has duration '${existingCoupon.duration}', recreating as 'forever'`);
                    const newCoupon = await stripe.coupons.create({
                      percent_off: discountCodeRecord.percentOff,
                      duration: 'forever',
                      metadata: { code: discountCodeRecord.code }
                    });
                    const newPromo = await stripe.promotionCodes.create({
                      coupon: newCoupon.id,
                      code: discountCodeRecord.code + '_V2',
                      active: true,
                    } as any);
                    await storage.updateDiscountCode(discountCodeRecord.id, {
                      stripeCouponId: newCoupon.id,
                      stripePromotionCodeId: newPromo.id,
                    });
                    promotionCodeId = newPromo.id;
                    console.log(`[BILLING] Recreated coupon as 'forever': ${newCoupon.id}, promo: ${newPromo.id}`);
                    // Deactivate old promotion code
                    try {
                      await stripe.promotionCodes.update(discountCodeRecord.stripePromotionCodeId!, { active: false });
                    } catch (e) {
                      console.log(`[BILLING] Could not deactivate old promo code`);
                    }
                  }
                }
              } catch (couponErr) {
                console.error(`[BILLING] Could not verify coupon duration:`, couponErr);
              }
            }
          }
          
          discountCodeId = discountCodeRecord.id;
          console.log(`[BILLING] Applying discount code ${discountCode}, promotion ID: ${promotionCodeId}`);
        }
      }
      
      // Get or create Stripe customer
      const customerId = await getOrCreateStripeCustomer(
        user.stripeCustomerId,
        user.email,
        `${user.firstName} ${user.lastName}`,
        userId
      );
      
      if (!customerId) {
        return res.status(500).json({ error: "Failed to create Stripe customer" });
      }
      
      // Update user with Stripe customer ID if needed
      if (!user.stripeCustomerId) {
        await storage.updateUserStripeCustomerId(userId, customerId);
      }
      
      const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
      const session = await createSubscriptionCheckoutSession(
        customerId,
        plan,
        userId,
        `${baseUrl}/check-in?payment=success`,
        `${baseUrl}/choose-plan?payment=cancelled`,
        promotionCodeId
      );
      
      if (!session) {
        console.log("[BILLING] Session creation returned null");
        return res.status(500).json({ error: "Failed to create checkout session" });
      }
      
      console.log(`[BILLING] Checkout session created: ${session.id}, URL: ${session.url}`);
      res.json({ checkout_url: session.url });
    } catch (error) {
      console.error("[BILLING] Self checkout session error:", error);
      res.status(500).json({ error: "Failed to create checkout session" });
    }
  });

  // Invite lookup during signup (get invite details by token/ID)
  app.get("/api/invites/:inviteId/billing", async (req, res) => {
    try {
      const inviteId = req.params.inviteId;
      const invite = await storage.getPendingInvite(inviteId);
      
      if (!invite) {
        return res.status(404).json({ error: "Invite not found" });
      }
      
      if (invite.status !== "PENDING") {
        return res.status(400).json({ error: "Invite has already been used or expired" });
      }
      
      // Check if this is a sponsored invite
      const commitment = await storage.getSponsorshipCommitmentByInvite(inviteId);
      const sponsor = commitment ? await storage.getUser(commitment.sponsorUserId) : null;
      
      res.json({
        token: inviteId,
        target_mobile_e164: invite.targetMobileE164,
        status: invite.status,
        expires_at: invite.expiresAt,
        sponsored: !!commitment,
        sponsor_display_name: sponsor ? `${sponsor.firstName}` : null,
        plan: commitment?.plan || "ANNUAL_20",
        trial_days: TRIAL_DAYS,
      });
    } catch (error) {
      console.error("[BILLING] Invite lookup error:", error);
      res.status(500).json({ error: "Failed to lookup invite" });
    }
  });

  // Complete signup with billing (handles both self-paid and sponsored)
  app.post("/api/signup/complete", async (req, res) => {
    try {
      if (!isStripeConfigured()) {
        return res.status(503).json({ error: "Billing is not configured. Please contact support." });
      }
      
      const { invite_token, first_name, last_name, email, plan } = req.body;
      const userId = req.userId;
      
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Check if user already has an active subscription
      const existingSub = await storage.getSubscriptionByUserId(userId);
      if (existingSub && (existingSub.status === "ACTIVE" || existingSub.status === "TRIALING")) {
        return res.status(400).json({ 
          error: "You already have an active subscription",
          payer_type: existingSub.payerType,
          status: existingSub.status,
        });
      }

      // If no invite token, this is a self-paid signup
      if (!invite_token) {
        const selectedPlan = (plan === "MONTHLY_2" || plan === "ANNUAL_20") ? plan : "ANNUAL_20";
        
        // Get or create Stripe customer
        const customerId = await getOrCreateStripeCustomer(
          user.stripeCustomerId,
          email || user.email,
          `${first_name || user.firstName} ${last_name || user.lastName}`,
          userId
        );
        
        if (!customerId) {
          return res.status(500).json({ error: "Failed to create Stripe customer" });
        }
        
        // Update user with email and stripe customer ID
        await storage.updateUser(userId, { 
          stripeCustomerId: customerId,
          email: email || user.email,
        });
        
        const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
        const session = await createSubscriptionCheckoutSession(
          customerId,
          selectedPlan,
          userId,
          `${baseUrl}/home?subscription=success`,
          `${baseUrl}/home?subscription=cancelled`
        );
        
        return res.json({
          payer_type: "SELF",
          requires_payment: true,
          checkout_url: session?.url,
          plan_options: ["MONTHLY_2", "ANNUAL_20"],
          trial_days: TRIAL_DAYS,
        });
      }

      // This is an invite-based signup
      const invite = await storage.getPendingInvite(invite_token);
      if (!invite) {
        return res.status(404).json({ error: "Invite not found" });
      }
      
      if (invite.status !== "PENDING") {
        return res.status(400).json({ error: "Invite has already been used" });
      }

      // Check for sponsorship commitment
      const commitment = await storage.getSponsorshipCommitmentByInvite(invite_token);
      
      if (!commitment) {
        // No sponsorship - self-paid flow
        const selectedPlan = (plan === "MONTHLY_2" || plan === "ANNUAL_20") ? plan : "ANNUAL_20";
        
        const customerId = await getOrCreateStripeCustomer(
          user.stripeCustomerId,
          email || user.email,
          `${first_name || user.firstName} ${last_name || user.lastName}`,
          userId
        );
        
        if (!customerId) {
          return res.status(500).json({ error: "Failed to create Stripe customer" });
        }
        
        await storage.updateUser(userId, { 
          stripeCustomerId: customerId,
          email: email || user.email,
        });
        
        const baseUrl = process.env.APP_URL || "https://app.check-inapp.com";
        const session = await createSubscriptionCheckoutSession(
          customerId,
          selectedPlan,
          userId,
          `${baseUrl}/home?subscription=success`,
          `${baseUrl}/home?subscription=cancelled`
        );
        
        return res.json({
          payer_type: "SELF",
          requires_payment: true,
          checkout_url: session?.url,
          plan_options: ["MONTHLY_2", "ANNUAL_20"],
          trial_days: TRIAL_DAYS,
        });
      }

      // Sponsored flow - create subscription under sponsor's customer
      const sponsor = await storage.getUser(commitment.sponsorUserId);
      if (!sponsor?.stripeCustomerId) {
        return res.status(400).json({ error: "Sponsor has no payment method on file" });
      }

      // Create Stripe subscription under sponsor's customer
      const stripeSub = await createSponsoredSubscription(
        sponsor.stripeCustomerId,
        commitment.plan as "MONTHLY_2" | "ANNUAL_20",
        sponsor.id,
        userId,
        invite_token
      );

      if (!stripeSub) {
        return res.status(500).json({ error: "Failed to create sponsored subscription" });
      }

      // Create subscription record in database
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + TRIAL_DAYS);
      
      const subscription = await storage.createBillingSubscription({
        userId,
        beneficiaryUserId: userId,
        payerId: sponsor.id,
        payerType: "SPONSOR",
        payerUserId: sponsor.id,
        plan: commitment.plan,
        status: "TRIALING",
        trialEndAt: trialEnd,
        stripeSubscriptionId: stripeSub.id,
        stripeCustomerId: sponsor.stripeCustomerId,
      });

      // Create sponsorship record
      await storage.createSponsorship({
        sponsorUserId: sponsor.id,
        dependentUserId: userId,
        inviteId: invite_token,
        commitmentId: commitment.id,
        subscriptionId: subscription.id,
        status: "TRIALING",
      });

      // Mark commitment as consumed
      await storage.updateSponsorshipCommitmentStatus(commitment.id, "CONSUMED");

      res.json({
        payer_type: "SPONSOR",
        requires_payment: false,
        plan: commitment.plan,
        trial_days: TRIAL_DAYS,
        message: `You're covered — ${sponsor.firstName} will pay for your subscription.`,
      });
    } catch (error) {
      console.error("[BILLING] Signup complete error:", error);
      res.status(500).json({ error: "Failed to complete signup" });
    }
  });

  // Get current user's subscription status
  app.get("/api/billing/subscription", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      
      const subscription = await storage.getSubscriptionByUserId(userId);
      if (!subscription) {
        return res.json({ hasSubscription: false });
      }
      
      let sponsorName = null;
      if (subscription.payerType === "SPONSOR" && subscription.payerUserId) {
        const sponsor = await storage.getUser(subscription.payerUserId);
        sponsorName = sponsor ? `${sponsor.firstName}` : null;
      }
      
      res.json({
        hasSubscription: true,
        plan: subscription.plan,
        status: subscription.status,
        payerType: subscription.payerType,
        sponsorName,
        trialEndAt: subscription.trialEndAt,
        currentPeriodEndAt: subscription.currentPeriodEndAt,
        planDescription: getPlanDescription(subscription.plan as "MONTHLY_2" | "ANNUAL_20"),
      });
    } catch (error) {
      console.error("[BILLING] Get subscription error:", error);
      res.status(500).json({ error: "Failed to get subscription" });
    }
  });

  // ==================== FAMILY INVITE MANAGEMENT ====================
  
  const FAMILY_PLAN_MAX_LINKED_USERS = 4;
  const FAMILY_INVITE_EXPIRY_DAYS = 14;

  // A slot is taken the moment an invite goes out, not when it is accepted.
  // Counting only accepted members let a payer send unlimited invites and end
  // up covering more than four people once they all joined.
  function takesFamilySlot(invite: { isFamilyInvite: boolean; status: string | null }) {
    return invite.isFamilyInvite && (invite.status === "PENDING" || invite.status === "JOINED");
  }

  async function familySlotsUsed(payerUserId: string) {
    const invites = await storage.getPendingInvitesByInviter(payerUserId);
    return invites.filter(takesFamilySlot).length;
  }

  // Only the person actually paying may manage members. A sponsored member's
  // own row is also plan FAMILY, so a plan check alone let them invite four
  // more people onto somebody else's subscription.
  function isFamilyPayer(sub: { plan: string | null; status: string; payerType: string } | undefined) {
    return (
      !!sub &&
      sub.plan === "FAMILY" &&
      sub.payerType === "SELF" &&
      (sub.status === "ACTIVE" || sub.status === "TRIALING")
    );
  }

  // Where a family invite should land. Someone who already has an account can't
  // register again, so they go straight to the in-app accept screen.
  // One clean path per invite, whether or not they already have an account.
  //
  // This link goes out by SMS, so it has to look nothing like a phishing
  // message. It previously carried the invite id, the recipient's name AND
  // their phone number as query parameters, and a URL with a phone number in it
  // is a textbook smishing signature. On 2026-07-21 SMSWorks rejected one for
  // "blocked terms" and disabled the whole account, which stopped every
  // message the app sends, red alerts included. Invites sent minutes earlier
  // with the bare /join-family/<id> form went through untouched.
  //
  // The page looks the rest up from the invite id, so nothing is lost by
  // dropping the parameters.
  function familyInviteLink(inviteId: string) {
    const base = process.env.APP_URL || "https://app.check-inapp.com";
    return `${base}/join-family/${inviteId}`;
  }

  function familyInviteSms(inviterFirstName: string, link: string) {
    return `${inviterFirstName} has invited you to join their Check-In family plan. Tap to accept: ${link}`;
  }

  // Get payer's family invites
  app.get("/api/family/invites", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      // Check if user has a Family plan subscription
      const subscription = await storage.getSubscriptionByUser(userId);
      if (!subscription || subscription.plan !== "FAMILY") {
        return res.status(403).json({ error: "Family plan required" });
      }

      // Get all invites sent by this user that are family invites
      const invites = await storage.getPendingInvitesByInviter(userId);
      const familyInvites = invites.filter(inv => inv.isFamilyInvite);
      const canManage = isFamilyPayer(subscription);

      // Update status for expired invites
      const now = new Date();
      const processedInvites = await Promise.all(familyInvites.map(async (invite) => {
        // Check if expired
        if (invite.status === "PENDING" && invite.expiresAt && new Date(invite.expiresAt) < now) {
          await storage.updatePendingInviteStatus(invite.id, "EXPIRED");
          return { ...invite, status: "EXPIRED" };
        }
        return invite;
      }));

      res.json({
        invites: processedInvites.map(inv => ({
          id: inv.id,
          inviteeName: inv.inviteeName,
          inviteeMobile: inv.inviteeMobile,
          status: inv.status,
          createdAt: inv.createdAt,
          expiresAt: inv.expiresAt,
          joinedUserId: inv.joinedUserId,
        })),
        slotsUsed: processedInvites.filter(takesFamilySlot).length,
        slotsRemaining: Math.max(
          0,
          FAMILY_PLAN_MAX_LINKED_USERS - processedInvites.filter(takesFamilySlot).length
        ),
        maxSlots: FAMILY_PLAN_MAX_LINKED_USERS,
        canManage,
      });
    } catch (error) {
      console.error("[FAMILY] Get invites error:", error);
      res.status(500).json({ error: "Failed to get family invites" });
    }
  });

  // Create a new family invite
  app.post("/api/family/invites", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { name, mobile } = req.body;
      if (!name || !mobile) {
        return res.status(400).json({ error: "Name and mobile are required" });
      }

      // Only the payer manages the plan, and only while it is actually live.
      const subscription = await storage.getSubscriptionByUser(userId);
      if (!subscription || subscription.plan !== "FAMILY") {
        return res.status(403).json({ error: "Family plan required" });
      }
      if (subscription.payerType !== "SELF") {
        return res.status(403).json({
          error: "Only the person paying for the family plan can add members.",
          code: "NOT_FAMILY_PAYER",
        });
      }
      if (!isFamilyPayer(subscription)) {
        return res.status(400).json({
          error: "Your family plan isn't active, so you can't add members right now.",
          code: "PLAN_INACTIVE",
        });
      }

      // Get existing family invites. Pending invites hold a slot too, so four
      // outstanding invites fills the plan.
      const invites = await storage.getPendingInvitesByInviter(userId);
      const familyInvites = invites.filter(inv => inv.isFamilyInvite);

      if (familyInvites.filter(takesFamilySlot).length >= FAMILY_PLAN_MAX_LINKED_USERS) {
        return res.status(400).json({
          error: `Your family plan covers ${FAMILY_PLAN_MAX_LINKED_USERS} people and they're all taken. Cancel an invite or remove a member to free one up.`,
          code: "FAMILY_PLAN_FULL",
        });
      }

      // Normalize mobile number
      const e164Mobile = toE164(mobile);
      if (!e164Mobile) {
        return res.status(400).json({ error: "Invalid mobile number format" });
      }

      // Check if already invited or connected
      const existingInvite = familyInvites.find(inv => 
        inv.targetMobileE164 === e164Mobile && (inv.status === "PENDING" || inv.status === "JOINED")
      );
      if (existingInvite) {
        return res.status(400).json({ error: "This person is already invited or connected" });
      }

      // Someone who already has a Check-In account can still be added: they
      // can't go through registration, so they accept from inside the app
      // instead (POST /api/family/invites/:id/accept). Being connected to them
      // already is normal for family, so that on its own is no blocker.
      const existingUser = await storage.getUserByMobile(e164Mobile);
      if (existingUser) {
        if (existingUser.id === userId) {
          return res.status(400).json({ error: "You can't invite yourself" });
        }
        const theirSub = await storage.getSubscriptionByUser(existingUser.id);
        if (
          theirSub &&
          theirSub.payerType === "SPONSOR" &&
          theirSub.payerId &&
          theirSub.payerId !== userId &&
          (theirSub.status === "ACTIVE" || theirSub.status === "TRIALING")
        ) {
          return res.status(400).json({
            error: "They're already on someone else's family plan. They'll need to leave that one first.",
          });
        }
      }

      // Create the family invite
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + FAMILY_INVITE_EXPIRY_DAYS);

      const invite = await storage.createPendingInvite({
        inviterUserId: userId,
        inviteeName: name,
        inviteeMobile: normalizeMobile(mobile),
        targetMobileE164: e164Mobile,
        willPayForInvitee: true,
        isFamilyInvite: true,
        expiresAt,
        status: "PENDING",
      });

      // Send SMS invite
      const user = await storage.getUser(userId);
      const inviteLink = familyInviteLink(invite.id);
      const smsMessage = familyInviteSms(user?.firstName || "Someone", inviteLink);

      try {
        await sendSMS(e164Mobile, smsMessage, "FAMILY_INVITE", userId);
        console.log(`[FAMILY] Sent invite SMS to ${e164Mobile}`);
      } catch (smsError) {
        console.error("[FAMILY] Failed to send SMS:", smsError);
        // Don't fail the invite creation if SMS fails
      }

      res.json({
        success: true,
        inviteeHasAccount: !!existingUser,
        invite: {
          id: invite.id,
          inviteeName: invite.inviteeName,
          status: invite.status,
          expiresAt: invite.expiresAt,
        },
      });
    } catch (error) {
      console.error("[FAMILY] Create invite error:", error);
      res.status(500).json({ error: "Failed to create family invite" });
    }
  });

  // Resend an expired family invite
  app.post("/api/family/invites/:id/resend", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { id } = req.params;
      const invite = await storage.getPendingInvite(id);

      if (!invite) {
        return res.status(404).json({ error: "Invite not found" });
      }

      if (invite.inviterUserId !== userId) {
        return res.status(403).json({ error: "Not authorized" });
      }

      if (!invite.isFamilyInvite) {
        return res.status(400).json({ error: "Not a family invite" });
      }

      if (invite.status === "JOINED") {
        return res.status(400).json({ error: "Invite already used" });
      }

      // Reviving an expired invite takes a slot back, so check there is one.
      // A pending invite already holds its slot, so resending that changes
      // nothing and needs no check. Creating a second row here is what let a
      // resend slip past the limit of four.
      if (!takesFamilySlot(invite)) {
        const slotsTaken = await familySlotsUsed(userId);
        if (slotsTaken >= FAMILY_PLAN_MAX_LINKED_USERS) {
          return res.status(400).json({
            error: `Your family plan covers ${FAMILY_PLAN_MAX_LINKED_USERS} people and they're all taken. Cancel an invite or remove a member to free one up.`,
            code: "FAMILY_PLAN_FULL",
          });
        }
      }

      // Refresh the invite in place rather than replacing it. Expiring the old
      // row and inserting a new one left the payer looking at two entries for
      // the same person, one expired and one pending.
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + FAMILY_INVITE_EXPIRY_DAYS);
      const newInvite = (await storage.updatePendingInvite(id, {
        status: "PENDING",
        expiresAt,
      })) ?? invite;

      // Send new SMS. Re-check for an account each time: they may have signed up
      // since the first invite went out, which changes where the link should go.
      const user = await storage.getUser(userId);
      const inviteeUser = await storage.getUserByMobile(invite.targetMobileE164 || invite.inviteeMobile);
      const inviteLink = familyInviteLink(newInvite.id);
      const smsMessage = familyInviteSms(user?.firstName || "Someone", inviteLink);

      try {
        await sendSMS(invite.targetMobileE164, smsMessage, "FAMILY_INVITE", userId);
        console.log(`[FAMILY] Resent invite SMS to ${invite.targetMobileE164}`);
      } catch (smsError) {
        console.error("[FAMILY] Failed to resend SMS:", smsError);
      }

      res.json({
        success: true,
        invite: {
          id: newInvite.id,
          inviteeName: newInvite.inviteeName,
          status: newInvite.status,
          expiresAt: newInvite.expiresAt,
        },
      });
    } catch (error) {
      console.error("[FAMILY] Resend invite error:", error);
      res.status(500).json({ error: "Failed to resend invite" });
    }
  });

  // Accept a family invite as an existing account holder. Someone who already
  // has Check-In can't go through registration, so this is the twin of the
  // family branch in /api/auth/register/complete for users who are already here.
  app.post("/api/family/invites/:id/accept", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const { id } = req.params;
      const { confirmReplaceOwnPlan } = req.body || {};

      const invite = await storage.getPendingInvite(id);
      if (!invite || !invite.isFamilyInvite) {
        return res.status(404).json({ error: "Invite not found" });
      }
      if (invite.status === "JOINED") {
        return res.status(410).json({ error: "This invite has already been used." });
      }
      if (invite.status !== "PENDING" || (invite.expiresAt && new Date(invite.expiresAt) < new Date())) {
        await storage.updatePendingInviteStatus(invite.id, "EXPIRED");
        return res.status(410).json({ error: "This invite has expired. Please ask for a new one." });
      }
      if (invite.inviterUserId === userId) {
        return res.status(400).json({ error: "You can't join your own family plan" });
      }

      // The invite is addressed to a phone number, so only the account holding
      // that number can claim the slot. Anyone else with the link is refused.
      const user = await storage.getUser(userId);
      const inviteE164 = invite.targetMobileE164 || toE164(invite.inviteeMobile);
      if (!user || !inviteE164 || toE164(user.mobile) !== inviteE164) {
        return res.status(403).json({
          error: "This invite was sent to a different phone number.",
          code: "WRONG_ACCOUNT",
        });
      }

      // The payer must still be on a live Family plan.
      const sponsorSub = await storage.getSubscriptionByUser(invite.inviterUserId);
      if (
        !sponsorSub ||
        sponsorSub.plan !== "FAMILY" ||
        (sponsorSub.status !== "ACTIVE" && sponsorSub.status !== "TRIALING")
      ) {
        return res.status(400).json({
          error: "This family plan isn't active any more. Ask them to check their subscription.",
          code: "SPONSOR_PLAN_INACTIVE",
        });
      }

      // Count slots the same way the payer's own screen counts them.
      const sponsorInvites = await storage.getPendingInvitesByInviter(invite.inviterUserId);
      const joinedCount = sponsorInvites.filter(i => i.isFamilyInvite && i.status === "JOINED").length;
      if (joinedCount >= FAMILY_PLAN_MAX_LINKED_USERS) {
        return res.status(400).json({ error: "This family plan is full.", code: "FAMILY_PLAN_FULL" });
      }

      const ownSub = await storage.getSubscriptionByUser(userId);
      const isLive = (status?: string | null) => status === "ACTIVE" || status === "TRIALING";

      // Covered by a different family plan already. Only their current payer can
      // release that slot, so they have to leave that plan first.
      if (
        ownSub &&
        ownSub.payerType === "SPONSOR" &&
        ownSub.payerId &&
        ownSub.payerId !== userId &&
        ownSub.payerId !== invite.inviterUserId &&
        isLive(ownSub.status)
      ) {
        return res.status(409).json({
          error: "You're already on someone else's family plan. Ask them to remove you first.",
          code: "SPONSORED_ELSEWHERE",
        });
      }

      // They pay their own way today. Joining can't cancel a store subscription
      // (only they can, in the App Store or Play Store), so make them confirm
      // rather than quietly leaving them paying for something they don't need.
      const paysOwnWay = !!ownSub && ownSub.payerType === "SELF" && (isLive(ownSub.status) || ownSub.status === "PAST_DUE");
      if (paysOwnWay && !confirmReplaceOwnPlan) {
        return res.status(409).json({
          error: "You already have your own subscription.",
          code: "OWN_SUBSCRIPTION_ACTIVE",
          ownSubscription: {
            plan: ownSub!.plan,
            status: ownSub!.status,
            store: ownSub!.store,
            currentPeriodEndAt: ownSub!.currentPeriodEndAt,
          },
        });
      }

      // Mirror the payer, exactly as the registration path does for new users.
      if (ownSub) {
        await storage.updateBillingSubscription(ownSub.id, {
          plan: "FAMILY",
          status: sponsorSub.status,
          payerType: "SPONSOR",
          payerId: invite.inviterUserId,
          payerUserId: invite.inviterUserId,
          store: "PROMOTIONAL",
          productId: null,
          currentPeriodEndAt: sponsorSub.currentPeriodEndAt,
          graceEndAt: null,
          trialEndAt: null,
        });
      } else {
        await storage.createSubscription(userId, {
          sponsorId: invite.inviterUserId,
          plan: "FAMILY",
          status: sponsorSub.status,
        });
      }

      // Family members are always connected to the person paying for them.
      const existingConnection = await storage.getConnectionBetweenUsers(invite.inviterUserId, userId);
      if (!existingConnection) {
        await storage.createConnection({
          userAId: invite.inviterUserId,
          userBId: userId,
          status: "ACCEPTED",
        });
      }

      await storage.markFamilyInviteJoined(invite.id, userId);
      console.log(`[FAMILY] ${userId} accepted invite ${invite.id} from ${invite.inviterUserId} (existing account)`);

      res.json({ success: true, hadOwnSubscription: paysOwnWay });
    } catch (error) {
      console.error("[FAMILY] Accept invite error:", error);
      res.status(500).json({ error: "Failed to join family plan" });
    }
  });

  // Cancel a pending family invite. Without this a mistyped number kept
  // texting a stranger for 14 days and held a slot, and Resend was the only
  // control on offer, which just sent it to the same wrong number again.
  app.delete("/api/family/invites/:id", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const invite = await storage.getPendingInvite(req.params.id);

      if (!invite || !invite.isFamilyInvite) {
        return res.status(404).json({ error: "Invite not found" });
      }
      if (invite.inviterUserId !== userId) {
        return res.status(403).json({ error: "Not authorized" });
      }
      if (invite.status === "JOINED") {
        return res.status(400).json({
          error: "They've already joined. Remove them as a family member instead.",
          code: "ALREADY_JOINED",
        });
      }

      await storage.deletePendingInvite(invite.id);
      console.log(`[FAMILY] ${userId} cancelled invite ${invite.id}`);
      res.json({ success: true });
    } catch (error) {
      console.error("[FAMILY] Cancel invite error:", error);
      res.status(500).json({ error: "Failed to cancel invite" });
    }
  });

  // Leave a family plan you are a member of. The app told people to "ask them
  // to remove you first", but removal was the payer's button alone, and it is
  // rate-limited, so a member could be stuck on a plan indefinitely.
  app.post("/api/family/leave", requireAuth, async (req, res) => {
    try {
      const userId = req.userId!;
      const sub = await storage.getSubscriptionByUser(userId);

      if (!sub || sub.payerType !== "SPONSOR" || !sub.payerId || sub.payerId === userId) {
        return res.status(400).json({
          error: "You're not on anyone else's family plan.",
          code: "NOT_A_FAMILY_MEMBER",
        });
      }

      const payerId = sub.payerId;

      // Their access came from the payer, so it ends here. They keep their
      // account and drop to LIMITED, which sends them to choose a plan.
      await storage.updateBillingSubscription(sub.id, {
        status: "EXPIRED",
        plan: "INDIVIDUAL",
        payerType: "SELF",
        payerId: userId,
        payerUserId: userId,
      });

      await freeFamilySlot(payerId, userId);

      const sponsorships = await storage.getSponsorshipsBySponsor(payerId);
      for (const s of sponsorships) {
        if (s.dependentUserId === userId) {
          await storage.updateSponsorshipStatus(s.id, "CANCELLED");
        }
      }

      console.log(`[FAMILY] ${userId} left ${payerId}'s family plan`);
      res.json({ success: true });
    } catch (error) {
      console.error("[FAMILY] Leave plan error:", error);
      res.status(500).json({ error: "Failed to leave the family plan" });
    }
  });

  // Get linked family members
  app.get("/api/family/members", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      // Get all joined family invites
      const invites = await storage.getPendingInvitesByInviter(userId);
      const joinedInvites = invites.filter(inv => inv.isFamilyInvite && inv.status === "JOINED" && inv.joinedUserId);

      // Get user details for joined members
      const members = await Promise.all(joinedInvites.map(async (inv) => {
        if (!inv.joinedUserId) return null;
        const user = await storage.getUser(inv.joinedUserId);
        if (!user) return null;
        
        // Get their latest check-in
        const latestCheckIn = await storage.getLatestCheckIn(user.id);
        
        return {
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          avatarUrl: user.avatarUrl,
          joinedAt: inv.usedAt,
          latestCheckIn: latestCheckIn ? {
            status: latestCheckIn.status,
            createdAt: latestCheckIn.createdAt,
          } : null,
        };
      }));

      res.json({
        members: members.filter(Boolean),
        count: members.filter(Boolean).length,
        maxMembers: FAMILY_PLAN_MAX_LINKED_USERS,
      });
    } catch (error) {
      console.error("[FAMILY] Get members error:", error);
      res.status(500).json({ error: "Failed to get family members" });
    }
  });

  // Remove a linked family member. Revokes their sponsored premium immediately
  // (rule 9), frees the slot, and is rate-limited to ~1 change per slot per
  // rolling 30 days to prevent abuse. A "swap" is a remove followed by a fresh
  // invite, so it draws on the same cooldown.
  app.delete("/api/family/members/:memberUserId", async (req, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const memberUserId = req.params.memberUserId;

      const sponsorSub = await storage.getSubscriptionByUser(userId);
      if (!sponsorSub || sponsorSub.plan !== "FAMILY") {
        return res.status(403).json({ error: "Family plan required" });
      }

      // The member must actually be linked to this sponsor.
      const invites = await storage.getPendingInvitesByInviter(userId);
      const memberInvite = invites.find(
        i => i.isFamilyInvite && i.joinedUserId === memberUserId && i.status === "JOINED"
      );
      if (!memberInvite) {
        return res.status(404).json({ error: "Family member not found" });
      }

      // Cooldown: at most FAMILY_PLAN_MAX_LINKED_USERS changes per rolling 30 days
      // (~one per slot per month, rule 9).
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const recentChanges = await storage.countFamilyMemberActionsSince(userId, since);
      if (recentChanges >= FAMILY_PLAN_MAX_LINKED_USERS) {
        return res.status(429).json({
          error: "You've changed family members too many times this month. Please try again next month.",
          code: "FAMILY_SWAP_COOLDOWN",
        });
      }

      // Revoke immediately and detach the member.
      const memberSub = await storage.getSubscriptionByUser(memberUserId);
      if (memberSub) {
        await storage.updateBillingSubscription(memberSub.id, {
          status: "EXPIRED",
          plan: "INDIVIDUAL",
          payerType: "SELF",
          payerId: memberUserId,
          payerUserId: memberUserId,
        });
      }

      // Close any sponsorship record.
      const sponsorships = await storage.getSponsorshipsBySponsor(userId);
      for (const s of sponsorships) {
        if (s.dependentUserId === memberUserId) {
          await storage.updateSponsorshipStatus(s.id, "CANCELLED");
        }
      }

      // Free the slot and log the change for the cooldown.
      await storage.updatePendingInviteStatus(memberInvite.id, "EXPIRED");
      await storage.recordFamilyMemberAction({
        sponsorUserId: userId,
        dependentUserId: memberUserId,
        action: "REMOVE",
      });

      console.log(`[FAMILY] ${userId} removed family member ${memberUserId}`);
      res.json({ success: true });
    } catch (error) {
      console.error("[FAMILY] Remove member error:", error);
      res.status(500).json({ error: "Failed to remove family member" });
    }
  });

  return httpServer;
}
