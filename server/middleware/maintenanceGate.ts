import type { Request, Response, NextFunction } from "express";
import { isMaintenanceMode } from "../lib/maintenance";

// Moved out of routes-legacy.ts's registerRoutes(), unchanged. A global /api gate, not
// owned by any single feature area — it must mount before every feature router.
export function maintenanceGate(req: Request, res: Response, next: NextFunction) {
  if (!isMaintenanceMode()) return next();

  const allowedPaths = ["/health", "/maintenance-status", "/stripe/webhook", "/revenuecat/webhook"];
  const isAllowed = allowedPaths.some((path) => req.path === path || req.path.startsWith(path + "/"));
  if (isAllowed) return next();

  return res.status(503).json({
    error: "Check-In is currently undergoing scheduled maintenance. Please try again shortly.",
    code: "MAINTENANCE_MODE",
  });
}
