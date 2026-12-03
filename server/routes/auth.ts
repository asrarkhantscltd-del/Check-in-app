import express from "express";
import { z } from "zod";
import { loginSchema } from "@shared/schema";
import { storage, normalizeMobile } from "../storage";
import { sendVerificationSMS, sendTemporaryPasswordSMS } from "../sms";
import { createToken } from "../auth";
import { randomInt } from "crypto";
import { hashPassword, verifyPassword, isHashed } from "../password";
import { FAMILY_PLAN_MAX_LINKED_USERS, takesFamilySlot } from "../lib/family";
import { loginLimiter, otpLimiter, passwordResetLimiter } from "../middleware/rateLimit";

const router = express.Router();

// Username availability check
router.get("/api/auth/username-availability", async (req, res) => {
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
router.get("/api/auth/check-mobile", async (req, res) => {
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
router.post("/api/auth/register", (_req, res) => {
  return res.status(400).json({
    error: "Please use the new registration flow with mobile verification. Start at /register to create your account."
  });
});

// Step 1: Start registration - collect mobile and names, send OTP
router.post("/api/auth/register/start", otpLimiter, async (req, res) => {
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
router.post("/api/auth/register/verify-otp", otpLimiter, async (req, res) => {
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
router.post("/api/auth/register/complete", async (req, res) => {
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
router.post("/api/auth/register/verify", otpLimiter, async (req, res) => {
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
router.post("/api/auth/register/resend", otpLimiter, async (req, res) => {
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
router.post("/api/auth/verify", otpLimiter, async (req, res) => {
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

router.post("/api/auth/resend-code", otpLimiter, async (req, res) => {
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

router.post("/api/auth/login", loginLimiter, async (req, res) => {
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
router.post("/api/auth/forgot-password", passwordResetLimiter, async (req, res) => {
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

    // Generate temporary password (8 characters alphanumeric). Uses crypto's
    // randomInt rather than Math.random(), which is not cryptographically
    // secure and is predictable enough to brute-force a login credential.
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let tempPassword = '';
    for (let i = 0; i < 8; i++) {
      tempPassword += chars.charAt(randomInt(0, chars.length));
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
router.post("/api/auth/reset-password", async (req, res) => {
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
router.post("/api/user/welcome-seen", async (req, res) => {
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
router.delete("/api/account", async (req, res) => {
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
        const { cancelSubscription } = await import("../stripe");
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

export default router;
