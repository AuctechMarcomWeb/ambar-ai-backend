import { Router } from "express";
import * as vehicleController from "../controllers/vehicle.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createVehicleSchema, updateVehicleSchema, updateStatusSchema, updateAvailabilitySchema, getVehiclesQuerySchema } from "../validators/vehicle.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// Gate entry screen (must stay above "/:id")
router.get("/gate", authorizeRoles("GATE", "FLEET_CONTROLLER"), vehicleController.getGateVehicles);

router.post("/",                        adminAccess, validate(createVehicleSchema),        vehicleController.createVehicle);
router.get("/",                         adminAccess, validate(getVehiclesQuerySchema, "query"), vehicleController.getAllVehicles);
router.get("/by-vehicle-id/:vehicleId", adminAccess, vehicleController.getVehicleByVehicleId);
router.get("/:id",                      adminAccess, vehicleController.getVehicleById);
router.patch("/:id",                    adminAccess, validate(updateVehicleSchema),         vehicleController.updateVehicle);
router.patch("/:id/status",             adminAccess, validate(updateStatusSchema),          vehicleController.updateVehicleStatus);
router.patch("/:id/availability",       adminAccess, validate(updateAvailabilitySchema),    vehicleController.updateVehicleAvailability);
router.patch("/:id/restore",            adminAccess, vehicleController.restoreVehicle);
router.delete("/:id",                   adminAccess, vehicleController.softDeleteVehicle);
router.delete("/:id/permanent",         adminAccess, vehicleController.permanentDeleteVehicle);

export default router;
