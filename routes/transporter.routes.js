import { Router } from "express";
import * as transporterController from "../controllers/transporter.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createTransporterSchema, updateTransporterSchema, updateStatusSchema, getTransportersQuerySchema } from "../validators/transporter.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

router.post("/",                              adminAccess, validate(createTransporterSchema),          transporterController.createTransporter);
router.get("/",                               adminAccess, validate(getTransportersQuerySchema, "query"), transporterController.getAllTransporters);
router.get("/by-transporter-code/:transporterCode", adminAccess, transporterController.getTransporterByCode);
router.get("/:id",                            adminAccess, transporterController.getTransporterById);
router.patch("/:id",                          adminAccess, validate(updateTransporterSchema),           transporterController.updateTransporter);
router.patch("/:id/status",                   adminAccess, validate(updateStatusSchema),               transporterController.updateTransporterStatus);
router.patch("/:id/restore",                  adminAccess, transporterController.restoreTransporter);
router.delete("/:id",                         adminAccess, transporterController.softDeleteTransporter);
router.delete("/:id/permanent",               adminAccess, transporterController.permanentDeleteTransporter);

export default router;
