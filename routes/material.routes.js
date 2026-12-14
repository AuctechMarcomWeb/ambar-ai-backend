import { Router } from "express";
import * as materialController from "../controllers/material.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createMaterialSchema, updateMaterialSchema, updateStatusSchema, getMaterialsQuerySchema } from "../validators/material.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

router.post("/",                          adminAccess, validate(createMaterialSchema),         materialController.createMaterial);
router.get("/",                           adminAccess, validate(getMaterialsQuerySchema, "query"), materialController.getAllMaterials);
router.get("/units",                      authorizeRoles("TRANSPORT_MANAGER", "DISPATCH", "GATE", "SUPERADMIN", "ADMIN"), materialController.getUnits);
router.get("/by-material-id/:materialId", adminAccess, materialController.getMaterialByMaterialId);
router.get("/:id",                        adminAccess, materialController.getMaterialById);
router.patch("/:id",                      adminAccess, validate(updateMaterialSchema),          materialController.updateMaterial);
router.patch("/:id/status",               adminAccess, validate(updateStatusSchema),            materialController.updateMaterialStatus);
router.patch("/:id/restore",              adminAccess, materialController.restoreMaterial);
router.delete("/:id",                     adminAccess, materialController.softDeleteMaterial);
router.delete("/:id/permanent",           adminAccess, materialController.permanentDeleteMaterial);

export default router;
