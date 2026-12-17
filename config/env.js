/**
 * Environment variable validation and export.
 * Fails fast at startup if required variables are missing.
 */

import dotenv from "dotenv";
dotenv.config();

function required(name) {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function optional(name, defaultValue = undefined) {
  const value = process.env[name];
  if (!value || value.trim() === "") return defaultValue;
  return value.trim();
}

function optionalBool(name, defaultValue = false) {
  const value = process.env[name];
  if (!value) return defaultValue;
  return value.trim().toLowerCase() === "true";
}

function optionalInt(name, defaultValue) {
  const value = process.env[name];
  if (!value) return defaultValue;
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) return defaultValue;
  return parsed;
}

// Validate critical vars at load time
const NODE_ENV = optional("NODE_ENV", "development");
const PORT = optionalInt("PORT", 5000);

// DB
const DATABASE_URL = required("DATABASE_URL");
const DATABASE_URL_DIRECT = optional("DATABASE_URL_DIRECT") || optional("DATABASE_URL_POOLED") || DATABASE_URL;

// JWT
const JWT_SECRET = required("JWT_SECRET");
const JWT_EXPIRES_IN = optional("JWT_EXPIRES_IN", "7d");

// User ID
const USER_ID_PREFIX = optional("USER_ID_PREFIX", "AMB");

// OTP
const OTP_EXPIRY_MINUTES = optionalInt("OTP_EXPIRY_MINUTES", 5);
const OTP_RESEND_COOLDOWN_SECONDS = optionalInt("OTP_RESEND_COOLDOWN_SECONDS", 60);
const OTP_MAX_ATTEMPTS = optionalInt("OTP_MAX_ATTEMPTS", 5);
const RESET_TOKEN_EXPIRY_MINUTES = optionalInt("RESET_TOKEN_EXPIRY_MINUTES", 10);

// SMTP
const SMTP_HOST = optional("SMTP_HOST");
const SMTP_PORT = optionalInt("SMTP_PORT", 587);
const SMTP_SECURE = optionalBool("SMTP_SECURE", false);
const SMTP_USER = optional("SMTP_USER");
const SMTP_PASS = optional("SMTP_PASS");
const SMTP_FROM = optional("SMTP_FROM", SMTP_USER);

// Cloudinary
const CLOUDINARY_CLOUD_NAME = optional("CLOUDINARY_CLOUD_NAME");
const CLOUDINARY_API_KEY = optional("CLOUDINARY_API_KEY");
const CLOUDINARY_API_SECRET = optional("CLOUDINARY_API_SECRET");

// Firebase (either the full service-account JSON, or the 3 separate fields)
const FIREBASE_SERVICE_ACCOUNT = optional("FIREBASE_SERVICE_ACCOUNT");
const FIREBASE_PROJECT_ID = optional("FIREBASE_PROJECT_ID");
const FIREBASE_CLIENT_EMAIL = optional("FIREBASE_CLIENT_EMAIL");
const FIREBASE_PRIVATE_KEY = optional("FIREBASE_PRIVATE_KEY");

// App
const FRONTEND_URL = optional("FRONTEND_URL", "http://localhost:5173");
const APP_TIMEZONE = optional("APP_TIMEZONE", "Asia/Kolkata");

export const env = {
  NODE_ENV,
  PORT,
  IS_PRODUCTION: NODE_ENV === "production",
  IS_DEVELOPMENT: NODE_ENV === "development",

  DATABASE_URL,
  DATABASE_URL_DIRECT,

  JWT_SECRET,
  JWT_EXPIRES_IN,

  USER_ID_PREFIX,

  OTP_EXPIRY_MINUTES,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  RESET_TOKEN_EXPIRY_MINUTES,

  SMTP_HOST,
  SMTP_PORT,
  SMTP_SECURE,
  SMTP_USER,
  SMTP_PASS,
  SMTP_FROM,

  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET,

  FIREBASE_SERVICE_ACCOUNT,
  FIREBASE_PROJECT_ID,
  FIREBASE_CLIENT_EMAIL,
  FIREBASE_PRIVATE_KEY,

  FRONTEND_URL,
  APP_TIMEZONE,
};
