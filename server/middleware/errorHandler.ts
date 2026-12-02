import type { Request, Response, NextFunction } from "express";
import { logger } from "../lib/logger";

// Moved out of the IIFE in index.ts, unchanged behavior — same status/message
// extraction, just logged via pino instead of console.error so it benefits from the
// same redaction config as everything else.
export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  const status = err.status || err.statusCode || 500;
  const message = err.message || "Internal Server Error";

  res.status(status).json({ message });
  logger.error({ err }, "[ERROR]");
}
