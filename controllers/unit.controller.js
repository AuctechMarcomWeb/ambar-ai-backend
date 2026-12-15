/**
 * Unit of Measurement Controller
 * unitId auto: "UNT-0001"
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextUnitId } from "../utils/generateUnitId.js";

const ALLOWED_SORT = ["createdAt","updatedAt","unitName","unitId","unitSymbol","unitCategory","status"];

export const createUnit = asyncHandler(async (req, res) => {
  const { unitName, unitSymbol, unitCategory, description, status } = req.body;

  const [byName, bySymbol] = await Promise.all([
    prisma.unit.findUnique({ where: { unitName: unitName.trim() }, select: { id: true } }),
    prisma.unit.findUnique({ where: { unitSymbol: unitSymbol.trim().toUpperCase() }, select: { id: true } }),
  ]);
  if (byName)   throw new ApiError(409, "Unit name already exists.");
  if (bySymbol) throw new ApiError(409, "Unit symbol already exists.");

  const unit = await prisma.unit.create({
    data: {
      unitId:       await nextUnitId(),
      unitName:     unitName.trim(),
      unitSymbol:   unitSymbol.trim().toUpperCase(),
      unitCategory: unitCategory || null,
      description:  description || null,
      status:       status || "ACTIVE",
    },
  });
  return ApiResponse.success(res, 201, "Unit created successfully.", unit);
});

export const getAllUnits = asyncHandler(async (req, res) => {
  const { search, unitCategory, status, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";
  const where = { isDeleted: false };

  if (status)       where.status = status;
  if (unitCategory) where.unitCategory = { equals: unitCategory, mode: "insensitive" };
  if (search) {
    const term = search.trim();
    where.OR = [
      { unitName:     { contains: term, mode: "insensitive" } },
      { unitSymbol:   { contains: term, mode: "insensitive" } },
      { unitId:       { contains: term } },
      { unitCategory: { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, units] = await Promise.all([
    prisma.unit.count({ where }),
    prisma.unit.findMany({ where, orderBy: { [safeSortBy]: sortOrder }, ...(isPagination ? { skip, take: limit } : {}) }),
  ]);
  return ApiResponse.success(res, 200, "Units fetched successfully.", units, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

export const getUnitById = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || u.isDeleted) throw new ApiError(404, "Unit not found.");
  return ApiResponse.success(res, 200, "Unit fetched successfully.", u);
});

export const updateUnit = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.unit.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Unit not found.");

  const { unitName, unitSymbol, unitCategory, description } = req.body;
  const data = {};

  if (unitName !== undefined) {
    const c = await prisma.unit.findUnique({ where: { unitName: unitName.trim() } });
    if (c && c.id !== id) throw new ApiError(409, "Unit name already in use.");
    data.unitName = unitName.trim();
  }
  if (unitSymbol !== undefined) {
    const sym = unitSymbol.trim().toUpperCase();
    const c = await prisma.unit.findUnique({ where: { unitSymbol: sym } });
    if (c && c.id !== id) throw new ApiError(409, "Unit symbol already in use.");
    data.unitSymbol = sym;
  }
  if (unitCategory !== undefined) data.unitCategory = unitCategory || null;
  if (description  !== undefined) data.description  = description || null;

  const updated = await prisma.unit.update({ where: { id }, data });
  return ApiResponse.success(res, 200, "Unit updated successfully.", updated);
});

export const updateUnitStatus = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || u.isDeleted) throw new ApiError(404, "Unit not found.");
  const updated = await prisma.unit.update({ where: { id: req.params.id }, data: { status: req.body.status } });
  return ApiResponse.success(res, 200, "Unit status updated.", updated);
});

export const softDeleteUnit = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || u.isDeleted) throw new ApiError(404, "Unit not found.");
  await prisma.unit.update({ where: { id: req.params.id }, data: { isDeleted: true, deletedAt: new Date() } });
  return ApiResponse.success(res, 200, "Unit deleted.", null);
});

export const restoreUnit = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || !u.isDeleted) throw new ApiError(404, "Deleted unit not found.");
  const updated = await prisma.unit.update({ where: { id: req.params.id }, data: { isDeleted: false, deletedAt: null } });
  return ApiResponse.success(res, 200, "Unit restored.", updated);
});

export const permanentDeleteUnit = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u) throw new ApiError(404, "Unit not found.");
  await prisma.unit.delete({ where: { id: req.params.id } });
  return ApiResponse.success(res, 200, "Unit permanently deleted.", null);
});
