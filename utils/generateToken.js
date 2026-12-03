/**
 * JWT generation and verification utilities.
 *
 * Token types:
 *   ACCESS  – normal authentication token
 *   RESET   – short-lived, single-use password reset token
 */

import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

const ALGORITHM = "HS256";

/**
 * Sign a JWT access token.
 * @param {object} payload  Must include sub (uuid), userId, roles
 * @returns {string} Signed JWT
 */
export function signAccessToken(payload) {
  return jwt.sign(
    {
      sub: payload.sub,
      userId: payload.userId,
      roles: payload.roles,
      type: "ACCESS",
    },
    env.JWT_SECRET,
    {
      expiresIn: env.JWT_EXPIRES_IN,
      algorithm: ALGORITHM,
    }
  );
}

/**
 * Sign a short-lived reset token.
 * @param {string} userId  Internal UUID
 * @returns {string} Signed JWT
 */
export function signResetToken(userId) {
  return jwt.sign(
    {
      sub: userId,
      type: "RESET",
    },
    env.JWT_SECRET,
    {
      expiresIn: `${env.RESET_TOKEN_EXPIRY_MINUTES}m`,
      algorithm: ALGORITHM,
    }
  );
}

/**
 * Verify and decode a JWT.
 * @param {string} token
 * @returns {object} Decoded payload
 * @throws  {jwt.JsonWebTokenError | jwt.TokenExpiredError}
 */
export function verifyToken(token) {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: [ALGORITHM] });
}
