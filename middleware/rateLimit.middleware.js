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
 * General API rate limit: 100 requests per 15 minutes per IP.
 */
export const generalRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/**
 * Login rate limit: 50 attempts per 15 minutes per IP (dev-friendly).
 */
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      message: "Too many login attempts. Please try again after 15 minutes.",
      errors: [],
    });
  },
});

/**
 * OTP rate limit: 5 OTP requests per 10 minutes per IP.
 */
export const otpRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      message: "Too many OTP requests. Please try again after 10 minutes.",
      errors: [],
    });
  },
});
