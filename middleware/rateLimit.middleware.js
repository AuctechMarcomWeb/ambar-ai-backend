
/**
 * Rate limiting middleware using express-rate-limit.
 */

import rateLimit from "express-rate-limit";

const rateLimitHandler = (req, res) => {
  res.status(429).json({
    success: false,
    message: "Too many requests. Please try again later.",
    errors: [],
  });
};

/**
 * General API rate limit:
 * 10000 requests per 15 minutes per IP.
 */
export const generalRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/**
 * Login rate limit:
 * 1000 attempts per 15 minutes per IP.
 */
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      message: "Too many login attempts. Please try again later.",
      errors: [],
    });
  },
});

/**
 * OTP rate limit:
 * 100 requests per 10 minutes per IP.
 */
export const otpRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      message: "Too many OTP requests. Please try again later.",
      errors: [],
    });
  },
});
