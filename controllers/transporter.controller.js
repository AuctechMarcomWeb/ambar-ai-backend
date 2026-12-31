/**
 * Transporter Controller
 * transporterCode auto: "TRP-0001", "TRP-0002"...
 */
import prisma from "../config/db.js";
import { withAuthors, withAuthor } from "../utils/authors.js";
import { Prisma } from "../generated/prisma/index.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextTransporterCode } from "../utils/generateTransporterCode.js";

// transporterType column exists only after its migration + prisma generate;
// until then the field is ignored so the running backend never breaks.
const HAS_TYPE = Boolean(Prisma.TransporterScalarFieldEnum?.transporterType);
const typeData = (v) => (HAS_TYPE && v !== undefined ? { transporterType: v || null } : {});

const ALLOWED_SORT = ["createdAt", "updatedAt", "transporterName", "transporterCode", "serviceArea", "status",
  ...(HAS_TYPE ? ["transporterType"] : [])];

/* ── Create ───────────────────────────────── */
export const createTransporter = asyncHandler(async (req, res) => {
  const { transporterName, contactPerson, mobileNumber, email, gstNumber, panNumber,
    address, serviceArea, transporterType, bankName, accountNumber, ifscCode, branchName, status } = req.body;

  const conflict = await prisma.transporter.findUnique({ where: { transporterName: transporterName.trim() }, select: { id: true } });
  if (conflict) throw new ApiError(409, "Transporter name already exists.");

  const transporter = await prisma.transporter.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      transporterCode:  await nextTransporterCode(),
      transporterName:  transporterName.trim(),
      contactPerson:    contactPerson || null,
      mobileNumber:     mobileNumber.trim(),
      email:            email?.toLowerCase().trim() || null,
      gstNumber:        gstNumber || null,
      panNumber:        panNumber?.toUpperCase().trim() || null,
      address:          address || null,
      serviceArea:      serviceArea || null,
      ...typeData(transporterType),
      bankName:         bankName || null,
      accountNumber:    accountNumber || null,
      ifscCode:         ifscCode?.toUpperCase().trim() || null,
      branchName:       branchName || null,
      status:           status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Transporter created successfully.", transporter);
});

/* ── Get All ──────────────────────────────── */
export const getAllTransporters = asyncHandler(async (req, res) => {
  const { search, serviceArea, transporterType, status, includeDeleted, startDate, endDate, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";
  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;
  if (search) {
    const term = search.trim();
    where.OR = [
      { transporterName: { contains: term, mode: "insensitive" } },
      { transporterCode: { contains: term } },
      { contactPerson:   { contains: term, mode: "insensitive" } },
      { mobileNumber:    { contains: term } },
      { serviceArea:     { contains: term, mode: "insensitive" } },
      { gstNumber:       { contains: term, mode: "insensitive" } },
    ];
  }
  if (serviceArea) where.serviceArea = { contains: serviceArea.trim(), mode: "insensitive" };
  if (status)      where.status      = status;
  if (HAS_TYPE && transporterType) where.transporterType = { equals: transporterType.trim(), mode: "insensitive" };
  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate   && { lte: new Date(endDate) }),
    };
  }

  const [total, transporters] = await Promise.all([
    prisma.transporter.count({ where }),
    prisma.transporter.findMany({ where, orderBy: { [safeSortBy]: sortOrder }, ...(isPagination ? { skip, take: limit } : {}) }),
  ]);

  return ApiResponse.success(res, 200, "Transporters fetched successfully.", await withAuthors(transporters), {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / Code ─────────────────────── */
export const getTransporterById = asyncHandler(async (req, res) => {
  const t = await prisma.transporter.findUnique({ where: { id: req.params.id } });
  if (!t || t.isDeleted) throw new ApiError(404, "Transporter not found.");
  return ApiResponse.success(res, 200, "Transporter fetched successfully.", await withAuthor(t));
});

export const getTransporterByCode = asyncHandler(async (req, res) => {
  const t = await prisma.transporter.findUnique({ where: { transporterCode: req.params.transporterCode.toUpperCase() } });
  if (!t || t.isDeleted) throw new ApiError(404, "Transporter not found.");
  return ApiResponse.success(res, 200, "Transporter fetched successfully.", await withAuthor(t));
});

/* ── Update ───────────────────────────────── */
export const updateTransporter = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.transporter.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Transporter not found.");

  const { transporterName, contactPerson, mobileNumber, email, gstNumber, panNumber,
    address, serviceArea, transporterType, bankName, accountNumber, ifscCode, branchName } = req.body;

  const data = { ...typeData(transporterType) };
  if (transporterName !== undefined) {
    const name = transporterName.trim();
    const conflict = await prisma.transporter.findUnique({ where: { transporterName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Transporter name already in use.");
    data.transporterName = name;
  }
  const s = (v) => v || null;
  if (contactPerson    !== undefined) data.contactPerson    = s(contactPerson);
  if (mobileNumber     !== undefined) data.mobileNumber     = mobileNumber.trim();
  if (email            !== undefined) data.email            = email?.toLowerCase().trim() || null;
  if (gstNumber        !== undefined) data.gstNumber        = s(gstNumber);
  if (panNumber        !== undefined) data.panNumber        = panNumber?.toUpperCase().trim() || null;
  if (address          !== undefined) data.address          = s(address);
  if (serviceArea      !== undefined) data.serviceArea      = s(serviceArea);
  if (bankName         !== undefined) data.bankName         = s(bankName);
  if (accountNumber    !== undefined) data.accountNumber    = s(accountNumber);
  if (ifscCode         !== undefined) data.ifscCode         = ifscCode?.toUpperCase().trim() || null;
  if (branchName       !== undefined) data.branchName       = s(branchName);

  const updated = await prisma.transporter.update({ where: { id }, data: { ...data, updatedBy: req.user.id } });
  return ApiResponse.success(res, 200, "Transporter updated successfully.", updated);
});

/* ── Status ───────────────────────────────── */
export const updateTransporterStatus = asyncHandler(async (req, res) => {
  const t = await prisma.transporter.findUnique({ where: { id: req.params.id } });
  if (!t || t.isDeleted) throw new ApiError(404, "Transporter not found.");
  const updated = await prisma.transporter.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, status: req.body.status } });
  return ApiResponse.success(res, 200, "Transporter status updated successfully.", updated);
});

/* ── Soft / Restore / Permanent ──────────── */
export const softDeleteTransporter = asyncHandler(async (req, res) => {
  const t = await prisma.transporter.findUnique({ where: { id: req.params.id } });
  if (!t || t.isDeleted) throw new ApiError(404, "Transporter not found.");
  const updated = await prisma.transporter.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: true, deletedAt: new Date() } });
  return ApiResponse.success(res, 200, "Transporter deleted (soft).", updated);
});

export const restoreTransporter = asyncHandler(async (req, res) => {
  const t = await prisma.transporter.findUnique({ where: { id: req.params.id } });
  if (!t || !t.isDeleted) throw new ApiError(404, "Deleted transporter not found.");
  const updated = await prisma.transporter.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: false, deletedAt: null } });
  return ApiResponse.success(res, 200, "Transporter restored successfully.", updated);
});

export const permanentDeleteTransporter = asyncHandler(async (req, res) => {
  const t = await prisma.transporter.findUnique({ where: { id: req.params.id } });
  if (!t) throw new ApiError(404, "Transporter not found.");
  await prisma.transporter.delete({ where: { id: req.params.id } });
  return ApiResponse.success(res, 200, "Transporter permanently deleted.", null);
});
