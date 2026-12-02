// Fail-fast required-env-var check, run once at process startup (see server/index.ts).
// Fixes the bug where JWT_SECRET silently fell back to a random per-process value in
// production, logging everyone out on every restart with only a console warning.
const REQUIRED_IN_PRODUCTION = ["JWT_SECRET", "DATABASE_URL"];

export function assertRequiredEnv(): void {
  if (process.env.NODE_ENV !== "production") return;

  const missing = REQUIRED_IN_PRODUCTION.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error(
      `[ENV] Missing required environment variable(s) in production: ${missing.join(", ")}. Refusing to start.`,
    );
    process.exit(1);
  }
}
