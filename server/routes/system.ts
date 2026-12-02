import express from "express";
import { storage } from "../storage";
import { isMaintenanceMode } from "../lib/maintenance";

// Split into two routers because the two original routes sat on opposite sides of the
// global /api gates (see server/routes/index.ts):
//   - /api/maintenance-status was registered BEFORE the gates, so a request for it never
//     reached userExistsGate — a deleted-user token still gets a plain {maintenance} reply.
//   - /api/health was registered AFTER the gates. Preserving this exactly: mounting one
//     combined router in the "wrong" relative position would make maintenance-status
//     start getting rejected with USER_DELETED for a stale token, which it never did.

export const systemPreGateRouter = express.Router();
systemPreGateRouter.get("/api/maintenance-status", (_req, res) => {
  res.json({ maintenance: isMaintenanceMode() });
});

export const systemPostGateRouter = express.Router();
systemPostGateRouter.get("/api/health", async (_req, res) => {
  try {
    // Simple connectivity check — do not leak internal details
    await storage.getUserByUsername("__healthcheck__");
    res.json({ status: "ok" });
  } catch (error: any) {
    console.error("[HEALTH] Database error:", error);
    res.status(500).json({ status: "error" });
  }
});
