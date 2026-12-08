/**
 * Designation Controller
 * Saara logic yahin: create, get, update, status, soft/permanent delete.
 *
 * designationId auto-generate: "DG001", "DG002"...
 * Har designation ek Department se judi hoti hai.
 * Response me department ka naam + code bhi populate hota hai.
 */

import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextDesignationId } from "../utils/generateDesignationId.js";

const ALLOWED_SORT = [
  "createdAt", "updatedAt", "designationName",
  "designationId", "designationCode", "status",
];

// Response me department populate karo
const DEPARTMENT_INCLUDE = {
  department: {
    select: {
      id: true,
      departmentId: true,
      departmentName: true,
      departmentCode: true,
    },
  },
};

/* ────────────────────────────────────────────────
 * Helper — Department exist + active check
 * ──────────────────────────────────────────────── */

async function findDepartmentOr404(departmentId) {
  const dept = await prisma.department.findUnique({ where: { id: departmentId } });
  if (!dept || dept.isDeleted) throw new ApiError(404, "Department not found.");
  return dept;
}

/* ────────────────────────────────────────────────
 * 1. Create
 * ──────────────────────────────────────────────── */

export const createDesignation = asyncHandler(async (req, res) => {
  const { designationName, designationCode, departmentId, status } = req.body;

  // Department exist karta hai?
  await findDepartmentOr404(departmentId);

  const name = designationName.trim();
  const code = designationCode.trim().toUpperCase();

  // Duplicate name / code check
  const [byName, byCode] = await Promise.all([
    prisma.designation.findUnique({ where: { designationName: name }, select: { id: true } }),
    prisma.designation.findUnique({ where: { designationCode: code }, select: { id: true } }),
  ]);
  if (byName) throw new ApiError(409, "Designation name already exists.");
  if (byCode) throw new ApiError(409, "Designation code already exists.");

  const designation = await prisma.designation.create({
    data: {
      designationId: await nextDesignationId(),
      designationName: name,
      designationCode: code,
      departmentId,
      status: status || "ACTIVE",
    },
    include: DEPARTMENT_INCLUDE,
  });

  return ApiResponse.success(res, 201, "Designation created successfully.", designation);
});

/* ────────────────────────────────────────────────
 * 2. Get All (pagination + search + filters)
 * ──────────────────────────────────────────────── */

export const getAllDesignations = asyncHandler(async (req, res) => {
  const {
    search, departmentId, status,
    includeDeleted, startDate, endDate,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;

  // Search: name, code, ID, department name/code
  if (search) {
    const term = search.trim();
    where.OR = [
      { designationName: { contains: term, mode: "insensitive" } },
      { designationCode: { contains: term, mode: "insensitive" } },
      { designationId: { contains: term } },
      { department: { departmentName: { contains: term, mode: "insensitive" } } },
      { department: { departmentCode: { contains: term, mode: "insensitive" } } },
    ];
  }

  if (departmentId) where.departmentId = departmentId;
  if (status) where.status = status;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(endDate) }),
    };
  }

  const [total, designations] = await Promise.all([
    prisma.designation.count({ where }),
    prisma.designation.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      include: DEPARTMENT_INCLUDE,
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Designations fetched successfully.", designations, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ────────────────────────────────────────────────
 * 3. Get By ID / By DesignationId
 * ──────────────────────────────────────────────── */

export const getDesignationById = asyncHandler(async (req, res) => {
  const designation = await prisma.designation.findUnique({
    where: { id: req.params.id },
    include: DEPARTMENT_INCLUDE,
  });
  if (!designation || designation.isDeleted) throw new ApiError(404, "Designation not found.");
  return ApiResponse.success(res, 200, "Designation fetched successfully.", designation);
});

export const getDesignationByDesignationId = asyncHandler(async (req, res) => {
  const designation = await prisma.designation.findUnique({
    where: { designationId: req.params.designationId },
    include: DEPARTMENT_INCLUDE,
  });
  if (!designation || designation.isDeleted) throw new ApiError(404, "Designation not found.");
  return ApiResponse.success(res, 200, "Designation fetched successfully.", designation);
});

/* ────────────────────────────────────────────────
 * 4. Update
 * ──────────────────────────────────────────────── */

export const updateDesignation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { designationName, designationCode, departmentId } = req.body;

  const existing = await prisma.designation.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Designation not found.");

  if (departmentId !== undefined) await findDepartmentOr404(departmentId);

  const data = {};
  if (designationName !== undefined) {
    const name = designationName.trim();
    const conflict = await prisma.designation.findUnique({ where: { designationName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Designation name already in use.");
    data.designationName = name;
  }
  if (designationCode !== undefined) {
    const code = designationCode.trim().toUpperCase();
    const conflict = await prisma.designation.findUnique({ where: { designationCode: code } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Designation code already in use.");
    data.designationCode = code;
  }
  if (departmentId !== undefined) data.departmentId = departmentId;

  const updated = await prisma.designation.update({
    where: { id },
    data,
    include: DEPARTMENT_INCLUDE,
  });
  return ApiResponse.success(res, 200, "Designation updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 5. Status
 * ──────────────────────────────────────────────── */

export const updateDesignationStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.designation.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Designation not found.");

  const updated = await prisma.designation.update({
    where: { id },
    data: { status },
    include: DEPARTMENT_INCLUDE,
  });
  return ApiResponse.success(res, 200, "Designation status updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 6. Soft Delete / Restore / Permanent Delete
 * ──────────────────────────────────────────────── */

export const softDeleteDesignation = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.designation.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Designation not found.");

  const updated = await prisma.designation.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  return ApiResponse.success(res, 200, "Designation deleted (soft).", updated);
});

export const restoreDesignation = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.designation.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted designation not found.");

  const updated = await prisma.designation.update({
    where: { id },
    data: { isDeleted: false, deletedAt: null },
    include: DEPARTMENT_INCLUDE,
  });
  return ApiResponse.success(res, 200, "Designation restored successfully.", updated);
});

export const permanentDeleteDesignation = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.designation.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Designation not found.");

  await prisma.designation.delete({ where: { id } });
  return ApiResponse.success(res, 200, "Designation permanently deleted.", null);
});
