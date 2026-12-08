/**
 * Nodemailer transporter configuration.
 * Supports Gmail SMTP and any custom SMTP provider.
 * Missing SMTP credentials produce a warning; email features fail gracefully at send time.
 */

import nodemailer from "nodemailer";
import { env } from "./env.js";

let transporter = null;
let mailerConfigured = false;

if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
    // Connection pool — ek baar connect, multiple emails usi se
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    // Connection timeout
    connectionTimeout: 10000, // 10s
    greetingTimeout:   5000,  // 5s
    socketTimeout:     15000, // 15s
  });
  mailerConfigured = true;
} else {
  console.warn(
    "SMTP credentials not configured. Email features will be unavailable."
  );
}

export { transporter, mailerConfigured };
