/**
 * Department routes.
 * Base: /api/v1/departments
 */

import { Router } from "express";
import * as departmentController from "../controllers/department.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createDepartmentSchema,
  updateDepartmentSchema,
  updateStatusSchema,
  getDepartmentsQuerySchema,
} from "../validators/department.validator.js";

const router = Router();

router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// POST /
router.post("/", adminAccess, validate(createDepartmentSchema), departmentController.createDepartment);

// GET /
router.get("/", adminAccess, validate(getDepartmentsQuerySchema, "query"), departmentController.getAllDepartments);

// GET /by-department-id/:departmentId  — specific BEFORE /:id
router.get("/by-department-id/:departmentId", adminAccess, departmentController.getDepartmentByDepartmentId);

// GET /:id
router.get("/:id", adminAccess, departmentController.getDepartmentById);

// PATCH /:id
router.patch("/:id", adminAccess, validate(updateDepartmentSchema), departmentController.updateDepartment);

// PATCH /:id/status
router.patch("/:id/status", adminAccess, validate(updateStatusSchema), departmentController.updateDepartmentStatus);

// PATCH /:id/restore
router.patch("/:id/restore", adminAccess, departmentController.restoreDepartment);

// DELETE /:id — soft delete
router.delete("/:id", adminAccess, departmentController.softDeleteDepartment);

// DELETE /:id/permanent
router.delete("/:id/permanent", adminAccess, departmentController.permanentDeleteDepartment);

export default router;
