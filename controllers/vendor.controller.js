/**
 * Vendor & Service Provider Controller
 * vendorCode auto: "VND-0001", "VND-0002"...
 */
import prisma from "../config/db.js";
import { withAuthors, withAuthor } from "../utils/authors.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextVendorCode } from "../utils/generateVendorCode.js";

const ALLOWED_SORT = ["createdAt", "updatedAt", "vendorName", "vendorCode", "vendorType", "status"];

/* ── Create ───────────────────────────────── */
export const createVendor = asyncHandler(async (req, res) => {
  const { vendorName, vendorType, serviceCategory, contactPerson, mobileNumber, email,
    gstNumber, panNumber, address, bankName, accountNumber, ifscCode, branchName, paymentTerms, status } = req.body;

  const conflict = await prisma.vendor.findUnique({ where: { vendorName: vendorName.trim() }, select: { id: true } });
  if (conflict) throw new ApiError(409, "Vendor name already exists.");

  const vendor = await prisma.vendor.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      vendorCode:      await nextVendorCode(),
      vendorName:      vendorName.trim(),
      vendorType:      vendorType.trim(),
      serviceCategory: serviceCategory || null,
      contactPerson:   contactPerson || null,
      mobileNumber:    mobileNumber.trim(),
      email:           email?.toLowerCase().trim() || null,
      gstNumber:       gstNumber || null,
      panNumber:       panNumber?.toUpperCase().trim() || null,
      address:         address || null,
      bankName:        bankName || null,
      accountNumber:   accountNumber || null,
      ifscCode:        ifscCode?.toUpperCase().trim() || null,
      branchName:      branchName || null,
      paymentTerms:    paymentTerms || null,
      status:          status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Vendor created successfully.", vendor);
});

/* ── Get All ──────────────────────────────── */
export const getAllVendors = asyncHandler(async (req, res) => {
  const { search, vendorType, serviceCategory, status, includeDeleted, startDate, endDate, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";
  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;
  if (search) {
    const term = search.trim();
    where.OR = [
      { vendorName:      { contains: term, mode: "insensitive" } },
      { vendorCode:      { contains: term } },
      { vendorType:      { contains: term, mode: "insensitive" } },
      { serviceCategory: { contains: term, mode: "insensitive" } },
      { mobileNumber:    { contains: term } },
      { contactPerson:   { contains: term, mode: "insensitive" } },
    ];
  }
  if (vendorType)      where.vendorType      = { equals: vendorType.trim(), mode: "insensitive" };
  if (serviceCategory) where.serviceCategory = { equals: serviceCategory.trim(), mode: "insensitive" };
  if (status)          where.status          = status;
  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate   && { lte: new Date(endDate) }),
    };
  }

  const [total, vendors] = await Promise.all([
    prisma.vendor.count({ where }),
    prisma.vendor.findMany({ where, orderBy: { [safeSortBy]: sortOrder }, ...(isPagination ? { skip, take: limit } : {}) }),
  ]);

  return ApiResponse.success(res, 200, "Vendors fetched successfully.", await withAuthors(vendors), {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / VendorCode ───────────────── */
export const getVendorById = asyncHandler(async (req, res) => {
  const v = await prisma.vendor.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vendor not found.");
  return ApiResponse.success(res, 200, "Vendor fetched successfully.", await withAuthor(v));
});

export const getVendorByVendorCode = asyncHandler(async (req, res) => {
  const v = await prisma.vendor.findUnique({ where: { vendorCode: req.params.vendorCode.toUpperCase() } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vendor not found.");
  return ApiResponse.success(res, 200, "Vendor fetched successfully.", await withAuthor(v));
});

/* ── Update ───────────────────────────────── */
export const updateVendor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.vendor.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Vendor not found.");

  const { vendorName, vendorType, serviceCategory, contactPerson, mobileNumber, email,
    gstNumber, panNumber, address, bankName, accountNumber, ifscCode, branchName, paymentTerms } = req.body;

  const data = {};
  if (vendorName !== undefined) {
    const name = vendorName.trim();
    const conflict = await prisma.vendor.findUnique({ where: { vendorName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Vendor name already in use.");
    data.vendorName = name;
  }
  if (vendorType       !== undefined) data.vendorType       = vendorType.trim();
  if (serviceCategory  !== undefined) data.serviceCategory  = serviceCategory || null;
  if (contactPerson    !== undefined) data.contactPerson    = contactPerson || null;
  if (mobileNumber     !== undefined) data.mobileNumber     = mobileNumber.trim();
  if (email            !== undefined) data.email            = email?.toLowerCase().trim() || null;
  if (gstNumber        !== undefined) data.gstNumber        = gstNumber || null;
  if (panNumber        !== undefined) data.panNumber        = panNumber?.toUpperCase().trim() || null;
  if (address          !== undefined) data.address          = address || null;
  if (bankName         !== undefined) data.bankName         = bankName || null;
  if (accountNumber    !== undefined) data.accountNumber    = accountNumber || null;
  if (ifscCode         !== undefined) data.ifscCode         = ifscCode?.toUpperCase().trim() || null;
  if (branchName       !== undefined) data.branchName       = branchName || null;
  if (paymentTerms     !== undefined) data.paymentTerms     = paymentTerms || null;

  const updated = await prisma.vendor.update({ where: { id }, data: { ...data, updatedBy: req.user.id } });
  return ApiResponse.success(res, 200, "Vendor updated successfully.", updated);
});

/* ── Status ───────────────────────────────── */
export const updateVendorStatus = asyncHandler(async (req, res) => {
  const v = await prisma.vendor.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vendor not found.");
  const updated = await prisma.vendor.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, status: req.body.status } });
  return ApiResponse.success(res, 200, "Vendor status updated successfully.", updated);
});

/* ── Soft / Restore / Permanent Delete ───── */
export const softDeleteVendor = asyncHandler(async (req, res) => {
  const v = await prisma.vendor.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vendor not found.");
  const updated = await prisma.vendor.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: true, deletedAt: new Date() } });
  return ApiResponse.success(res, 200, "Vendor deleted (soft).", updated);
});

export const restoreVendor = asyncHandler(async (req, res) => {
  const v = await prisma.vendor.findUnique({ where: { id: req.params.id } });
  if (!v || !v.isDeleted) throw new ApiError(404, "Deleted vendor not found.");
  const updated = await prisma.vendor.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: false, deletedAt: null } });
  return ApiResponse.success(res, 200, "Vendor restored successfully.", updated);
});

export const permanentDeleteVendor = asyncHandler(async (req, res) => {
  const v = await prisma.vendor.findUnique({ where: { id: req.params.id } });
  if (!v) throw new ApiError(404, "Vendor not found.");
  await prisma.vendor.delete({ where: { id: req.params.id } });
  return ApiResponse.success(res, 200, "Vendor permanently deleted.", null);
});

/* ── Quick create (Gate) ─────────────────────
 * Supplier not in the list at inward gate-in → add it here.
 * Unique name (case-insensitive). Shows in the admin Vendor master.
 */
export const quickCreateVendor = asyncHandler(async (req, res) => {
  const { vendorName, mobileNumber, vendorType, contactPerson, address } = req.body;
  const name = vendorName.trim();

  const conflict = await prisma.vendor.findFirst({
    where: { vendorName: { equals: name, mode: "insensitive" } },
    select: { id: true, isDeleted: true },
  });
  if (conflict) {
    throw new ApiError(
      409,
      conflict.isDeleted
        ? "A deleted supplier has this name. Ask admin to restore it."
        : `Supplier "${name}" already exists. Select it from the list.`,
    );
  }

  const vendor = await prisma.vendor.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      vendorCode:    await nextVendorCode(),
      vendorName:    name,
      vendorType:    vendorType || "Other",
      contactPerson: contactPerson?.trim() || null,
      mobileNumber:  mobileNumber.trim(),
      address:       address?.trim() || null,
      status:        "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Supplier added.", vendor);
});
