import { Router } from "express";
import * as employeeController from "../controllers/employee.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { createEmployeeSchema, updateEmployeeSchema, updateStatusSchema, getEmployeesQuerySchema } from "../validators/employee.validator.js";

const router = Router();
router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

router.post("/",                      adminAccess, validate(createEmployeeSchema),          employeeController.createEmployee);
router.get("/",                       adminAccess, validate(getEmployeesQuerySchema, "query"), employeeController.getAllEmployees);
router.get("/by-emp-id/:empId",       adminAccess, employeeController.getEmployeeByEmpId);
router.get("/:id",                    adminAccess, employeeController.getEmployeeById);
router.patch("/:id",                  adminAccess, validate(updateEmployeeSchema),           employeeController.updateEmployee);
router.patch("/:id/status",           adminAccess, validate(updateStatusSchema),             employeeController.updateEmployeeStatus);
router.delete("/:id",                 adminAccess, employeeController.deleteEmployee);

export default router;
