/**
 * Customer Controller
 * partyCode auto: "PTY-0001", "PTY-0002"...
 */
import prisma from "../config/db.js";
import { withAuthors, withAuthor } from "../utils/authors.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextPartyCode } from "../utils/generatePartyCode.js";

const ALLOWED_SORT = ["createdAt", "updatedAt", "partyName", "partyCode", "city", "state", "status"];

/* ── Create ───────────────────────────────── */
export const createCustomer = asyncHandler(async (req, res) => {
  const { partyName, contactPerson, mobileNumber, email, gstNumber, panNumber,
    distance, travelTime,
    billingAddress, shippingAddress, state, city, pincode, status } = req.body;

  const conflict = await prisma.customer.findUnique({ where: { partyName: partyName.trim() }, select: { id: true } });
  if (conflict) throw new ApiError(409, "Party name already exists.");

  const customer = await prisma.customer.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      partyCode:       await nextPartyCode(),
      partyName:       partyName.trim(),
      contactPerson:   contactPerson || null,
      mobileNumber:    mobileNumber.trim(),
      email:           email?.toLowerCase().trim() || null,
      gstNumber:       gstNumber || null,
      panNumber:       panNumber?.toUpperCase().trim() || null,
      distance:        distance?.trim() || null,
      travelTime:      travelTime?.trim() || null,
      billingAddress:  billingAddress || null,
      shippingAddress: shippingAddress || null,
      state:           state || null,
      city:            city || null,
      pincode:         pincode ? String(pincode) : null,
      status:          status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Customer created successfully.", customer);
});

/* ── Get All ──────────────────────────────── */
export const getAllCustomers = asyncHandler(async (req, res) => {
  const { search, state, city, status, includeDeleted, startDate, endDate, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";
  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;
  if (search) {
    const term = search.trim();
    where.OR = [
      { partyName:     { contains: term, mode: "insensitive" } },
      { partyCode:     { contains: term } },
      { mobileNumber:  { contains: term } },
      { contactPerson: { contains: term, mode: "insensitive" } },
      { city:          { contains: term, mode: "insensitive" } },
      { gstNumber:     { contains: term, mode: "insensitive" } },
    ];
  }
  if (state)  where.state  = { equals: state.trim(), mode: "insensitive" };
  if (city)   where.city   = { equals: city.trim(),  mode: "insensitive" };
  if (status) where.status = status;
  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate   && { lte: new Date(endDate) }),
    };
  }

  const [total, customers] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Customers fetched successfully.", await withAuthors(await withPrivateVehicles(customers)), {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Private vehicles of each customer (Vehicle.customerId) ── */
const withPrivateVehicles = async (list) => {
  const ids = list.map((c) => c.id);
  if (!ids.length) return list;
  const vehicles = await prisma.vehicle.findMany({
    where: { customerId: { in: ids }, isDeleted: false, ownershipType: { equals: "Private", mode: "insensitive" } },
    select: { id: true, vehicleId: true, registrationNumber: true, vehicleType: true, customerId: true },
    orderBy: { registrationNumber: "asc" },
  });
  const byCustomer = {};
  for (const { customerId, ...v } of vehicles) (byCustomer[customerId] ||= []).push(v);
  return list.map((c) => ({ ...c, privateVehicles: byCustomer[c.id] || [] }));
};

/* ── Get By ID / PartyCode ────────────────── */
export const getCustomerById = asyncHandler(async (req, res) => {
  const c = await prisma.customer.findUnique({ where: { id: req.params.id } });
  if (!c || c.isDeleted) throw new ApiError(404, "Customer not found.");
  return ApiResponse.success(res, 200, "Customer fetched successfully.", await withAuthor((await withPrivateVehicles([c]))[0]));
});

export const getCustomerByPartyCode = asyncHandler(async (req, res) => {
  const c = await prisma.customer.findUnique({ where: { partyCode: req.params.partyCode.toUpperCase() } });
  if (!c || c.isDeleted) throw new ApiError(404, "Customer not found.");
  return ApiResponse.success(res, 200, "Customer fetched successfully.", await withAuthor((await withPrivateVehicles([c]))[0]));
});

/* ── Update ───────────────────────────────── */
export const updateCustomer = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.customer.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Customer not found.");

  const { partyName, contactPerson, mobileNumber, email, gstNumber, panNumber,
    distance, travelTime,
    billingAddress, shippingAddress, state, city, pincode } = req.body;

  const data = {};
  if (partyName !== undefined) {
    const name = partyName.trim();
    const conflict = await prisma.customer.findUnique({ where: { partyName: name } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Party name already in use.");
    data.partyName = name;
  }
  if (contactPerson   !== undefined) data.contactPerson   = contactPerson || null;
  if (mobileNumber    !== undefined) data.mobileNumber    = mobileNumber.trim();
  if (email           !== undefined) data.email           = email?.toLowerCase().trim() || null;
  if (gstNumber       !== undefined) data.gstNumber       = gstNumber || null;
  if (panNumber       !== undefined) data.panNumber       = panNumber?.toUpperCase().trim() || null;
  if (distance        !== undefined) data.distance        = distance?.trim() || null;
  if (travelTime      !== undefined) data.travelTime      = travelTime?.trim() || null;
  if (billingAddress  !== undefined) data.billingAddress  = billingAddress || null;
  if (shippingAddress !== undefined) data.shippingAddress = shippingAddress || null;
  if (state           !== undefined) data.state           = state || null;
  if (city            !== undefined) data.city            = city || null;
  if (pincode         !== undefined) data.pincode         = pincode ? String(pincode) : null;

  const updated = await prisma.customer.update({ where: { id }, data: { ...data, updatedBy: req.user.id } });
  return ApiResponse.success(res, 200, "Customer updated successfully.", updated);
});

/* ── Status ───────────────────────────────── */
export const updateCustomerStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c || c.isDeleted) throw new ApiError(404, "Customer not found.");
  const updated = await prisma.customer.update({ where: { id }, data: { updatedBy: req.user.id, status: req.body.status } });
  return ApiResponse.success(res, 200, "Customer status updated successfully.", updated);
});

/* ── Soft / Restore / Permanent Delete ───── */
export const softDeleteCustomer = asyncHandler(async (req, res) => {
  const c = await prisma.customer.findUnique({ where: { id: req.params.id } });
  if (!c || c.isDeleted) throw new ApiError(404, "Customer not found.");
  const updated = await prisma.customer.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: true, deletedAt: new Date() } });
  return ApiResponse.success(res, 200, "Customer deleted (soft).", updated);
});

export const restoreCustomer = asyncHandler(async (req, res) => {
  const c = await prisma.customer.findUnique({ where: { id: req.params.id } });
  if (!c || !c.isDeleted) throw new ApiError(404, "Deleted customer not found.");
  const updated = await prisma.customer.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: false, deletedAt: null } });
  return ApiResponse.success(res, 200, "Customer restored successfully.", updated);
});

export const permanentDeleteCustomer = asyncHandler(async (req, res) => {
  const c = await prisma.customer.findUnique({ where: { id: req.params.id } });
  if (!c) throw new ApiError(404, "Customer not found.");
  await prisma.customer.delete({ where: { id: req.params.id } });
  return ApiResponse.success(res, 200, "Customer permanently deleted.", null);
});

/* ── Quick create (Dispatch Manager) ─────────
 * Customer not in the list while choosing it for a trip → add it here.
 * Same rules as the admin master (unique party name, case-insensitive).
 * Shows in the admin Customer master like any other customer.
 */
export const quickCreateCustomer = asyncHandler(async (req, res) => {
  const { partyName, mobileNumber, contactPerson, travelTime, distance, city, shippingAddress } = req.body;
  const name = partyName.trim();

  const conflict = await prisma.customer.findFirst({
    where: { partyName: { equals: name, mode: "insensitive" } },
    select: { id: true, isDeleted: true },
  });
  if (conflict) {
    throw new ApiError(
      409,
      conflict.isDeleted
        ? "A deleted customer has this name. Ask admin to restore it."
        : `Customer "${name}" already exists. Select it from the list.`,
    );
  }

  const customer = await prisma.customer.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      partyCode:       await nextPartyCode(),
      partyName:       name,
      contactPerson:   contactPerson?.trim() || null,
      mobileNumber:    mobileNumber.trim(),
      travelTime:      travelTime === undefined || travelTime === null ? null : String(travelTime),
      distance:        distance?.trim() || null,
      city:            city?.trim() || null,
      shippingAddress: shippingAddress?.trim() || null,
      status:          "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Customer added.", customer);
});
