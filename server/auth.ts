import { createHmac, randomBytes } from "crypto";
import type { Request, Response, NextFunction } from "express";

// JWT_SECRET must be set in production — server/lib/env.ts's assertRequiredEnv() already
// exits the process before this module is reached if it's missing there. This check is a
// second, defense-in-depth guard against the old bug (a per-process random key silently
// logged everyone out on every restart). In dev, a random key is generated per restart.
if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET must be set in production — refusing to start with a random key.");
}
const JWT_SECRET = process.env.JWT_SECRET || randomBytes(32).toString("hex");

const TOKEN_EXPIRY_SECONDS = 30 * 24 * 60 * 60; // 30 days

function base64UrlEncode(data: string): string {
  return Buffer.from(data).toString("base64url");
}

function base64UrlDecode(data: string): string {
  return Buffer.from(data, "base64url").toString();
}

function sign(header: string, payload: string): string {
  return createHmac("sha256", JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64url");
}

export function createToken(userId: string): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      userId,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + TOKEN_EXPIRY_SECONDS,
    })
  );
  const signature = sign(header, payload);
  return `${header}.${payload}.${signature}`;
}

export function verifyToken(
  token: string
): { userId: string } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [header, payload, signature] = parts;
  const expectedSignature = sign(header, payload);

  // Constant-time comparison
  if (signature.length !== expectedSignature.length) return null;
  let mismatch = 0;
  for (let i = 0; i < signature.length; i++) {
    mismatch |= signature.charCodeAt(i) ^ expectedSignature.charCodeAt(i);
  }
  if (mismatch !== 0) return null;

  try {
    const data = JSON.parse(base64UrlDecode(payload));
    if (!data.userId || !data.exp) return null;
    if (data.exp < Math.floor(Date.now() / 1000)) return null;
    return { userId: data.userId };
  } catch {
    return null;
  }
}

// Extend Express Request to include userId
declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

/**
 * Auth middleware: extracts userId from Authorization Bearer token.
 * Sets req.userId if valid token is present.
 * Does NOT reject unauthenticated requests — individual routes decide that.
 */
export function authMiddleware(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    const result = verifyToken(token);
    if (result) {
      req.userId = result.userId;
    }
  }
  next();
}

/**
 * Route guard: returns 401 if req.userId is not set.
 * Use on routes that require authentication.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.userId) {
    // TOKEN_INVALID lets the client tell "your session is dead, log in again"
    // apart from other 401s (e.g. wrong password on the login form).
    return res.status(401).json({ error: "Authentication required", code: "TOKEN_INVALID" });
  }
  next();
}
