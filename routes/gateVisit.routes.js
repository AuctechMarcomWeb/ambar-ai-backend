/**
 * Gate Visit Routes — /api/v1/gate-visits (private / guest vehicles)
 * GATE only.
 */
import { Router } from "express";
import * as gateVisitController from "../controllers/gateVisit.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createGateVisitSchema,
  exitGateVisitSchema,
  getGateVisitsQuerySchema,
} from "../validators/gateVisit.validator.js";

const router = Router();
router.use(authenticate);
router.use(authorizeRoles("GATE", "FLEET_CONTROLLER"));

router.post("/",          validate(createGateVisitSchema),           gateVisitController.createGateVisit);
router.get("/",           validate(getGateVisitsQuerySchema, "query"), gateVisitController.getGateVisits);
router.post("/:id/exit",  validate(exitGateVisitSchema),             gateVisitController.exitGateVisit);

export default router;
