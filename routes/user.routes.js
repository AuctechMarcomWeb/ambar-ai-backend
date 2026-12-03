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

// All user routes require authentication
router.use(authenticate);

const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// POST /api/v1/users
router.post("/", adminAccess, validate(createUserSchema), userController.createUser);

// GET /api/v1/users
router.get("/", adminAccess, validate(getUsersQuerySchema, "query"), userController.getAllUsers);

// GET /api/v1/users/by-user-id/:userId  — specific BEFORE /:id
router.get("/by-user-id/:userId", adminAccess, userController.getUserByUserId);

// GET /api/v1/users/:id
router.get("/:id", adminAccess, userController.getUserById);

// PATCH /api/v1/users/:id
router.patch("/:id", adminAccess, validate(updateUserSchema), userController.updateUser);

// PATCH /api/v1/users/:id/status
router.patch(
  "/:id/status",
  adminAccess,
  validate(updateStatusSchema),
  userController.updateUserStatus
);

// DELETE /api/v1/users/:id
router.delete("/:id", adminAccess, userController.deleteUser);

export default router;
