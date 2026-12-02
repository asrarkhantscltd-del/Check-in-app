// One-off migration runner using the project's pg dependency (no psql needed).
// Usage: DATABASE_URL="postgres://..." node scripts/run-migration.mjs <path-to-sql>
import { readFileSync } from "fs";
import pg from "pg";

const url = process.env.DATABASE_URL;
const sqlFile = process.argv[2];
if (!url || !sqlFile) {
  console.error("Need DATABASE_URL env var and a .sql file argument");
  process.exit(1);
}
const sql = readFileSync(sqlFile, "utf8");

async function run(ssl) {
  const client = new pg.Client({ connectionString: url, ssl });
  await client.connect();
  await client.query(sql);
  await client.end();
}

try {
  await run({ rejectUnauthorized: false });
  console.log("✓ Migration applied.");
} catch (e) {
  const msg = String(e && e.message);
  if (/does not support SSL|The server does not support SSL/i.test(msg)) {
    await run(false);
    console.log("✓ Migration applied (no SSL).");
  } else {
    console.error("Migration failed:", msg);
    process.exit(1);
  }
}
