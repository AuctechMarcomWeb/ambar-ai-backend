/**
 * Trip Routes — /api/v1/trips
 *
 * Role-based endpoints:
 *   DRIVER_TRANSPORTER : arrivedAtFactory, driverStatus, addExpense, getMyActiveTrip
 *   GATE               : gateIn, gateOut, gateEntry
 *   TRANSPORT_MANAGER  : acknowledgeDelay, assignToDispatch
 *   DISPATCH           : startLoading, loadingComplete
 *   HOD/EMPLOYEE/ADMIN : generateBill (account role)
 *   SUPERADMIN/ADMIN   : getTrips (all), getTripById
 *   FLEET_CONTROLLER   : can do the Gate / TM / Dispatch / Accounts steps too
 *                        (logged under their own name for tracking)
 */

import { Router } from "express";
import * as tripController from "../controllers/trip.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  arrivedAtFactorySchema,
  gateInSchema,
  gateEntrySchema,
  acknowledgeDelaySchema,
  assignToDispatchSchema,
  startLoadingSchema,
  revertStartLoadingSchema,
  loadingCompleteSchema,
  updateDispatchDetailsSchema,
  generateBillSchema,
  gateOutSchema,
  verifyInvoiceSchema,
  driverStatusSchema,
  addExpenseSchema,
  getTripQuerySchema,
  editTripStepSchema,
  undoTripStepSchema,
} from "../validators/trip.validator.js";
import { editTripStep, undoTripStep } from "../controllers/tripCorrection.controller.js";

const router = Router();
router.use(authenticate);

// ── Driver endpoints
router.post(
  "/arrived-at-factory",
  authorizeRoles("DRIVER_TRANSPORTER"),
  validate(arrivedAtFactorySchema),
  tripController.arrivedAtFactory,
);

router.post(
  "/driver-status",
  authorizeRoles("DRIVER_TRANSPORTER"),
  validate(driverStatusSchema),
  tripController.updateDriverStatus,
);

router.post(
  "/add-expense",
  authorizeRoles("DRIVER_TRANSPORTER"),
  validate(addExpenseSchema),
  tripController.addExpense,
);

router.get(
  "/my-active-trip",
  authorizeRoles("DRIVER_TRANSPORTER"),
  tripController.getMyActiveTrip,
);

// ── Gate Man endpoints
router.post(
  "/gate-in",
  authorizeRoles("GATE", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(gateInSchema),
  tripController.gateIn,
);

const gateAccess = authorizeRoles("GATE", "FLEET_CONTROLLER");
router.post("/gate-entry", gateAccess, validate(gateEntrySchema), tripController.gateEntry);

router.post(
  "/gate-out",
  authorizeRoles("GATE", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(gateOutSchema),
  tripController.gateOut,
);

// Gate checks a typed invoice number (answer: matches or not – numbers never sent to the gate)
router.post("/verify-invoice", gateAccess, validate(verifyInvoiceSchema), tripController.verifyInvoice);

router.post(
  "/force-end-trip",
  authorizeRoles("GATE", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  tripController.forceEndTrip,
);

// ── Transport Manager endpoints
router.post(
  "/acknowledge-delay",
  authorizeRoles("TRANSPORT_MANAGER", "DISPATCH", "ACCOUNT", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(acknowledgeDelaySchema),
  tripController.acknowledgeDelay,
);

router.post(
  "/assign-to-dispatch",
  authorizeRoles("TRANSPORT_MANAGER", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(assignToDispatchSchema),
  tripController.assignToDispatch,
);

// ── Dispatch Manager endpoints
router.post(
  "/start-loading",
  authorizeRoles("DISPATCH", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(startLoadingSchema),
  tripController.startLoading,
);

// Start Loading tapped by mistake → back to waiting (reason required)
router.post(
  "/revert-start-loading",
  authorizeRoles("DISPATCH", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(revertStartLoadingSchema),
  tripController.revertStartLoading,
);

router.post(
  "/update-dispatch-details",
  authorizeRoles("DISPATCH", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(updateDispatchDetailsSchema),
  tripController.updateDispatchDetails,
);

router.post(
  "/loading-complete",
  authorizeRoles("DISPATCH", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"),
  validate(loadingCompleteSchema),
  tripController.loadingComplete,
);

// ── Account (Bill generation)
router.post(
  "/generate-bill",
  authorizeRoles("ACCOUNT", "HOD", "FLEET_CONTROLLER", "ADMIN", "SUPERADMIN"),
  validate(generateBillSchema),
  tripController.generateBill,
);

// ── Corrections: Gate / TM / Dispatch / Accounts edit or cancel their own step
// (step-wise role + "next role has not acted yet" checks are in the controller)
const correctionAccess = authorizeRoles(
  "GATE", "TRANSPORT_MANAGER", "DISPATCH", "ACCOUNT", "HOD", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN",
);
router.post("/edit-step", correctionAccess, validate(editTripStepSchema), editTripStep);
router.post("/undo-step", correctionAccess, validate(undoTripStepSchema), undoTripStep);

router.get("/", validate(getTripQuerySchema, "query"), tripController.getTrips);
router.get("/:id", tripController.getTripById);

export default router;
