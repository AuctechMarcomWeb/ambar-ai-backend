/**
 * Location routes.
 * Base: /api/v1/locations
 */

import { Router } from "express";
import * as locationController from "../controllers/location.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createLocationSchema,
  updateLocationSchema,
  updateStatusSchema,
  getLocationsQuerySchema,
} from "../validators/location.validator.js";

const router = Router();

router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// POST /
router.post("/", adminAccess, validate(createLocationSchema), locationController.createLocation);

// GET /
// GATE: read-only list for the gate Add Vehicle location dropdown
router.get("/", authorizeRoles("SUPERADMIN", "ADMIN", "GATE", "FLEET_CONTROLLER"), validate(getLocationsQuerySchema, "query"), locationController.getAllLocations);

// GET /by-location-id/:locationId  — specific BEFORE /:id
router.get("/by-location-id/:locationId", adminAccess, locationController.getLocationByLocationId);

// GET /:id
router.get("/:id", adminAccess, locationController.getLocationById);

// PATCH /:id
router.patch("/:id", adminAccess, validate(updateLocationSchema), locationController.updateLocation);

// PATCH /:id/status
router.patch("/:id/status", adminAccess, validate(updateStatusSchema), locationController.updateLocationStatus);

// PATCH /:id/restore
router.patch("/:id/restore", adminAccess, locationController.restoreLocation);

// DELETE /:id — soft delete
router.delete("/:id", adminAccess, locationController.softDeleteLocation);

// DELETE /:id/permanent
router.delete("/:id/permanent", adminAccess, locationController.permanentDeleteLocation);

export default router;
