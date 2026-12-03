

import { Router } from "express";
import * as assetCategoryController from "../controllers/assetCategory.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createAssetCategorySchema,
  updateAssetCategorySchema,
  updateStatusSchema,
  getAssetCategoriesQuerySchema,
} from "../validators/assetCategory.validator.js";

const router = Router();

router.use(authenticate);

const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

// POST / — create
router.post("/", adminAccess, validate(createAssetCategorySchema), assetCategoryController.createAssetCategory);

// GET / — all with pagination/filters
router.get("/", adminAccess, validate(getAssetCategoriesQuerySchema, "query"), assetCategoryController.getAllAssetCategories);

// GET /by-category-id/:categoryId  — specific BEFORE /:id
router.get("/by-category-id/:categoryId", adminAccess, assetCategoryController.getAssetCategoryByCategoryId);

// GET /:id
router.get("/:id", adminAccess, assetCategoryController.getAssetCategoryById);

// PATCH /:id — update
router.patch("/:id", adminAccess, validate(updateAssetCategorySchema), assetCategoryController.updateAssetCategory);

// PATCH /:id/status — active/inactive
router.patch("/:id/status", adminAccess, validate(updateStatusSchema), assetCategoryController.updateAssetCategoryStatus);

// PATCH /:id/restore — soft delete undo
router.patch("/:id/restore", adminAccess, assetCategoryController.restoreAssetCategory);

// DELETE /:id — soft delete
router.delete("/:id", adminAccess, assetCategoryController.softDeleteAssetCategory);

// DELETE /:id/permanent — permanent delete
router.delete("/:id/permanent", adminAccess, assetCategoryController.permanentDeleteAssetCategory);

export default router;
