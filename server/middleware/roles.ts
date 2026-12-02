import type { Request, Response, NextFunction } from "express";
import type { User } from "@shared/schema";
import { storage } from "../storage";

// Moved out of server/routes.ts, where both were defined as local closures inline
// inside registerRoutes() — every admin/org router needs these, so they live here
// as a shared dependency rather than duplicated per route file.

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const userId = req.userId;
  if (!userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  const user = await storage.getUser(userId);
  if (!user || user.role !== "ADMIN") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
}

export async function requireOrgManager(req: Request, res: Response, next: NextFunction) {
  const userId = req.userId;
  if (!userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  const user = await storage.getUser(userId);
  if (!user || (user.role !== "ORG_MANAGER" && user.role !== "ADMIN")) {
    return res.status(403).json({ error: "Organisation manager access required" });
  }
  req.user = user;
  next();
}
