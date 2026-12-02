import type { Request, Response, NextFunction } from "express";
import { storage } from "../storage";

// Moved out of routes-legacy.ts's registerRoutes(), unchanged. Detects a deleted-user
// token (req.userId set by authMiddleware, but the user row no longer exists) and forces
// re-login — a global /api gate, not owned by any single feature area.
const PUBLIC_PATHS = [
  "/health",
  "/auth",
  "/helplines",
  "/invites",
  "/signup",
  "/stripe/webhook",
  "/revenuecat/webhook",
];

export async function userExistsGate(req: Request, res: Response, next: NextFunction) {
  // Note: req.path excludes the mount point, so "/api/auth" becomes "/auth".
  const isPublicPath = PUBLIC_PATHS.some((path) => req.path === path || req.path.startsWith(path + "/"));

  if (req.userId && !isPublicPath) {
    const user = await storage.getUser(req.userId);
    if (!user) {
      return res.status(401).json({
        error: "User not found",
        code: "USER_DELETED",
      });
    }
  }

  next();
}
