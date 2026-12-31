import { Router } from "express";
import * as driverController from "../controllers/driver.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createDriverSchema, updateDriverSchema, updateStatusSchema, getDriversQuerySchema } from "../validators/driver.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// Gate entry screen driver picker (must stay above "/:id")
router.get("/gate", authorizeRoles("GATE", "FLEET_CONTROLLER"), driverController.getGateDrivers);

router.post("/",                      adminAccess, validate(createDriverSchema),         driverController.createDriver);
router.get("/",                       adminAccess, validate(getDriversQuerySchema, "query"), driverController.getAllDrivers);
router.get("/by-driver-id/:driverId", adminAccess, driverController.getDriverByDriverId);
router.get("/:id",                    adminAccess, driverController.getDriverById);
router.patch("/:id",                  adminAccess, validate(updateDriverSchema),          driverController.updateDriver);
router.patch("/:id/status",           adminAccess, validate(updateStatusSchema),          driverController.updateDriverStatus);
router.delete("/:id",                 adminAccess, driverController.deleteDriver);

export default router;
