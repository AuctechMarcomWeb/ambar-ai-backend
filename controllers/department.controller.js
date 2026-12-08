/**
 * Department Controller
 * Saara logic yahin: create, get, update, status, soft/permanent delete.
 *
 * departmentId auto-generate: "D001", "D002"...
 */

import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextDepartmentId } from "../utils/generateDepartmentId.js";

// Sirf ye fields par sorting allowed
const ALLOWED_SORT = ["createdAt", "updatedAt", "departmentName", "departmentId", "departmentCode", "status"];

/* ────────────────────────────────────────────────
 * 1. Create
 * ──────────────────────────────────────────────── */

export const createDepartment = asyncHandler(async (req, res) => {
  const { departmentName, departmentCode, status } = req.body;

  const name = departmentName.trim();
  const code = departmentCode.trim().toUpperCase();

  // Duplicate name / code check
  const [byName, byCode] = await Promise.all([
    prisma.department.findUnique({ where: { departmentName: name }, select: { id: true } }),
    prisma.department.findUnique({ where: { departmentCode: code }, select: { id: true } }),
  ]);
  if (byName) throw new ApiError(409, "Department name already exists.");
  if (byCode) throw new ApiError(409, "Department code already exists.");

  const department = await prisma.department.create({
    data: {
      departmentId: await nextDepartmentId(),
      departmentName: name,
      departmentCode: code,
      status: status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Department created successfully.", department);
});

/* ────────────────────────────────────────────────
 * 2. Get All (pagination + search + filters)
 * ──────────────────────────────────────────────── */

export const getAllDepartments = asyncHandler(async (req, res) => {
  const { search, status, includeDeleted, startDate, endDate, sortBy = "createdAt", sortOrder = "desc" } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;

  // Search: name, code, ID
  if (search) {
    const term = search.trim();
    where.OR = [
      { departmentName: { contains: term, mode: "insensitive" } },
      { departmentCode: { contains: term, mode: "insensitive" } },
      { departmentId: { contains: term } },
    ];
  }

  if (status) where.status = status;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(endDate) }),
    };
  }

  const [total, departments] = await Promise.all([
    prisma.department.count({ where }),
    prisma.department.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Departments fetched successfully.", departments, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ────────────────────────────────────────────────
 * 3. Get By ID / By DepartmentId
 * ──────────────────────────────────────────────── */

export const getDepartmentById = asyncHandler(async (req, res) => {
  const department = await prisma.department.findUnique({ where: { id: req.params.id } });
  if (!department || department.isDeleted) throw new ApiError(404, "Department not found.");
  return ApiResponse.success(res, 200, "Department fetched successfully.", department);
});

export const getDepartmentByDepartmentId = asyncHandler(async (req, res) => {
  const department = await prisma.department.findUnique({
    where: { departmentId: req.params.departmentId },
  });
  if (!department || department.isDeleted) throw new ApiError(404, "Department not found.");
  return ApiResponse.success(res, 200, "Department fetched successfully.", department);
});

/* ────────────────────────────────────────────────
 * 4. Update
 * ──────────────────────────────────────────────── */

export const updateDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { departmentName, departmentCode } = req.body;

  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Department not found.");

  const data = {};
  if (departmentName !== undefined) {
    const name = departmentName.trim();
    const conflict = await prisma.department.findUnique({ where: { departmentName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Department name already in use.");
    data.departmentName = name;
  }
  if (departmentCode !== undefined) {
    const code = departmentCode.trim().toUpperCase();
    const conflict = await prisma.department.findUnique({ where: { departmentCode: code } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Department code already in use.");
    data.departmentCode = code;
  }

  const updated = await prisma.department.update({ where: { id }, data });
  return ApiResponse.success(res, 200, "Department updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 5. Status
 * ──────────────────────────────────────────────── */

export const updateDepartmentStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Department not found.");

  const updated = await prisma.department.update({ where: { id }, data: { status } });
  return ApiResponse.success(res, 200, "Department status updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 6. Soft Delete / Restore / Permanent Delete
 * ──────────────────────────────────────────────── */

export const softDeleteDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Department not found.");

  const updated = await prisma.department.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });

  return ApiResponse.success(res, 200, "Department deleted (soft).", updated);
});

export const restoreDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted department not found.");

  const updated = await prisma.department.update({
    where: { id },
    data: { isDeleted: false, deletedAt: null },
  });

  return ApiResponse.success(res, 200, "Department restored successfully.", updated);
});

export const permanentDeleteDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Department not found.");

  await prisma.department.delete({ where: { id } });

  return ApiResponse.success(res, 200, "Department permanently deleted.", null);
});
