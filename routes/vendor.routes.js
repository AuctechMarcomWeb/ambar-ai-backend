import { Router } from "express";
import * as vendorController from "../controllers/vendor.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createVendorSchema, updateVendorSchema, updateStatusSchema, getVendorsQuerySchema } from "../validators/vendor.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");
const gateAccess = authorizeRoles("GATE", "TRANSPORT_MANAGER", "SUPERADMIN", "ADMIN");

router.post("/",                        adminAccess, validate(createVendorSchema),         vendorController.createVendor);
router.get("/",                         gateAccess, validate(getVendorsQuerySchema, "query"), vendorController.getAllVendors);
router.get("/by-vendor-code/:vendorCode", gateAccess, vendorController.getVendorByVendorCode);
router.get("/:id",                      gateAccess, vendorController.getVendorById);
router.patch("/:id",                    adminAccess, validate(updateVendorSchema),          vendorController.updateVendor);
router.patch("/:id/status",             adminAccess, validate(updateStatusSchema),          vendorController.updateVendorStatus);
router.patch("/:id/restore",            adminAccess, vendorController.restoreVendor);
router.delete("/:id",                   adminAccess, vendorController.softDeleteVendor);
router.delete("/:id/permanent",         adminAccess, vendorController.permanentDeleteVendor);

export default router;
