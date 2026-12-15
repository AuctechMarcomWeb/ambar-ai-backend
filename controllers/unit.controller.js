/**
 * Unit Controller — Unit master (KG, TON, BAGS ...)
 * unitId auto: "UNT-0001", unitSymbol unique (uppercase) e.g. "KG"
 * No hardcoded default units — everything comes from this master.
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextUnitId } from "../utils/generateUnitId.js";

const ALLOWED_SORT = ["createdAt", "updatedAt", "unitSymbol", "unitName", "unitCategory", "unitId", "status"];

/* ── Active units (workflow dropdowns: TM / Dispatch / Gate / Accounts) ── */
export const getActiveUnits = asyncHandler(async (req, res) => {
  const units = await prisma.unit.findMany({
    where: { status: "ACTIVE", isDeleted: false },
    select: { id: true, unitId: true, unitSymbol: true, unitName: true, unitCategory: true },
    orderBy: { unitSymbol: "asc" },
  });
  return ApiResponse.success(res, 200, "Units fetched successfully.", units);
});

/* ── Create ───────────────────────────────── */
export const createUnit = asyncHandler(async (req, res) => {
  const { unitSymbol, unitName, unitCategory, description, status } = req.body;
  const code = unitSymbol.trim().toUpperCase();
  const name = unitName.trim();

  const [byCode, byName] = await Promise.all([
    prisma.unit.findUnique({ where: { unitSymbol: code }, select: { id: true } }),
    prisma.unit.findUnique({ where: { unitName: name }, select: { id: true } }),
  ]);
  if (byCode) throw new ApiError(409, "Unit symbol already exists.");
  if (byName) throw new ApiError(409, "Unit name already exists.");

  const unit = await prisma.unit.create({
    data: {
      unitId: await nextUnitId(),
      unitSymbol: code,
      unitName: name,
      unitCategory: unitCategory || null,
      description: description || null,
      status: status || "ACTIVE",
    },
  });
  return ApiResponse.success(res, 201, "Unit created successfully.", unit);
});

/* ── Get All ──────────────────────────────── */
export const getAllUnits = asyncHandler(async (req, res) => {
  const { search, status, includeDeleted, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};
  if (includeDeleted !== "true") where.isDeleted = false;
  if (status) where.status = status;
  if (search) {
    const term = search.trim();
    where.OR = [
      { unitSymbol: { contains: term, mode: "insensitive" } },
      { unitName: { contains: term, mode: "insensitive" } },
      { unitId: { contains: term, mode: "insensitive" } },
      { unitCategory: { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, units] = await Promise.all([
    prisma.unit.count({ where }),
    prisma.unit.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Units fetched successfully.", units, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID ────────────────────────────── */
export const getUnitById = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || u.isDeleted) throw new ApiError(404, "Unit not found.");
  return ApiResponse.success(res, 200, "Unit fetched successfully.", u);
});

/* ── Update ───────────────────────────────── */
export const updateUnit = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.unit.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Unit not found.");

  const { unitSymbol, unitName, unitCategory, description } = req.body;
  const data = {};

  if (unitSymbol !== undefined) {
    const code = unitSymbol.trim().toUpperCase();
    const c = await prisma.unit.findUnique({ where: { unitSymbol: code } });
    if (c && c.id !== id) throw new ApiError(409, "Unit symbol already in use.");
    data.unitSymbol = code;
  }
  if (unitName !== undefined) {
    const name = unitName.trim();
    const c = await prisma.unit.findUnique({ where: { unitName: name } });
    if (c && c.id !== id) throw new ApiError(409, "Unit name already in use.");
    data.unitName = name;
  }
  if (unitCategory !== undefined) data.unitCategory = unitCategory || null;
  if (description !== undefined) data.description = description || null;

  const updated = await prisma.unit.update({ where: { id }, data });
  return ApiResponse.success(res, 200, "Unit updated successfully.", updated);
});

/* ── Status ───────────────────────────────── */
export const updateUnitStatus = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || u.isDeleted) throw new ApiError(404, "Unit not found.");
  const updated = await prisma.unit.update({
    where: { id: req.params.id },
    data: { status: req.body.status },
  });
  return ApiResponse.success(res, 200, "Unit status updated.", updated);
});

/* ── Soft / Restore / Hard Delete ────────── */
export const softDeleteUnit = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || u.isDeleted) throw new ApiError(404, "Unit not found.");
  await prisma.unit.update({
    where: { id: req.params.id },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  return ApiResponse.success(res, 200, "Unit deleted (soft).", null);
});

export const restoreUnit = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u || !u.isDeleted) throw new ApiError(404, "Deleted unit not found.");
  const updated = await prisma.unit.update({
    where: { id: req.params.id },
    data: { isDeleted: false, deletedAt: null },
  });
  return ApiResponse.success(res, 200, "Unit restored.", updated);
});

export const permanentDeleteUnit = asyncHandler(async (req, res) => {
  const u = await prisma.unit.findUnique({ where: { id: req.params.id } });
  if (!u) throw new ApiError(404, "Unit not found.");
  await prisma.unit.delete({ where: { id: req.params.id } });
  return ApiResponse.success(res, 200, "Unit permanently deleted.", null);
});
