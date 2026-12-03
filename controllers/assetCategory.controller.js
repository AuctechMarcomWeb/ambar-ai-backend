/**
 * Asset Category Controller
 * Saara logic yahin: create, get (all/byId/byCategoryId), update, status,
 * soft delete, restore, permanent delete.
 *
 * categoryId auto-generate hota hai: "0001", "0002"...
 * Soft delete = isDeleted flag; default listing me deleted nahi aate.
 */

import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextCategoryId } from "../utils/generateCategoryId.js";

// Sirf ye fields par sorting allowed
const ALLOWED_SORT = ["createdAt", "updatedAt", "categoryName", "categoryId", "assetType", "status"];

/* ────────────────────────────────────────────────
 * 1. Create
 * ──────────────────────────────────────────────── */

export const createAssetCategory = asyncHandler(async (req, res) => {
  const { categoryName, assetType, maintenance, depreciation, description, status } = req.body;

  const name = categoryName.trim();

  // Duplicate name check
  const existing = await prisma.assetCategory.findUnique({ where: { categoryName: name } });
  if (existing) throw new ApiError(409, "Category name already exists.");

  const category = await prisma.assetCategory.create({
    data: {
      categoryId: await nextCategoryId(),
      categoryName: name,
      assetType: assetType.trim(),
      maintenance: maintenance ?? null,
      depreciation: depreciation ?? null,
      description: description ?? null,
      status: status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Asset category created successfully.", category);
});

/* ────────────────────────────────────────────────
 * 2. Get All (pagination + search + filters)
 * ──────────────────────────────────────────────── */

export const getAllAssetCategories = asyncHandler(async (req, res) => {
  const {
    search, assetType, status,
    includeDeleted, startDate, endDate,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};

  // Default: soft-deleted hide. includeDeleted=true par sab dikhao.
  if (includeDeleted !== "true") where.isDeleted = false;

  // Search: name, categoryId, assetType, description
  if (search) {
    const term = search.trim();
    where.OR = [
      { categoryName: { contains: term, mode: "insensitive" } },
      { categoryId: { contains: term } },
      { assetType: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
    ];
  }

  if (assetType) where.assetType = { equals: assetType.trim(), mode: "insensitive" };
  if (status) where.status = status;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(endDate) }),
    };
  }

  const [total, categories] = await Promise.all([
    prisma.assetCategory.count({ where }),
    prisma.assetCategory.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Asset categories fetched successfully.", categories, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ────────────────────────────────────────────────
 * 3. Get By ID / By CategoryId
 * ──────────────────────────────────────────────── */

export const getAssetCategoryById = asyncHandler(async (req, res) => {
  const category = await prisma.assetCategory.findUnique({ where: { id: req.params.id } });
  if (!category || category.isDeleted) throw new ApiError(404, "Asset category not found.");
  return ApiResponse.success(res, 200, "Asset category fetched successfully.", category);
});

export const getAssetCategoryByCategoryId = asyncHandler(async (req, res) => {
  const category = await prisma.assetCategory.findUnique({
    where: { categoryId: req.params.categoryId },
  });
  if (!category || category.isDeleted) throw new ApiError(404, "Asset category not found.");
  return ApiResponse.success(res, 200, "Asset category fetched successfully.", category);
});

/* ────────────────────────────────────────────────
 * 4. Update
 * categoryId kabhi update nahi hota
 * ──────────────────────────────────────────────── */

export const updateAssetCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { categoryName, assetType, maintenance, depreciation, description } = req.body;

  const existing = await prisma.assetCategory.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Asset category not found.");

  const data = {};
  if (categoryName !== undefined) {
    const name = categoryName.trim();
    const conflict = await prisma.assetCategory.findUnique({ where: { categoryName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Category name already in use.");
    data.categoryName = name;
  }
  if (assetType !== undefined) data.assetType = assetType.trim();
  if (maintenance !== undefined) data.maintenance = maintenance;
  if (depreciation !== undefined) data.depreciation = depreciation;
  if (description !== undefined) data.description = description;

  const updated = await prisma.assetCategory.update({ where: { id }, data });
  return ApiResponse.success(res, 200, "Asset category updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 5. Status (ACTIVE / INACTIVE)
 * ──────────────────────────────────────────────── */

export const updateAssetCategoryStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.assetCategory.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Asset category not found.");

  const updated = await prisma.assetCategory.update({ where: { id }, data: { status } });
  return ApiResponse.success(res, 200, "Asset category status updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 6. Soft Delete / Restore / Permanent Delete
 * ──────────────────────────────────────────────── */

// Soft delete — record rakha jata hai, bas flag lag jata hai
export const softDeleteAssetCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.assetCategory.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Asset category not found.");

  const updated = await prisma.assetCategory.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });

  return ApiResponse.success(res, 200, "Asset category deleted (soft).", updated);
});

// Restore — soft delete wapas
export const restoreAssetCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.assetCategory.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted asset category not found.");

  const updated = await prisma.assetCategory.update({
    where: { id },
    data: { isDeleted: false, deletedAt: null },
  });

  return ApiResponse.success(res, 200, "Asset category restored successfully.", updated);
});

// Permanent delete — record hamesha ke liye hat jata hai
export const permanentDeleteAssetCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.assetCategory.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Asset category not found.");

  await prisma.assetCategory.delete({ where: { id } });

  return ApiResponse.success(res, 200, "Asset category permanently deleted.", null);
});
