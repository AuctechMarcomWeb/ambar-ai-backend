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
    secure: env.SMTP_SECURE, // true for port 465, false for 587
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      // SMTP credentials intentionally not logged
    },
  });
  mailerConfigured = true;
} else {
  console.warn(
    "SMTP credentials not configured. Email features will be unavailable."
  );
}

export { transporter, mailerConfigured };
