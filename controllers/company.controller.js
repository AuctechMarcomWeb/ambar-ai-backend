/**
 * Company Controller — Stored Procedure based.
 * Saari DB operations stored procedures se hoti hain.
 *
 * Procedures used:
 *   sp_company_insert, sp_company_update, sp_company_update_status
 *   sp_company_soft_delete, sp_company_restore, sp_company_hard_delete
 *   fn_company_get_all, fn_company_get_by_id
 */

import { randomUUID } from "crypto";
import prisma from "../config/db.js";
import { callProc, callFunc } from "../utils/db.proc.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextCompanyId } from "../utils/generateCompanyId.js";

/* ── Create ───────────────────────────────── */
export const createCompany = asyncHandler(async (req, res) => {
  const { companyName, companyCode, contactNumber, state, city, status } = req.body;

  const name = companyName.trim();
  const code = companyCode.trim().toUpperCase();

  // Duplicate check (Prisma findUnique — lightweight)
  const [byName, byCode] = await Promise.all([
    prisma.company.findUnique({ where: { companyName: name }, select: { id: true } }),
    prisma.company.findUnique({ where: { companyCode: code }, select: { id: true } }),
  ]);
  if (byName) throw new ApiError(409, "Company name already exists.");
  if (byCode) throw new ApiError(409, "Company code already exists.");

  const id         = randomUUID();
  const companyId  = await nextCompanyId();

  // ── STORED PROCEDURE: INSERT
  await callProc("sp_company_insert", [
    id, companyId, name, code,
    contactNumber.trim(), state.trim(), city.trim(),
    status || "ACTIVE",
  ]);

  // Fetch inserted row
  const [company] = await callFunc("fn_company_get_by_id", [id]);
  return ApiResponse.success(res, 201, "Company created successfully.", company);
});

/* ── Get All ──────────────────────────────── */
export const getAllCompanies = asyncHandler(async (req, res) => {
  const {
    search, state, city, status,
    includeDeleted, startDate, endDate,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);

  // ── STORED FUNCTION: SELECT ALL
  let rows = await callFunc("fn_company_get_all", [
    status || null,
    search || null,
    includeDeleted === "true",
  ]);

  // State/city filter (procedure me nahi tha — application layer)
  if (state) rows = rows.filter(r => r.state?.toLowerCase().includes(state.toLowerCase()));
  if (city)  rows = rows.filter(r => r.city?.toLowerCase().includes(city.toLowerCase()));

  // Date range filter
  if (startDate) rows = rows.filter(r => new Date(r.createdAt) >= new Date(startDate));
  if (endDate)   rows = rows.filter(r => new Date(r.createdAt) <= new Date(endDate));

  // Sorting
  rows.sort((a, b) => {
    const aVal = a[sortBy] ?? "";
    const bVal = b[sortBy] ?? "";
    return sortOrder === "asc"
      ? String(aVal).localeCompare(String(bVal))
      : String(bVal).localeCompare(String(aVal));
  });

  const total = rows.length;

  // Pagination
  const paginatedRows = isPagination ? rows.slice(skip, skip + limit) : rows;

  return ApiResponse.success(res, 200, "Companies fetched successfully.", paginatedRows, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / CompanyId ────────────────── */
export const getCompanyById = asyncHandler(async (req, res) => {
  // ── STORED FUNCTION: SELECT BY ID
  const rows = await callFunc("fn_company_get_by_id", [req.params.id]);
  if (!rows.length) throw new ApiError(404, "Company not found.");
  return ApiResponse.success(res, 200, "Company fetched successfully.", rows[0]);
});

export const getCompanyByCompanyId = asyncHandler(async (req, res) => {
  const rows = await callFunc("fn_company_get_all", [null, null, false]);
  const company = rows.find(r => r.companyId === req.params.companyId.toUpperCase());
  if (!company) throw new ApiError(404, "Company not found.");
  return ApiResponse.success(res, 200, "Company fetched successfully.", company);
});

/* ── Update ───────────────────────────────── */
export const updateCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { companyName, companyCode, contactNumber, state, city } = req.body;

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Company not found.");

  if (companyName) {
    const conflict = await prisma.company.findUnique({ where: { companyName: companyName.trim() } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Company name already in use.");
  }
  if (companyCode) {
    const code = companyCode.trim().toUpperCase();
    const conflict = await prisma.company.findUnique({ where: { companyCode: code } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Company code already in use.");
  }

  // ── STORED PROCEDURE: UPDATE
  await callProc("sp_company_update", [
    id,
    companyName?.trim() || null,
    companyCode?.trim().toUpperCase() || null,
    contactNumber?.trim() || null,
    state?.trim() || null,
    city?.trim() || null,
  ]);

  const [updated] = await callFunc("fn_company_get_by_id", [id]);
  return ApiResponse.success(res, 200, "Company updated successfully.", updated);
});

/* ── Update Status ────────────────────────── */
export const updateCompanyStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Company not found.");

  if (status === "INACTIVE" && existing.roles?.includes("SUPERADMIN")) {
    throw new ApiError(409, "Cannot deactivate last Super Admin.");
  }

  // ── STORED PROCEDURE: UPDATE STATUS
  await callProc("sp_company_update_status", [id, status]);

  const [updated] = await callFunc("fn_company_get_by_id", [id]);
  return ApiResponse.success(res, 200, "Company status updated successfully.", updated);
});

/* ── Soft Delete ──────────────────────────── */
export const softDeleteCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Company not found.");

  // ── STORED PROCEDURE: SOFT DELETE
  await callProc("sp_company_soft_delete", [id]);
  return ApiResponse.success(res, 200, "Company deleted (soft).", null);
});

/* ── Restore ──────────────────────────────── */
export const restoreCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted company not found.");

  // ── STORED PROCEDURE: RESTORE
  await callProc("sp_company_restore", [id]);

  const [restored] = await callFunc("fn_company_get_by_id", [id]);
  return ApiResponse.success(res, 200, "Company restored successfully.", restored);
});

/* ── Permanent Delete ─────────────────────── */
export const permanentDeleteCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Company not found.");

  // ── STORED PROCEDURE: HARD DELETE
  await callProc("sp_company_hard_delete", [id]);
  return ApiResponse.success(res, 200, "Company permanently deleted.", null);
});
