/**
 * User management routes.
 * Base: /api/v1/users
 *
 * IMPORTANT: The specific route /by-user-id/:userId must be registered
 * BEFORE the dynamic /:id route to prevent Express matching "by-user-id"
 * as an id parameter value.
 */

import { Router } from "express";
import * as userController from "../controllers/user.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createUserSchema,
  updateUserSchema,
  updateStatusSchema,
  getUsersQuerySchema,
} from "../validators/user.validator.js";

const router = Router();

router.use(authenticate);

const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

router.post(
  "/",
  adminAccess,
  validate(createUserSchema),
  userController.createUser,
);

router.get(
  "/",
  adminAccess,
  validate(getUsersQuerySchema, "query"),
  userController.getAllUsers,
);

// Dispatch managers list – allowed for the Transport Manager assign flow
router.get(
  "/dispatch-managers",
  authorizeRoles("TRANSPORT_MANAGER", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  userController.getDispatchManagers,
);

router.get("/by-user-id/:userId", adminAccess, userController.getUserByUserId);

router.get("/:id", adminAccess, userController.getUserById);

router.patch("/:id", validate(updateUserSchema), userController.updateUser);

router.patch(
  "/:id/status",
  adminAccess,
  validate(updateStatusSchema),
  userController.updateUserStatus,
);

// Admin: reset any user's password
router.patch(
  "/:id/reset-password",
  adminAccess,
  userController.adminResetPassword,
);

router.delete("/:id", adminAccess, userController.deleteUser);

export default router;
