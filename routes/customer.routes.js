import { Router } from "express";
import * as customerController from "../controllers/customer.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createCustomerSchema, updateCustomerSchema, updateStatusSchema, getCustomersQuerySchema, quickCreateCustomerSchema } from "../validators/customer.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

router.post("/",                          adminAccess, validate(createCustomerSchema),         customerController.createCustomer);
// Dispatch Manager / Gate: add a missing customer while choosing it for a trip
router.post("/quick",                     authorizeRoles("DISPATCH", "GATE", "FLEET_CONTROLLER", "SUPERADMIN", "ADMIN"), validate(quickCreateCustomerSchema), customerController.quickCreateCustomer);
router.get("/",                            validate(getCustomersQuerySchema, "query"), customerController.getAllCustomers);
router.get("/by-party-code/:partyCode",   adminAccess, customerController.getCustomerByPartyCode);
router.get("/:id",                        adminAccess, customerController.getCustomerById);
router.patch("/:id",                      adminAccess, validate(updateCustomerSchema),          customerController.updateCustomer);
router.patch("/:id/status",               adminAccess, validate(updateStatusSchema),            customerController.updateCustomerStatus);
router.patch("/:id/restore",              adminAccess, customerController.restoreCustomer);
router.delete("/:id",                     adminAccess, customerController.softDeleteCustomer);
router.delete("/:id/permanent",           adminAccess, customerController.permanentDeleteCustomer);

export default router;
