

import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextCompanyId } from "../utils/generateCompanyId.js";

// Sirf ye fields par sorting allowed
const ALLOWED_SORT = ["createdAt", "updatedAt", "companyName", "companyId", "companyCode", "state", "city", "status"];


export const createCompany = asyncHandler(async (req, res) => {
  const { companyName, companyCode, contactNumber, state, city, status } = req.body;

  const name = companyName.trim();
  const code = companyCode.trim().toUpperCase();

  // Duplicate name / code check
  const [byName, byCode] = await Promise.all([
    prisma.company.findUnique({ where: { companyName: name }, select: { id: true } }),
    prisma.company.findUnique({ where: { companyCode: code }, select: { id: true } }),
  ]);
  if (byName) throw new ApiError(409, "Company name already exists.");
  if (byCode) throw new ApiError(409, "Company code already exists.");

  const company = await prisma.company.create({
    data: {
      companyId: await nextCompanyId(),
      companyName: name,
      companyCode: code,
      contactNumber: contactNumber.trim(),
      state: state.trim(),
      city: city.trim(),
      status: status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Company created successfully.", company);
});


export const getAllCompanies = asyncHandler(async (req, res) => {
  const {
    search, state, city, status,
    includeDeleted, startDate, endDate,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};

  // Default: soft-deleted hide
  if (includeDeleted !== "true") where.isDeleted = false;

  // Search: name, code, contact, state, city
  if (search) {
    const term = search.trim();
    where.OR = [
      { companyName: { contains: term, mode: "insensitive" } },
      { companyCode: { contains: term, mode: "insensitive" } },
      { companyId: { contains: term } },
      { contactNumber: { contains: term } },
      { state: { contains: term, mode: "insensitive" } },
      { city: { contains: term, mode: "insensitive" } },
    ];
  }

  if (state) where.state = { equals: state.trim(), mode: "insensitive" };
  if (city) where.city = { equals: city.trim(), mode: "insensitive" };
  if (status) where.status = status;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(endDate) }),
    };
  }

  const [total, companies] = await Promise.all([
    prisma.company.count({ where }),
    prisma.company.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Companies fetched successfully.", companies, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});


export const getCompanyById = asyncHandler(async (req, res) => {
  const company = await prisma.company.findUnique({ where: { id: req.params.id } });
  if (!company || company.isDeleted) throw new ApiError(404, "Company not found.");
  return ApiResponse.success(res, 200, "Company fetched successfully.", company);
});

export const getCompanyByCompanyId = asyncHandler(async (req, res) => {
  const company = await prisma.company.findUnique({
    where: { companyId: req.params.companyId },
  });
  if (!company || company.isDeleted) throw new ApiError(404, "Company not found.");
  return ApiResponse.success(res, 200, "Company fetched successfully.", company);
});


export const updateCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { companyName, companyCode, contactNumber, state, city } = req.body;

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Company not found.");

  const data = {};
  if (companyName !== undefined) {
    const name = companyName.trim();
    const conflict = await prisma.company.findUnique({ where: { companyName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Company name already in use.");
    data.companyName = name;
  }
  if (companyCode !== undefined) {
    const code = companyCode.trim().toUpperCase();
    const conflict = await prisma.company.findUnique({ where: { companyCode: code } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Company code already in use.");
    data.companyCode = code;
  }
  if (contactNumber !== undefined) data.contactNumber = contactNumber.trim();
  if (state !== undefined) data.state = state.trim();
  if (city !== undefined) data.city = city.trim();

  const updated = await prisma.company.update({ where: { id }, data });
  return ApiResponse.success(res, 200, "Company updated successfully.", updated);
});


export const updateCompanyStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Company not found.");

  const updated = await prisma.company.update({ where: { id }, data: { status } });
  return ApiResponse.success(res, 200, "Company status updated successfully.", updated);
});


export const softDeleteCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Company not found.");

  const updated = await prisma.company.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });

  return ApiResponse.success(res, 200, "Company deleted (soft).", updated);
});

export const restoreCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted company not found.");

  const updated = await prisma.company.update({
    where: { id },
    data: { isDeleted: false, deletedAt: null },
  });

  return ApiResponse.success(res, 200, "Company restored successfully.", updated);
});

export const permanentDeleteCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Company not found.");

  await prisma.company.delete({ where: { id } });

  return ApiResponse.success(res, 200, "Company permanently deleted.", null);
});
