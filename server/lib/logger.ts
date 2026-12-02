import pino from "pino";

// Single configured pino instance — every area imports this (or a child of it) rather
// than calling console.log directly, so redaction config lives in exactly one place.
//
// `redact` only catches fields by key path; it can't see inside an opaque response body
// we might naively JSON.stringify. That's why middleware/requestLogger.ts never logs a
// raw body at all — it logs a short, field-allowlisted summary instead. This config is a
// second layer of defense for anywhere else in the app that logs a structured object
// (e.g. `logger.info({ user }, "...")`) which happens to contain one of these fields.
export const logger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === "production" ? "info" : "debug"),
  redact: {
    paths: [
      "password",
      "*.password",
      "token",
      "*.token",
      "authorization",
      "*.authorization",
      "req.headers.authorization",
      "otp",
      "*.otp",
      "verificationCode",
      "*.verificationCode",
      "photo",
      "*.photo",
      "image",
      "*.image",
      "imageUrl",
      "*.imageUrl",
      "avatarUrl",
      "*.avatarUrl",
    ],
    censor: "[REDACTED]",
  },
  transport:
    process.env.NODE_ENV === "production"
      ? undefined
      : { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } },
});
