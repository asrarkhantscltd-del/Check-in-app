// Verify which Postgres a DATABASE_URL points at, and that the data is there.
// Run:  DATABASE_URL="<paste railway url>" node check-db.mjs
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("No DATABASE_URL set. Run: DATABASE_URL=\"...\" node check-db.mjs");
  process.exit(1);
}

const u = new URL(url);
console.log("\n── Address it points at ─────────────");
console.log("  host:    ", u.hostname);
console.log("  port:    ", u.port || "(default 5432)");
console.log("  database:", u.pathname.replace(/^\//, ""));
console.log("  user:    ", u.username);

const pool = new pg.Pool({ connectionString: url });
try {
  const q = async (sql) => (await pool.query(sql)).rows[0];
  const users = await q("SELECT count(*)::int AS n, max(created_at) AS newest FROM users");
  const subs = await q("SELECT count(*)::int AS n FROM subscriptions");
  console.log("\n── Data in this database ────────────");
  console.log("  users:        ", users.n, "  newest:", users.newest);
  console.log("  subscriptions:", subs.n);

  const byStatus = (await pool.query(
    "SELECT status, plan, count(*)::int AS n FROM subscriptions GROUP BY status, plan ORDER BY status, plan"
  )).rows;
  console.log("\n── Subscriptions by status (real values) ──");
  for (const r of byStatus) console.log(`  ${String(r.status).padEnd(10)} ${String(r.plan || "-").padEnd(12)} x${r.n}`);

  const rows = (await pool.query(
    `SELECT u.email, s.status, s.plan, s.trial_end_at, s.current_period_end_at
       FROM subscriptions s JOIN users u ON u.id = s.beneficiary_user_id
      ORDER BY s.status, u.email`
  )).rows;
  console.log("\n── Who holds what ──");
  for (const r of rows) {
    console.log(`  ${String(r.email).padEnd(28)} ${String(r.status).padEnd(10)} ${String(r.plan || "-").padEnd(12)} trialEnds:${r.trial_end_at || "-"} periodEnds:${r.current_period_end_at || "-"}`);
  }
  console.log("\nCheck your own email above: TRIALING or ACTIVE = entitled.\n");
} catch (e) {
  console.error("\nConnection or query failed:", e.message, "\n");
} finally {
  await pool.end();
}
