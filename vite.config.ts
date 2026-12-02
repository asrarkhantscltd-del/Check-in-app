import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { execSync } from "child_process";

// Stamped into the bundle so the app can say exactly which code it is running.
// Working out whether a device had a given fix has cost real time; a build
// number in Xcode says nothing about the web assets wrapped inside it.
function buildStamp(): string {
  // Railway builds without git, so fall back to the commit it hands us in the
  // environment. Otherwise the website reports "unknown", which is exactly the
  // question this is meant to answer.
  const fromEnv = process.env.RAILWAY_GIT_COMMIT_SHA || process.env.SOURCE_COMMIT;
  if (fromEnv) return fromEnv.slice(0, 7);

  try {
    const sha = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
    const dirty = execSync("git status --porcelain", { encoding: "utf8" }).trim() ? "+" : "";
    return `${sha}${dirty}`;
  } catch {
    return "unknown";
  }
}

export default defineConfig({
  define: {
    __BUILD_STAMP__: JSON.stringify(buildStamp()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  plugins: [
    react(),
    // Replit-only dev tooling. Loaded only when running inside Replit (REPL_ID set),
    // so local, Railway and CI builds carry no dependency on these packages.
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-runtime-error-modal").then((m) =>
            m.default(),
          ),
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer(),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  // Load .env files from the project root (not the client/ root), so build
  // config like the RevenueCat keys lives alongside .env.example.
  envDir: import.meta.dirname,
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Split large vendor libraries out of the main bundle so the app
        // isn't one 2 MB chunk. Improves caching and load behaviour.
        manualChunks: {
          react: ["react", "react-dom"],
          charts: ["recharts"],
          motion: ["framer-motion"],
        },
      },
    },
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
