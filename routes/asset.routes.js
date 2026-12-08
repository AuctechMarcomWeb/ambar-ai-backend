/**
 * Asset / Machinery routes.
 * Base: /api/v1/assets
 */

import { Router } from "express";
import * as assetController from "../controllers/asset.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
  createAssetSchema,
  updateAssetSchema,
  updateStatusSchema,
  getAssetsQuerySchema,
} from "../validators/asset.validator.js";

const router = Router();

router.use(authenticate);
const adminAccess = authorizeRoles("SUPERADMIN", "ADMIN");

router.post("/",                        adminAccess, validate(createAssetSchema),        assetController.createAsset);
router.get("/",                         adminAccess, validate(getAssetsQuerySchema, "query"), assetController.getAllAssets);
router.get("/by-asset-id/:assetId",     adminAccess, assetController.getAssetByAssetId);
router.get("/:id",                      adminAccess, assetController.getAssetById);
router.patch("/:id",                    adminAccess, validate(updateAssetSchema),        assetController.updateAsset);
router.patch("/:id/status",             adminAccess, validate(updateStatusSchema),       assetController.updateAssetStatus);
router.patch("/:id/restore",            adminAccess, assetController.restoreAsset);
router.delete("/:id",                   adminAccess, assetController.softDeleteAsset);
router.delete("/:id/permanent",         adminAccess, assetController.permanentDeleteAsset);

export default router;
