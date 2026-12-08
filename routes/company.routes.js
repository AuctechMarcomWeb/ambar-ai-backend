/**
 * Company / Facility routes.
 * Base: /api/v1/companies
 */

import { Router } from "express";
import * as companyController from "../controllers/company.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createCompanySchema,
  updateCompanySchema,
  updateStatusSchema,
  getCompaniesQuerySchema,
} from "../validators/company.validator.js";

const router = Router();

router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// POST /
router.post("/", adminAccess, validate(createCompanySchema), companyController.createCompany);

// GET /
router.get("/",  validate(getCompaniesQuerySchema, "query"), companyController.getAllCompanies);

// GET /by-company-id/:companyId  — specific BEFORE /:id
router.get("/by-company-id/:companyId", adminAccess, companyController.getCompanyByCompanyId);

// GET /:id
router.get("/:id", adminAccess, companyController.getCompanyById);

// PATCH /:id
router.patch("/:id", adminAccess, validate(updateCompanySchema), companyController.updateCompany);

// PATCH /:id/status
router.patch("/:id/status", adminAccess, validate(updateStatusSchema), companyController.updateCompanyStatus);

// PATCH /:id/restore
router.patch("/:id/restore", adminAccess, companyController.restoreCompany);

// DELETE /:id — soft delete
router.delete("/:id", adminAccess, companyController.softDeleteCompany);

// DELETE /:id/permanent
router.delete("/:id/permanent", adminAccess, companyController.permanentDeleteCompany);

export default router;
