import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/routes/**/*.test.ts"],
    environment: "node",
    globals: false,
    // Each route test file manages its own transaction-per-test isolation,
    // so files can run in parallel, but tests within a file must not race
    // on the same open transaction.
    fileParallelism: true,
    sequence: { concurrent: false },
    hookTimeout: 20000,
    testTimeout: 20000,
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "client/src"),
    },
  },
});
