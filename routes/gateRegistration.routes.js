/**
 * Gate Registration Routes — /api/v1/gate-registration (GATE only)
 * New vehicle + driver registration at the gate, transporter lookup / add.
 */
import { Router } from "express";
import * as c from "../controllers/gateRegistration.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  gateTransportersQuerySchema,
  gateCreateTransporterSchema,
  gateRegistrationSchema,
} from "../validators/gateRegistration.validator.js";

const router = Router();
router.use(authenticate);
router.use(authorizeRoles("GATE", "FLEET_CONTROLLER"));

router.get("/options", c.getOptions);
router.get("/transporters", validate(gateTransportersQuerySchema, "query"), c.getTransporters);
router.post("/transporters", validate(gateCreateTransporterSchema), c.createTransporter);
router.post("/", validate(gateRegistrationSchema), c.registerVehicleAndDriver);

export default router;
