import rateLimit from "express-rate-limit";

// Zero rate limiting anywhere was a known gap from the original app (login
// attempts, password resets, verification codes all unlimited) — these are
// the endpoints worth protecting first: the ones that let an attacker guess
// a password, spam someone's phone with SMS, or brute-force an OTP.
//
// Keyed by IP (express-rate-limit's default) since none of these routes are
// behind auth yet at the point they run.

// Login: slow down password guessing without locking out someone who just
// mistypes it a few times in a row.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
});

// OTP/verification-code endpoints (register start/verify/resend, forgot-password):
// each one sends or checks a 4-6 digit code, so this is the real brute-force
// and SMS-spam surface.
export const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait a few minutes and try again." },
});

// Forgot-password: generates and texts out a temporary password — same
// SMS-spam concern as the OTP endpoints, kept separate so tuning one never
// accidentally loosens the other.
export const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many password reset requests. Please wait a few minutes and try again." },
});
