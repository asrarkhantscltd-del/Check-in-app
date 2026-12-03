import { users } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";
import { hashPassword, verifyPassword, generatePassword, isHashed } from "../password";
import { usersStore } from "./users";
import { ensureDefaultNotificationRules } from "./notificationRules";
import { initializeDefaultTemplates } from "./messageTemplates";

// One-time seed/migration steps that used to run as `legacyStorage.X().catch(...)`
// at the bottom of storage-legacy.ts, called directly on the class instance
// (not through the composed `storage` singleton). Kept that way here: these
// call usersStore/etc directly by import, not via `this` or `storage`, and are
// not part of IStorage — nothing calls `storage.ensureAdminUser()`. Run once
// from server/storage/index.ts's bottom, same timing as before.

// The password this codebase used to reseed on every boot. Kept only so we can
// recognise it and shout about it — never to set it.
const LEGACY_DEFAULT_ADMIN_PASSWORD = "Admin123!";

function warnLegacyAdminPassword(): void {
  console.warn(
    "[DB] SECURITY: the admin account is still using the old default password. " +
      "It was published in the repository and should be considered compromised. " +
      "Change it from the admin console (Settings -> Admin access) now."
  );
}

/**
 * Makes sure a platform admin account exists, without ever clobbering the
 * password of one that already does.
 *
 * This used to rewrite the password back to a hard-coded "Admin123!" on every
 * single boot, which meant the credential was both public (it was in the
 * repository) and impossible to change — any rotation was undone by the next
 * deploy. For an app holding mental-health data that was the highest-severity
 * issue on the list.
 *
 * Now:
 *  - an existing admin is left completely alone;
 *  - a brand-new admin takes its password from ADMIN_PASSWORD, or gets a
 *    random one printed once to the deploy log if that isn't set;
 *  - passwords are stored scrypt-hashed, never in plaintext;
 *  - if you are locked out, set ADMIN_PASSWORD plus ADMIN_PASSWORD_RESET=true
 *    for one boot to force a reset, then remove ADMIN_PASSWORD_RESET.
 */
export async function ensureAdminUser(): Promise<void> {
  const adminUser = await usersStore.getUserByUsername("admin");
  const configuredPassword = process.env.ADMIN_PASSWORD;
  const forceReset = process.env.ADMIN_PASSWORD_RESET === "true";

  if (!adminUser) {
    let password = configuredPassword;
    if (!password) {
      password = generatePassword();
      console.warn(
        "[DB] ADMIN_PASSWORD is not set. A random admin password has been " +
          "generated and is printed below. Save it now — it is not recoverable, " +
          "and this is the only time it will be shown:"
      );
      console.warn(`[DB] admin password: ${password}`);
    }

    const id = randomUUID();
    const now = new Date();
    await db.insert(users).values({
      id,
      username: "admin",
      firstName: "System",
      lastName: "Admin",
      mobile: "00000000000",
      email: "admin@cc.app",
      isAdultConfirmed: true,
      country: "United Kingdom",
      password: await hashPassword(password),
      role: "ADMIN",
      mobileVerified: true,
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
    });
    console.log("[DB] Admin user created");
    return;
  }

  if (forceReset) {
    if (!configuredPassword) {
      console.error(
        "[DB] ADMIN_PASSWORD_RESET is set but ADMIN_PASSWORD is not. " +
          "Refusing to reset the admin password to nothing — set both, or neither."
      );
      return;
    }
    await db
      .update(users)
      .set({
        password: await hashPassword(configuredPassword),
        requiresPasswordReset: false,
        updatedAt: new Date(),
      })
      .where(eq(users.id, adminUser.id));
    console.warn(
      "[DB] Admin password reset from ADMIN_PASSWORD. " +
        "Unset ADMIN_PASSWORD_RESET so this does not repeat on the next deploy."
    );
    return;
  }

  // The account exists and no reset was requested: leave the password alone.
  // Only migrate a legacy plaintext value to a hash, which changes the stored
  // representation without changing the password itself.
  if (!isHashed(adminUser.password)) {
    const wasLegacyDefault = adminUser.password === LEGACY_DEFAULT_ADMIN_PASSWORD;
    await db
      .update(users)
      .set({ password: await hashPassword(adminUser.password), updatedAt: new Date() })
      .where(eq(users.id, adminUser.id));
    console.log("[DB] Admin password migrated to hashed storage (value unchanged)");
    if (wasLegacyDefault) {
      warnLegacyAdminPassword();
    }
  } else if (await verifyPassword(LEGACY_DEFAULT_ADMIN_PASSWORD, adminUser.password)) {
    warnLegacyAdminPassword();
  }
}

export function runStartupBootstrap(): void {
  ensureAdminUser().catch(err => {
    console.error("[DB] Failed to ensure admin user:", err);
  });

  ensureDefaultNotificationRules().catch((err: unknown) => {
    console.error("[DB] Failed to ensure notification rules:", err);
  });

  initializeDefaultTemplates().catch((err: unknown) => {
    console.error("[DB] Failed to initialize message templates:", err);
  });
}
