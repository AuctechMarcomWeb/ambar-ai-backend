/**
 * OTP generation and secure hashing.
 *
 * OTPs are NEVER stored in plaintext. We use HMAC-SHA256 keyed with
 * JWT_SECRET to produce a deterministic hash that can be re-computed
 * for verification without storing the raw OTP.
 *
 * Security properties:
 *  - Cryptographically random 6-digit OTP
 *  - Stored as keyed HMAC-SHA256 (not reversible without the key)
 *  - OTP value never appears in logs, API responses or database
 */

import crypto from "crypto";
import { env } from "../config/env.js";

/**
 * Generate a cryptographically secure 6-digit OTP string.
 * @returns {string} e.g. "483921"
 */
export function generateOTP() {
  // randomInt(100000, 999999) gives 6 digits uniformly
  const value = crypto.randomInt(100000, 1000000);
  return String(value);
}

/**
 * Hash an OTP for secure storage.
 * @param {string} otp  Raw 6-digit OTP
 * @returns {string}    Hex HMAC-SHA256 digest
 */
export function hashOTP(otp) {
  return crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(otp)
    .digest("hex");
}

/**
 * Verify a candidate OTP against a stored hash.
 * Uses timing-safe comparison to prevent timing attacks.
 * @param {string} candidate  Raw OTP from user input
 * @param {string} stored     Hex HMAC-SHA256 from database
 * @returns {boolean}
 */
export function verifyOTP(candidate, stored) {
  const candidateHash = hashOTP(candidate);
  if (candidateHash.length !== stored.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(candidateHash, "hex"),
    Buffer.from(stored, "hex")
  );
}
