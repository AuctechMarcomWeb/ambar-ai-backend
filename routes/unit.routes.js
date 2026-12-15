/**
 * Unit Routes — /api/v1/units
 *
 * GET  /active              — ACTIVE units for workflow dropdowns (TM / Dispatch / Gate / Accounts)
 * Admin (SUPERADMIN / ADMIN): create, list, get, update, status, soft delete, restore, permanent delete
 */
import { Router } from "express";
import * as unitController from "../controllers/unit.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createUnitSchema,
  updateUnitSchema,
  updateUnitStatusSchema,
  getUnitsQuerySchema,
} from "../validators/unit.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

router.get(
  "/active",
  authorizeRoles(
    "TRANSPORT_MANAGER",
    "DISPATCH",
    "GATE",
    "ACCOUNT",
    "SUPERADMIN",
    "ADMIN",
  ),
  unitController.getActiveUnits,
);

router.post(
  "/",
  adminAccess,
  validate(createUnitSchema),
  unitController.createUnit,
);
router.get(
  "/",
  adminAccess,
  validate(getUnitsQuerySchema, "query"),
  unitController.getAllUnits,
);
router.get("/:id", adminAccess, unitController.getUnitById);
router.patch(
  "/:id",
  adminAccess,
  validate(updateUnitSchema),
  unitController.updateUnit,
);
router.patch(
  "/:id/status",
  adminAccess,
  validate(updateUnitStatusSchema),
  unitController.updateUnitStatus,
);
router.patch("/:id/restore", adminAccess, unitController.restoreUnit);
router.delete("/:id", adminAccess, unitController.softDeleteUnit);
router.delete(
  "/:id/permanent",
  adminAccess,
  unitController.permanentDeleteUnit,
);

export default router;
