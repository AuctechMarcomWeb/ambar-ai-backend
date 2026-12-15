/**
 * Location Controller
 * All logic lives here: create, get, update, status, soft/permanent delete.
 *
 * locationId auto-generate: "L001", "L002"...
 * Every location belongs to a Company (companyId UUID required).
 */

import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextLocationId } from "../utils/generateLocationId.js";

// Sirf ye fields par sorting allowed
const ALLOWED_SORT = ["createdAt", "updatedAt", "locationName", "locationId", "locationCode", "locationType", "city", "status"];

// Include basic company info in the response
const COMPANY_INCLUDE = {
  company: {
    select: { id: true, companyId: true, companyName: true, companyCode: true },
  },
};

/* ────────────────────────────────────────────────
 * Helpers
 * ──────────────────────────────────────────────── */

async function findCompanyOr404(companyId) {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company || company.isDeleted) throw new ApiError(404, "Company not found.");
  return company;
}

/* ────────────────────────────────────────────────
 * 1. Create
 * ──────────────────────────────────────────────── */

export const createLocation = asyncHandler(async (req, res) => {
  const { locationName, locationCode, companyId, locationType, city, status } = req.body;

  await findCompanyOr404(companyId);

  const name = locationName.trim();
  const code = locationCode.trim().toUpperCase();

  // Duplicate name / code check
  const [byName, byCode] = await Promise.all([
    prisma.location.findUnique({ where: { locationName: name }, select: { id: true } }),
    prisma.location.findUnique({ where: { locationCode: code }, select: { id: true } }),
  ]);
  if (byName) throw new ApiError(409, "Location name already exists.");
  if (byCode) throw new ApiError(409, "Location code already exists.");

  const location = await prisma.location.create({
    data: {
      locationId: await nextLocationId(),
      locationName: name,
      locationCode: code,
      companyId,
      locationType: locationType.trim(),
      city: city.trim(),
      status: status || "ACTIVE",
    },
    include: COMPANY_INCLUDE,
  });

  return ApiResponse.success(res, 201, "Location created successfully.", location);
});

/* ────────────────────────────────────────────────
 * 2. Get All (pagination + search + filters)
 * ──────────────────────────────────────────────── */

export const getAllLocations = asyncHandler(async (req, res) => {
  const {
    search, companyId, locationType, city, status,
    includeDeleted, startDate, endDate,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;

  // Search: name, code, ID, type, city, company name
  if (search) {
    const term = search.trim();
    where.OR = [
      { locationName: { contains: term, mode: "insensitive" } },
      { locationCode: { contains: term, mode: "insensitive" } },
      { locationId: { contains: term } },
      { locationType: { contains: term, mode: "insensitive" } },
      { city: { contains: term, mode: "insensitive" } },
      { company: { companyName: { contains: term, mode: "insensitive" } } },
    ];
  }

  if (companyId) where.companyId = companyId;
  if (locationType) where.locationType = { equals: locationType.trim(), mode: "insensitive" };
  if (city) where.city = { equals: city.trim(), mode: "insensitive" };
  if (status) where.status = status;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(endDate) }),
    };
  }

  const [total, locations] = await Promise.all([
    prisma.location.count({ where }),
    prisma.location.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      include: COMPANY_INCLUDE,
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Locations fetched successfully.", locations, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ────────────────────────────────────────────────
 * 3. Get By ID / By LocationId
 * ──────────────────────────────────────────────── */

export const getLocationById = asyncHandler(async (req, res) => {
  const location = await prisma.location.findUnique({
    where: { id: req.params.id },
    include: COMPANY_INCLUDE,
  });
  if (!location || location.isDeleted) throw new ApiError(404, "Location not found.");
  return ApiResponse.success(res, 200, "Location fetched successfully.", location);
});

export const getLocationByLocationId = asyncHandler(async (req, res) => {
  const location = await prisma.location.findUnique({
    where: { locationId: req.params.locationId },
    include: COMPANY_INCLUDE,
  });
  if (!location || location.isDeleted) throw new ApiError(404, "Location not found.");
  return ApiResponse.success(res, 200, "Location fetched successfully.", location);
});

/* ────────────────────────────────────────────────
 * 4. Update
 * ──────────────────────────────────────────────── */

export const updateLocation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { locationName, locationCode, companyId, locationType, city } = req.body;

  const existing = await prisma.location.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Location not found.");

  if (companyId !== undefined) await findCompanyOr404(companyId);

  const data = {};
  if (locationName !== undefined) {
    const name = locationName.trim();
    const conflict = await prisma.location.findUnique({ where: { locationName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Location name already in use.");
    data.locationName = name;
  }
  if (locationCode !== undefined) {
    const code = locationCode.trim().toUpperCase();
    const conflict = await prisma.location.findUnique({ where: { locationCode: code } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Location code already in use.");
    data.locationCode = code;
  }
  if (companyId !== undefined) data.companyId = companyId;
  if (locationType !== undefined) data.locationType = locationType.trim();
  if (city !== undefined) data.city = city.trim();

  const updated = await prisma.location.update({ where: { id }, data, include: COMPANY_INCLUDE });
  return ApiResponse.success(res, 200, "Location updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 5. Status
 * ──────────────────────────────────────────────── */

export const updateLocationStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.location.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Location not found.");

  const updated = await prisma.location.update({
    where: { id },
    data: { status },
    include: COMPANY_INCLUDE,
  });
  return ApiResponse.success(res, 200, "Location status updated successfully.", updated);
});

/* ────────────────────────────────────────────────
 * 6. Soft Delete / Restore / Permanent Delete
 * ──────────────────────────────────────────────── */

export const softDeleteLocation = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.location.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Location not found.");

  const updated = await prisma.location.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });

  return ApiResponse.success(res, 200, "Location deleted (soft).", updated);
});

export const restoreLocation = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.location.findUnique({ where: { id } });
  if (!existing || !existing.isDeleted) throw new ApiError(404, "Deleted location not found.");

  const updated = await prisma.location.update({
    where: { id },
    data: { isDeleted: false, deletedAt: null },
  });

  return ApiResponse.success(res, 200, "Location restored successfully.", updated);
});

export const permanentDeleteLocation = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.location.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Location not found.");

  await prisma.location.delete({ where: { id } });

  return ApiResponse.success(res, 200, "Location permanently deleted.", null);
});
