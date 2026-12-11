/**
 * Department Controller — Stored Procedure based.
 */

import { randomUUID } from "crypto";
import prisma from "../config/db.js";
import { callProc, callFunc } from "../utils/db.proc.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextDepartmentId } from "../utils/generateDepartmentId.js";

/* ── Create ───────────────────────────────── */
export const createDepartment = asyncHandler(async (req, res) => {
  const { departmentName, departmentCode, status } = req.body;

  const name = departmentName.trim();
  const code = departmentCode.trim().toUpperCase();

  const [byName, byCode] = await Promise.all([
    prisma.department.findUnique({ where: { departmentName: name }, select: { id: true } }),
    prisma.department.findUnique({ where: { departmentCode: code }, select: { id: true } }),
  ]);
  if (byName) throw new ApiError(409, "Department name already exists.");
  if (byCode) throw new ApiError(409, "Department code already exists.");

  const id           = randomUUID();
  const departmentId = await nextDepartmentId();

  // ── SP: INSERT
  await callProc("sp_department_insert", [id, departmentId, name, code, status || "ACTIVE"]);

  const rows = await callFunc("fn_department_get_all", [null, null, true]);
  const row  = rows.find(r => r.id === id);
  return ApiResponse.success(res, 201, "Department created successfully.", row);
});

/* ── Get All ──────────────────────────────── */
export const getAllDepartments = asyncHandler(async (req, res) => {
  const { search, status, includeDeleted, startDate, endDate, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { page, limit, skip, isPagination } = parsePagination(req.query);

  // ── SF: SELECT ALL
  let rows = await callFunc("fn_department_get_all", [status || null, search || null, includeDeleted === "true"]);

  if (startDate) rows = rows.filter(r => new Date(r.createdAt) >= new Date(startDate));
  if (endDate)   rows = rows.filter(r => new Date(r.createdAt) <= new Date(endDate));

  rows.sort((a, b) => sortOrder === "asc"
    ? String(a[sortBy] ?? "").localeCompare(String(b[sortBy] ?? ""))
    : String(b[sortBy] ?? "").localeCompare(String(a[sortBy] ?? ""))
  );

  const total = rows.length;
  const data  = isPagination ? rows.slice(skip, skip + limit) : rows;

  return ApiResponse.success(res, 200, "Departments fetched successfully.", data, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / DepartmentId ─────────────── */
export const getDepartmentById = asyncHandler(async (req, res) => {
  const rows = await callFunc("fn_department_get_all", [null, null, true]);
  const dept = rows.find(r => r.id === req.params.id && !r.isDeleted);
  if (!dept) throw new ApiError(404, "Department not found.");
  return ApiResponse.success(res, 200, "Department fetched successfully.", dept);
});

export const getDepartmentByDepartmentId = asyncHandler(async (req, res) => {
  const rows = await callFunc("fn_department_get_all", [null, null, false]);
  const dept = rows.find(r => r.departmentId === req.params.departmentId);
  if (!dept) throw new ApiError(404, "Department not found.");
  return ApiResponse.success(res, 200, "Department fetched successfully.", dept);
});

/* ── Update ───────────────────────────────── */
export const updateDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { departmentName, departmentCode } = req.body;

  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Department not found.");

  if (departmentName) {
    const c = await prisma.department.findUnique({ where: { departmentName: departmentName.trim() } });
    if (c && c.id !== id) throw new ApiError(409, "Department name already in use.");
  }
  if (departmentCode) {
    const c = await prisma.department.findUnique({ where: { departmentCode: departmentCode.trim().toUpperCase() } });
    if (c && c.id !== id) throw new ApiError(409, "Department code already in use.");
  }

  // ── SP: UPDATE
  await callProc("sp_department_update", [
    id,
    departmentName?.trim() || null,
    departmentCode?.trim().toUpperCase() || null,
  ]);

  const rows = await callFunc("fn_department_get_all", [null, null, true]);
  const updated = rows.find(r => r.id === id);
  return ApiResponse.success(res, 200, "Department updated successfully.", updated);
});

/* ── Update Status ────────────────────────── */
export const updateDepartmentStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Department not found.");

  // ── SP: UPDATE STATUS
  await callProc("sp_department_update_status", [id, status]);

  const rows = await callFunc("fn_department_get_all", [null, null, true]);
  const updated = rows.find(r => r.id === id);
  return ApiResponse.success(res, 200, "Department status updated successfully.", updated);
});

/* ── Soft Delete / Restore / Hard Delete ──── */
export const softDeleteDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Department not found.");

  await callProc("sp_department_soft_delete", [id]);
  return ApiResponse.success(res, 200, "Department deleted (soft).", null);
});

export const restoreDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted department not found.");

  await callProc("sp_department_restore", [id]);
  const rows = await callFunc("fn_department_get_all", [null, null, true]);
  const restored = rows.find(r => r.id === id);
  return ApiResponse.success(res, 200, "Department restored successfully.", restored);
});

export const permanentDeleteDepartment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Department not found.");

  await callProc("sp_department_hard_delete", [id]);
  return ApiResponse.success(res, 200, "Department permanently deleted.", null);
});
