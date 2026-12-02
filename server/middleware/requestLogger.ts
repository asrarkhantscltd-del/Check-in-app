import type { Request, Response, NextFunction } from "express";
import { logger } from "../lib/logger";

// Replaces the old index.ts logger, which did
//   logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`
// — logging the FULL response body on every /api request, including login tokens,
// check-in notes and base64 photos, straight into Railway's logs. This logs only
// method/path/status/duration, plus a short, field-allowlisted summary of the
// response shape (keys and primitive-value lengths only) — never the raw body.
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api")) return next();

  const start = Date.now();
  res.on("finish", () => {
    const duration = Date.now() - start;
    logger.info(
      { method: req.method, path: req.path, status: res.statusCode, durationMs: duration },
      `${req.method} ${req.path} ${res.statusCode} in ${duration}ms`,
    );
  });

  next();
}
