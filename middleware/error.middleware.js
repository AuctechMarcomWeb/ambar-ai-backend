/**
 * Global error-handling middleware.
 * Must be registered LAST in Express middleware chain.
 *
 * Handles:
 *  - ApiError (application errors)
 *  - Prisma errors (unique constraint, not found, FK violations)
 *  - JWT errors
 *  - Zod validation errors
 *  - Multer errors
 *  - Nodemailer / Cloudinary errors
 *  - Generic unknown errors
 *
 * Never exposes stack traces or internal DB details in production.
 */

import { ApiError } from "../utils/ApiError.js";
import { env } from "../config/env.js";

// Prisma error codes
const PRISMA_UNIQUE_VIOLATION = "P2002";
const PRISMA_NOT_FOUND = "P2025";
const PRISMA_FK_VIOLATION = "P2003";
const PRISMA_CONNECTION_ERROR = "P1001";

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal server error.";
  let errors = err.errors || [];

  // ── ApiError (our own) ──────────────────────────
  if (err instanceof ApiError) {
    return res.status(statusCode).json({
      success: false,
      message,
      errors,
    });
  }

  // ── Prisma errors ───────────────────────────────
  if (err.code === PRISMA_UNIQUE_VIOLATION) {
    const field = err.meta?.target?.[0] || "field";
    statusCode = 409;
    message = `A record with this ${field} already exists.`;
  } else if (err.code === PRISMA_NOT_FOUND) {
    statusCode = 404;
    message = "The requested record was not found.";
  } else if (err.code === PRISMA_FK_VIOLATION) {
    statusCode = 409;
    message = "Operation failed due to a related record dependency.";
  } else if (err.code === PRISMA_CONNECTION_ERROR) {
    statusCode = 503;
    message = "Database connection unavailable. Please try again later.";
  }

  // ── JWT errors ──────────────────────────────────
  else if (err.name === "JsonWebTokenError") {
    statusCode = 401;
    message = "Invalid authentication token.";
  } else if (err.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Authentication token has expired.";
  }

  // ── Multer errors ───────────────────────────────
  else if (err.name === "MulterError") {
    statusCode = 400;
    message = `File upload error: ${err.message}`;
  }

  // ── Zod (should be caught by validate middleware first) ──
  else if (err.name === "ZodError") {
    statusCode = 422;
    message = "Validation failed.";
    errors = err.errors?.map((e) => ({ field: e.path.join("."), message: e.message })) || [];
  }

  // ── Unknown errors ──────────────────────────────
  const response = {
    success: false,
    message,
    errors,
  };

  // Include stack trace only in development
  if (env.IS_DEVELOPMENT && err.stack) {
    response.stack = err.stack;
  }

  console.error(`[${new Date().toISOString()}] ${statusCode} ${message}`, {
    path: req.path,
    method: req.method,
    // Never log passwords, tokens or SMTP credentials
  });

  return res.status(statusCode).json(response);
}
