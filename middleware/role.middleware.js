/**
 * Role-based access control middleware.
 *
 * Usage:
 *   router.post('/users', authenticate, authorizeRoles('SUPERADMIN', 'ADMIN'), handler)
 *
 * Uses current DB roles from req.user (populated by authenticate middleware),
 * not roles from the JWT payload, to prevent stale-role exploitation.
 */

import { ApiError } from "../utils/ApiError.js";

/**
 * Returns an Express middleware that allows access if the authenticated user
 * has at least one of the specified roles.
 *
 * @param {...string} roles  Allowed role strings
 */
export function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, "Authentication required."));
    }

    const userRoles = req.user.roles || [];
    const hasRole = roles.some((role) => userRoles.includes(role));

    if (!hasRole) {
      return next(
        new ApiError(403, `Access denied. Required role(s): ${roles.join(", ")}.`)
      );
    }

    next();
  };
}
