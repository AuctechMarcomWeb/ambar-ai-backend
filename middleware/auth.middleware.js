/**
 * Authentication middleware.
 *
 * Extracts the Bearer token, verifies it, fetches the current DB user record,
 * and rejects if the user is inactive or the token was issued before the last
 * password change / logout (token invalidation fence).
 */

import { verifyToken } from "../utils/generateToken.js";
import { ApiError } from "../utils/ApiError.js";
import prisma from "../config/db.js";

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new ApiError(401, "Authentication token is required.");
    }

    const token = authHeader.split(" ")[1];
    if (!token) throw new ApiError(401, "Authentication token is required.");

    let payload;
    try {
      payload = verifyToken(token);
    } catch (err) {
      if (err.name === "TokenExpiredError") throw new ApiError(401, "Token has expired.");
      throw new ApiError(401, "Invalid authentication token.");
    }

    if (payload.type !== "ACCESS") {
      throw new ApiError(401, "Invalid token type.");
    }

    // Fetch current user record from DB (never trust stale JWT claims alone)
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        userId: true,
        name: true,
        email: true,
        roles: true,
        status: true,
        mustChangePassword: true,
        passwordChangedAt: true,
        fcmToken: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) throw new ApiError(401, "User not found.");
    if (user.status !== "ACTIVE") {
      throw new ApiError(403, "Your account is inactive.");
    }

    // Token invalidation fence: reject tokens issued before the last password change/logout
    if (user.passwordChangedAt) {
      const tokenIssuedAt = payload.iat * 1000; // JWT iat is in seconds
      const fenceTime = new Date(user.passwordChangedAt).getTime();
      if (tokenIssuedAt < fenceTime) {
        throw new ApiError(401, "Session has been invalidated. Please log in again.");
      }
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}
