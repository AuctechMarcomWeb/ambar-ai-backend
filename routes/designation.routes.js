/**
 * Designation routes.
 * Base: /api/v1/designations
 */

import { Router } from "express";
import * as designationController from "../controllers/designation.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createDesignationSchema,
  updateDesignationSchema,
  updateStatusSchema,
  getDesignationsQuerySchema,
} from "../validators/designation.validator.js";

const router = Router();

router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// POST /
router.post("/", adminAccess, validate(createDesignationSchema), designationController.createDesignation);

// GET /
router.get("/", adminAccess, validate(getDesignationsQuerySchema, "query"), designationController.getAllDesignations);

// GET /by-designation-id/:designationId  — specific BEFORE /:id
router.get("/by-designation-id/:designationId", adminAccess, designationController.getDesignationByDesignationId);

// GET /:id
router.get("/:id", adminAccess, designationController.getDesignationById);

// PATCH /:id
router.patch("/:id", adminAccess, validate(updateDesignationSchema), designationController.updateDesignation);

// PATCH /:id/status
router.patch("/:id/status", adminAccess, validate(updateStatusSchema), designationController.updateDesignationStatus);

// PATCH /:id/restore
router.patch("/:id/restore", adminAccess, designationController.restoreDesignation);

// DELETE /:id — soft delete
router.delete("/:id", adminAccess, designationController.softDeleteDesignation);

// DELETE /:id/permanent
router.delete("/:id/permanent", adminAccess, designationController.permanentDeleteDesignation);

export default router;
