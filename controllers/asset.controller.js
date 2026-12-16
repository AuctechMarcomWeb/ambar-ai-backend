/**
 * Asset / Machinery Controller
 * Fields: assetId (auto), assetName, assetCode, assetCategoryId (FK),
 *         facilityId (FK→Location), departmentId (FK→Department),
 *         serialNumber, manufacturer, modelNumber, purchaseDate,
 *         purchaseValue, warrantyExpiry, location, lastMaintenanceDate,
 *         nextMaintenanceDate, status (ACTIVE/UNDER_MAINTENANCE/INACTIVE)
 */

import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextAssetId } from "../utils/generateAssetId.js";

const ALLOWED_SORT = [
  "createdAt", "updatedAt", "assetId", "assetName", "assetCode",
  "status", "purchaseDate", "nextMaintenanceDate",
];

// Populated relations — include names in the response
const INCLUDES = {
  assetCategory: { select: { id: true, categoryId: true, categoryName: true, assetType: true } },
  facility:      { select: { id: true, locationId: true, locationName: true, locationCode: true } },
  department:    { select: { id: true, departmentId: true, departmentName: true, departmentCode: true } },
};

/* ────────────────────────────────────────────────
 * Helpers
 * ──────────────────────────────────────────────── */

async function findAssetOr404(id) {
  const asset = await prisma.asset.findUnique({ where: { id }, include: INCLUDES });
  if (!asset || asset.isDeleted) throw new ApiError(404, "Asset not found.");
  return asset;
}

async function validateRelations({ assetCategoryId, facilityId, departmentId }) {
  if (assetCategoryId) {
    const cat = await prisma.assetCategory.findUnique({ where: { id: assetCategoryId } });
    if (!cat || cat.isDeleted) throw new ApiError(404, "Asset category not found.");
  }
  if (facilityId) {
    const loc = await prisma.location.findUnique({ where: { id: facilityId } });
    if (!loc || loc.isDeleted) throw new ApiError(404, "Facility (location) not found.");
  }
  if (departmentId) {
    const dept = await prisma.department.findUnique({ where: { id: departmentId } });
    if (!dept || dept.isDeleted) throw new ApiError(404, "Department not found.");
  }
}

/* ────────────────────────────────────────────────
 * 1. Create
 * ──────────────────────────────────────────────── */

export const createAsset = asyncHandler(async (req, res) => {
  const {
    assetName, assetCode, assetCategoryId, facilityId, departmentId,
    serialNumber, manufacturer, modelNumber, purchaseDate, purchaseValue,
    warrantyExpiry, location, lastMaintenanceDate, nextMaintenanceDate, status,
  } = req.body;

  await validateRelations({ assetCategoryId, facilityId, departmentId });

  const [byName, byCode] = await Promise.all([
    prisma.asset.findUnique({ where: { assetName: assetName.trim() }, select: { id: true } }),
    prisma.asset.findUnique({ where: { assetCode: assetCode.trim() }, select: { id: true } }),
  ]);
  if (byName) throw new ApiError(409, "Asset name already exists.");
  if (byCode) throw new ApiError(409, "Asset code already exists.");

  const asset = await prisma.asset.create({
    data: {
      assetId: await nextAssetId(),
      assetName: assetName.trim(),
      assetCode: assetCode.trim(),
      assetCategoryId,
      facilityId:          facilityId || null,
      departmentId:        departmentId || null,
      serialNumber:        serialNumber || null,
      manufacturer:        manufacturer || null,
      modelNumber:         modelNumber || null,
      purchaseDate:        purchaseDate || null,
      purchaseValue:       purchaseValue ?? null,
      warrantyExpiry:      warrantyExpiry || null,
      location:            location || null,
      lastMaintenanceDate: lastMaintenanceDate || null,
      nextMaintenanceDate: nextMaintenanceDate || null,
      status:              status || "ACTIVE",
    },
    include: INCLUDES,
  });

  return ApiResponse.success(res, 201, "Asset created successfully.", asset);
});

/* ────────────────────────────────────────────────
 * 2. Get All
 * ──────────────────────────────────────────────── */

export const getAllAssets = asyncHandler(async (req, res) => {
  const {
    search, assetCategoryId, facilityId, departmentId, status,
    includeDeleted, startDate, endDate, maintenanceDueFrom, maintenanceDueTo,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};
  if (includeDeleted !== "true") where.isDeleted = false;

  if (search) {
    const term = search.trim();
    where.OR = [
      { assetName: { contains: term, mode: "insensitive" } },
      { assetCode: { contains: term, mode: "insensitive" } },
      { assetId:   { contains: term } },
      { manufacturer: { contains: term, mode: "insensitive" } },
      { assetCategory: { categoryName: { contains: term, mode: "insensitive" } } },
      { facility:      { locationName:  { contains: term, mode: "insensitive" } } },
    ];
  }

  if (assetCategoryId) where.assetCategoryId = assetCategoryId;
  if (facilityId)      where.facilityId      = facilityId;
  if (departmentId)    where.departmentId     = departmentId;
  if (status)          where.status           = status;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate   && { lte: new Date(endDate) }),
    };
  }

  if (maintenanceDueFrom || maintenanceDueTo) {
    where.nextMaintenanceDate = {
      ...(maintenanceDueFrom && { gte: new Date(maintenanceDueFrom) }),
      ...(maintenanceDueTo   && { lte: new Date(maintenanceDueTo) }),
    };
  }

  const [total, assets] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      include: INCLUDES,
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Assets fetched successfully.", assets, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});


export const getAssetById = asyncHandler(async (req, res) => {
  const asset = await findAssetOr404(req.params.id);
  return ApiResponse.success(res, 200, "Asset fetched successfully.", asset);
});

export const getAssetByAssetId = asyncHandler(async (req, res) => {
  const asset = await prisma.asset.findUnique({
    where: { assetId: req.params.assetId.toUpperCase() },
    include: INCLUDES,
  });
  if (!asset || asset.isDeleted) throw new ApiError(404, "Asset not found.");
  return ApiResponse.success(res, 200, "Asset fetched successfully.", asset);
});

/* ────────────────────────────────────────────────
 * 4. Update
 * ──────────────────────────────────────────────── */

export const updateAsset = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await findAssetOr404(id);

  const {
    assetName, assetCode, assetCategoryId, facilityId, departmentId,
    serialNumber, manufacturer, modelNumber, purchaseDate, purchaseValue,
    warrantyExpiry, location, lastMaintenanceDate, nextMaintenanceDate,
  } = req.body;

  await validateRelations({ assetCategoryId, facilityId, departmentId });

  const data = {};

  if (assetName !== undefined) {
    const name = assetName.trim();
    const conflict = await prisma.asset.findUnique({ where: { assetName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Asset name already in use.");
    data.assetName = name;
  }
  if (assetCode !== undefined) {
    const code = assetCode.trim();
    const conflict = await prisma.asset.findUnique({ where: { assetCode: code } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Asset code already in use.");
    data.assetCode = code;
  }
  if (assetCategoryId  !== undefined) data.assetCategoryId     = assetCategoryId;
  if (facilityId       !== undefined) data.facilityId           = facilityId || null;
  if (departmentId     !== undefined) data.departmentId         = departmentId || null;
  if (serialNumber     !== undefined) data.serialNumber         = serialNumber || null;
  if (manufacturer     !== undefined) data.manufacturer         = manufacturer || null;
  if (modelNumber      !== undefined) data.modelNumber          = modelNumber || null;
  if (purchaseDate     !== undefined) data.purchaseDate         = purchaseDate || null;
  if (purchaseValue    !== undefined) data.purchaseValue        = purchaseValue ?? null;
  if (warrantyExpiry   !== undefined) data.warrantyExpiry       = warrantyExpiry || null;
  if (location         !== undefined) data.location             = location || null;
  if (lastMaintenanceDate !== undefined) data.lastMaintenanceDate = lastMaintenanceDate || null;
  if (nextMaintenanceDate !== undefined) data.nextMaintenanceDate = nextMaintenanceDate || null;

  const updated = await prisma.asset.update({ where: { id }, data, include: INCLUDES });
  return ApiResponse.success(res, 200, "Asset updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 5. Status
 * ──────────────────────────────────────────────── */

export const updateAssetStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  await findAssetOr404(id);

  const updated = await prisma.asset.update({
    where: { id },
    data: { status },
    include: INCLUDES,
  });
  return ApiResponse.success(res, 200, "Asset status updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 6. Soft Delete / Restore / Permanent Delete
 * ──────────────────────────────────────────────── */

export const softDeleteAsset = asyncHandler(async (req, res) => {
  const { id } = req.params;
  await findAssetOr404(id);

  const updated = await prisma.asset.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  return ApiResponse.success(res, 200, "Asset deleted (soft).", updated);
});

export const restoreAsset = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.asset.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted asset not found.");

  const updated = await prisma.asset.update({
    where: { id },
    data: { isDeleted: false, deletedAt: null },
    include: INCLUDES,
  });
  return ApiResponse.success(res, 200, "Asset restored successfully.", updated);
});

export const permanentDeleteAsset = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.asset.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Asset not found.");

  await prisma.asset.delete({ where: { id } });
  return ApiResponse.success(res, 200, "Asset permanently deleted.", null);
});
