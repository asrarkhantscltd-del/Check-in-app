import { defineConfig } from "drizzle-kit";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error(
    "TEST_DATABASE_URL is not set — create a local 'checkin_test' database and point this at it before running tests",
  );
}

export default defineConfig({
  out: "./migrations",
  schema: "./shared/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.TEST_DATABASE_URL,
  },
});
