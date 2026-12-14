/**
 * Material Controller
 * materialId auto: "MAT-0001", materialCode unique e.g. "RM-STL-01"
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextMaterialId } from "../utils/generateMaterialId.js";

const ALLOWED_SORT = ["createdAt","updatedAt","materialName","materialId","materialCode","materialCategory","status"];

/* ── Units list (distinct defaultUnit from ACTIVE materials) ── */
export const getUnits = asyncHandler(async (req, res) => {
  const rows = await prisma.material.findMany({
    where: { status: "ACTIVE", isDeleted: false, defaultUnit: { not: null } },
    select: { defaultUnit: true },
    distinct: ["defaultUnit"],
    orderBy: { defaultUnit: "asc" },
  });

  const units = rows.map((r) => r.defaultUnit).filter(Boolean);
  const data = units.length ? units : ["KG", "TON", "BAGS", "PCS", "LTR"];

  return ApiResponse.success(res, 200, "Units fetched successfully.", data);
});

/* ── Create ───────────────────────────────── */
export const createMaterial = asyncHandler(async (req, res) => {
  const { materialCode, materialName, materialCategory, materialDescription,
    materialSpecification, defaultUnit, hsnCode, minimumQuantity, status } = req.body;

  const [byCode, byName] = await Promise.all([
    prisma.material.findUnique({ where: { materialCode: materialCode.trim().toUpperCase() }, select: { id: true } }),
    prisma.material.findUnique({ where: { materialName: materialName.trim() }, select: { id: true } }),
  ]);
  if (byCode) throw new ApiError(409, "Material code already exists.");
  if (byName) throw new ApiError(409, "Material name already exists.");

  const material = await prisma.material.create({
    data: {
      materialId:            await nextMaterialId(),
      materialCode:          materialCode.trim().toUpperCase(),
      materialName:          materialName.trim(),
      materialCategory:      materialCategory || null,
      materialDescription:   materialDescription || null,
      materialSpecification: materialSpecification || null,
      defaultUnit:           defaultUnit || null,
      hsnCode:               hsnCode || null,
      minimumQuantity:       minimumQuantity ?? null,
      status:                status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Material created successfully.", material);
});

/* ── Get All ──────────────────────────────── */
export const getAllMaterials = asyncHandler(async (req, res) => {
  const { search, materialCategory, status, includeDeleted,
    sortBy = "createdAt", sortOrder = "desc" } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";
  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;
  if (status)           where.status = status;
  if (materialCategory) where.materialCategory = { equals: materialCategory, mode: "insensitive" };
  if (search) {
    const term = search.trim();
    where.OR = [
      { materialName:  { contains: term, mode: "insensitive" } },
      { materialCode:  { contains: term, mode: "insensitive" } },
      { materialId:    { contains: term } },
      { materialCategory: { contains: term, mode: "insensitive" } },
      { hsnCode:       { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, materials] = await Promise.all([
    prisma.material.count({ where }),
    prisma.material.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Materials fetched successfully.", materials, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / MaterialId ───────────────── */
export const getMaterialById = asyncHandler(async (req, res) => {
  const m = await prisma.material.findUnique({ where: { id: req.params.id } });
  if (!m || m.isDeleted) throw new ApiError(404, "Material not found.");
  return ApiResponse.success(res, 200, "Material fetched successfully.", m);
});

export const getMaterialByMaterialId = asyncHandler(async (req, res) => {
  const m = await prisma.material.findUnique({ where: { materialId: req.params.materialId.toUpperCase() } });
  if (!m || m.isDeleted) throw new ApiError(404, "Material not found.");
  return ApiResponse.success(res, 200, "Material fetched successfully.", m);
});

/* ── Update ───────────────────────────────── */
export const updateMaterial = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.material.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Material not found.");

  const { materialCode, materialName, materialCategory, materialDescription,
    materialSpecification, defaultUnit, hsnCode, minimumQuantity } = req.body;

  const data = {};
  if (materialCode !== undefined) {
    const code = materialCode.trim().toUpperCase();
    const c = await prisma.material.findUnique({ where: { materialCode: code } });
    if (c && c.id !== id) throw new ApiError(409, "Material code already in use.");
    data.materialCode = code;
  }
  if (materialName !== undefined) {
    const name = materialName.trim();
    const c = await prisma.material.findUnique({ where: { materialName: name } });
    if (c && c.id !== id) throw new ApiError(409, "Material name already in use.");
    data.materialName = name;
  }
  if (materialCategory      !== undefined) data.materialCategory      = materialCategory || null;
  if (materialDescription   !== undefined) data.materialDescription   = materialDescription || null;
  if (materialSpecification !== undefined) data.materialSpecification = materialSpecification || null;
  if (defaultUnit           !== undefined) data.defaultUnit           = defaultUnit || null;
  if (hsnCode               !== undefined) data.hsnCode               = hsnCode || null;
  if (minimumQuantity       !== undefined) data.minimumQuantity       = minimumQuantity ?? null;

  const updated = await prisma.material.update({ where: { id }, data });
  return ApiResponse.success(res, 200, "Material updated successfully.", updated);
});

/* ── Status ───────────────────────────────── */
export const updateMaterialStatus = asyncHandler(async (req, res) => {
  const m = await prisma.material.findUnique({ where: { id: req.params.id } });
  if (!m || m.isDeleted) throw new ApiError(404, "Material not found.");
  const updated = await prisma.material.update({ where: { id: req.params.id }, data: { status: req.body.status } });
  return ApiResponse.success(res, 200, "Material status updated.", updated);
});

/* ── Soft / Restore / Hard Delete ────────── */
export const softDeleteMaterial = asyncHandler(async (req, res) => {
  const m = await prisma.material.findUnique({ where: { id: req.params.id } });
  if (!m || m.isDeleted) throw new ApiError(404, "Material not found.");
  await prisma.material.update({ where: { id: req.params.id }, data: { isDeleted: true, deletedAt: new Date() } });
  return ApiResponse.success(res, 200, "Material deleted (soft).", null);
});

export const restoreMaterial = asyncHandler(async (req, res) => {
  const m = await prisma.material.findUnique({ where: { id: req.params.id } });
  if (!m || !m.isDeleted) throw new ApiError(404, "Deleted material not found.");
  const updated = await prisma.material.update({ where: { id: req.params.id }, data: { isDeleted: false, deletedAt: null } });
  return ApiResponse.success(res, 200, "Material restored.", updated);
});

export const permanentDeleteMaterial = asyncHandler(async (req, res) => {
  const m = await prisma.material.findUnique({ where: { id: req.params.id } });
  if (!m) throw new ApiError(404, "Material not found.");
  await prisma.material.delete({ where: { id: req.params.id } });
  return ApiResponse.success(res, 200, "Material permanently deleted.", null);
});
