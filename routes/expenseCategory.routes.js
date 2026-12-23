import express from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createExpenseCategorySchema,
  updateExpenseCategorySchema,
  updateStatusSchema,
  getExpenseCategoriesQuerySchema,
} from "../validators/expenseCategory.validator.js";
import {
  createExpenseCategory,
  getExpenseCategories,
  getExpenseCategoryById,
  updateExpenseCategory,
  updateExpenseCategoryStatus,
  deleteExpenseCategory,
} from "../controllers/expenseCategory.controller.js";

const router = express.Router();

router.use(authenticate);

const adminAccess = authorizeRoles("SUPERADMIN", "HOD");

// CREATE
router.post(
  "/",
  adminAccess,
  validate(createExpenseCategorySchema),
  createExpenseCategory
);

// GET ALL (with pagination & filters)
router.get(
  "/",
  validate(getExpenseCategoriesQuerySchema, "query"),
  getExpenseCategories
);

// GET BY ID
router.get("/:id", getExpenseCategoryById);

// UPDATE
router.patch(
  "/:id",
  adminAccess,
  validate(updateExpenseCategorySchema),
  updateExpenseCategory
);

// UPDATE STATUS
router.patch(
  "/:id/status",
  adminAccess,
  validate(updateStatusSchema),
  updateExpenseCategoryStatus
);

// SOFT DELETE
router.delete(
  "/:id",
  authorizeRoles("SUPERADMIN"),
  deleteExpenseCategory
);

export default router;
