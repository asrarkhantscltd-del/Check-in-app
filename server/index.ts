import { assertRequiredEnv } from "./lib/env";
assertRequiredEnv();

import express from "express";
import { createServer } from "http";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { startScheduler } from "./scheduler";
import { authMiddleware } from "./auth";
import { requestLogger } from "./middleware/requestLogger";
import { errorHandler } from "./middleware/errorHandler";
import { logger } from "./lib/logger";

const app = express();
const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

// CORS middleware for mobile app requests
const allowedOrigins = [
  "https://app.check-inapp.com",
  "https://cc-madebyai.replit.app",
  "http://localhost:5000",
  "http://localhost:5173",
  "capacitor://localhost",
  "https://localhost",
  "http://localhost",
];

app.use((req, res, next) => {
  const origin = req.headers.origin;

  // Allow requests from whitelisted origins or Capacitor apps (null origin)
  if (origin && allowedOrigins.includes(origin)) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.header("Access-Control-Allow-Credentials", "true");
    // Admin exports are fetched with the bearer token and saved as a blob, so
    // the browser needs to be allowed to read the filename the server chose.
    res.header("Access-Control-Expose-Headers", "Content-Disposition");
  } else if (!origin) {
    // Allow requests with no origin (mobile apps, same-origin requests)
    // Do not set wildcard — only allow credentialed same-origin or whitelisted origins
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.header("Access-Control-Expose-Headers", "Content-Disposition");
  }

  // Handle preflight requests
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }

  next();
});

// Per-user API responses must never be cached by the client. Account state,
// subscription status and the like change the instant a plan is bought or
// cancelled, and iOS was serving a stale cached copy of /api/account-state,
// which is what left active users stuck on the "upgrade your plan" screen.
// Mark every API response no-store so the app always reads live state.
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.use(
  express.json({
    limit: "10mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false, limit: "10mb" }));

// JWT auth middleware — extracts userId from Bearer token on every request
app.use(authMiddleware);

app.use(requestLogger);

(async () => {
  await registerRoutes(httpServer, app);

  app.use(errorHandler);

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      reusePort: true,
    },
    () => {
      logger.info(`serving on port ${port}`);

      // Start the notification scheduler
      startScheduler();

      // NOTE: a startup cleanup that did
      //   db.delete(subscriptions).where(isNull(subscriptions.userId))
      // used to run here on every boot. It was removed because a valid
      // subscription can legitimately have a null legacy `userId` (its id lives
      // in `beneficiaryUserId`), so it deleted real paid subscriptions on every
      // deploy. Do not reinstate without scoping it to genuinely orphaned rows.
    },
  );
})();
