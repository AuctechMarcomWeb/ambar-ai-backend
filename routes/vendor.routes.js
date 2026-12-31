import { Router } from "express";
import * as vendorController from "../controllers/vendor.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createVendorSchema, updateVendorSchema, updateStatusSchema, getVendorsQuerySchema, quickCreateVendorSchema } from "../validators/vendor.validator.js";

const router = Router();

// Authentication removed - Public access for GET endpoints
// router.use(authenticate);

const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// GET endpoints - No authentication (public access)
router.get("/",                           validate(getVendorsQuerySchema, "query"), vendorController.getAllVendors);
router.get("/by-vendor-code/:vendorCode", vendorController.getVendorByVendorCode);
router.get("/:id",                        vendorController.getVendorById);

// POST/PATCH/DELETE - Admin only (auth required)
router.post("/",                authenticate, adminAccess, validate(createVendorSchema),    vendorController.createVendor);
// Gate: add a missing supplier at inward gate-in
router.post("/quick",           authenticate, authorizeRoles("GATE", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"), validate(quickCreateVendorSchema), vendorController.quickCreateVendor);
router.patch("/:id",            authenticate, adminAccess, validate(updateVendorSchema),     vendorController.updateVendor);
router.patch("/:id/status",     authenticate, adminAccess, validate(updateStatusSchema),     vendorController.updateVendorStatus);
router.patch("/:id/restore",    authenticate, adminAccess, vendorController.restoreVendor);
router.delete("/:id",           authenticate, adminAccess, vendorController.softDeleteVendor);
router.delete("/:id/permanent", authenticate, adminAccess, vendorController.permanentDeleteVendor);

export default router;
