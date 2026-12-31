/**
 * Driver Controller
 * Driver = User with role DRIVER_TRANSPORTER.
 * driverId = userId (AMBxxxxx)
 * Uses User table — no separate table needed.
 */
import prisma from "../config/db.js";
import { withAuthors, withAuthor } from "../utils/authors.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { generateUserId } from "../utils/generateUserId.js";
import { assertDriverFree } from "../utils/driverBusy.js";
import { generateInitialPassword, hashPassword } from "../utils/generatePassword.js";

const DRIVER_ROLE = "DRIVER_TRANSPORTER";
const DRIVER_SELECT = {
  id: true, userId: true, name: true, phone: true, email: true, gender: true,
  roles: true, status: true, lastLoginAt: true, mustChangePassword: true,
  createdAt: true, updatedAt: true, createdBy: true, updatedBy: true,
  // Driver-specific fields
  drivingLicenceNumber: true, licenceExpiryDate: true,
  identificationDetails: true, transporter: true,
  assignedVehicle: true, driverDocuments: true,
};

// Exclude sensitive fields
const EXCLUDE_SENSITIVE = {
  password: false, resetToken: false, resetTokenExpiry: false,
  passwordChangedAt: false, fcmToken: false,
};

/* ── Create Driver ────────────────────────── */
export const createDriver = asyncHandler(async (req, res) => {
  const {
    name, phone, email, gender, status,
    drivingLicenceNumber, licenceExpiryDate, identificationDetails,
    transporter, assignedVehicle, driverDocuments,
  } = req.body;

  // Duplicate check
  const [byPhone, byEmail] = await Promise.all([
    prisma.user.findUnique({ where: { phone: phone.trim() }, select: { id: true } }),
    email ? prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true } }) : Promise.resolve(null),
  ]);
  if (byPhone) throw new ApiError(409, "Phone number is already registered.");
  if (byEmail) throw new ApiError(409, "Email address is already registered.");

  // Auto-generate userId and initial password
  const userId        = await generateUserId(prisma);
  const plainPassword = generateInitialPassword(name.trim());
  const hashedPass    = await hashPassword(plainPassword);

  const driver = await prisma.user.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      userId,
      name:                  name.trim(),
      phone:                 phone.trim(),
      email:                 email?.toLowerCase().trim() || `${userId.toLowerCase()}@driver.local`,
      gender,
      password:              hashedPass,
      roles:                 [DRIVER_ROLE],
      status:                status || "ACTIVE",
      mustChangePassword:    true,
      drivingLicenceNumber:  drivingLicenceNumber?.trim() || null,
      licenceExpiryDate:     licenceExpiryDate || null,
      identificationDetails: identificationDetails || null,
      transporter:           transporter || null,
      assignedVehicle:       assignedVehicle || null,
      driverDocuments:       driverDocuments || null,
    },
    select: DRIVER_SELECT,
  });

  return ApiResponse.success(res, 201, "Driver created successfully.", driver);
});

/* ── Get All Drivers ──────────────────────── */
export const getAllDrivers = asyncHandler(async (req, res) => {
  const { search, status, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { page, limit, skip, isPagination } = parsePagination(req.query);

  const ALLOWED_SORT = ["createdAt", "updatedAt", "name", "userId", "status"];
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {
    roles: { has: DRIVER_ROLE },
  };

  // status filter — show all if "All" or not given
  if (status) {
    where.status = status;
  }

  if (search) {
    const term = search.trim();
    where.OR = [
      { name:                 { contains: term, mode: "insensitive" } },
      { userId:               { contains: term } },
      { phone:                { contains: term } },
      { drivingLicenceNumber: { contains: term, mode: "insensitive" } },
      { assignedVehicle:      { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, drivers] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: DRIVER_SELECT,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Drivers fetched successfully.", await withAuthors(drivers), {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / DriverId ─────────────────── */
export const getDriverById = asyncHandler(async (req, res) => {
  const driver = await prisma.user.findFirst({
    where: { id: req.params.id, roles: { has: DRIVER_ROLE } },
    select: DRIVER_SELECT,
  });
  if (!driver) throw new ApiError(404, "Driver not found.");
  return ApiResponse.success(res, 200, "Driver fetched successfully.", await withAuthor(driver));
});

export const getDriverByDriverId = asyncHandler(async (req, res) => {
  const driver = await prisma.user.findFirst({
    where: { userId: req.params.driverId.toUpperCase(), roles: { has: DRIVER_ROLE } },
    select: DRIVER_SELECT,
  });
  if (!driver) throw new ApiError(404, "Driver not found.");
  return ApiResponse.success(res, 200, "Driver fetched successfully.", await withAuthor(driver));
});

/* ── Update Driver ────────────────────────── */
export const updateDriver = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.user.findFirst({
    where: { id, roles: { has: DRIVER_ROLE } },
    select: { id: true, name: true, phone: true, email: true, assignedVehicle: true },
  });
  if (!existing) throw new ApiError(404, "Driver not found.");

  const {
    name, phone, email, gender,
    drivingLicenceNumber, licenceExpiryDate, identificationDetails,
    transporter, assignedVehicle, driverDocuments,
  } = req.body;

  const data = {};

  if (name  !== undefined) data.name   = name.trim();
  if (gender !== undefined) data.gender = gender;

  if (phone !== undefined) {
    const conflict = await prisma.user.findUnique({ where: { phone: phone.trim() } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Phone number already in use.");
    data.phone = phone.trim();
  }

  if (email !== undefined) {
    const normalizedEmail = email?.toLowerCase().trim() || null;
    if (normalizedEmail) {
      const conflict = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (conflict && conflict.id !== id) throw new ApiError(409, "Email already in use.");
    }
    data.email = normalizedEmail;
  }

  // Driver-specific
  if (drivingLicenceNumber  !== undefined) data.drivingLicenceNumber  = drivingLicenceNumber?.trim() || null;
  if (licenceExpiryDate     !== undefined) data.licenceExpiryDate     = licenceExpiryDate || null;
  if (identificationDetails !== undefined) data.identificationDetails = identificationDetails || null;
  if (transporter           !== undefined) data.transporter           = transporter || null;
  if (assignedVehicle       !== undefined) data.assignedVehicle       = assignedVehicle || null;
  // Changing the vehicle of a driver who is on a trip is not allowed
  const norm = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (data.assignedVehicle && norm(data.assignedVehicle) !== norm(existing.assignedVehicle)) {
    await assertDriverFree({ driverId: id, name: existing.name, forRegNo: data.assignedVehicle });
  }
  if (driverDocuments       !== undefined) data.driverDocuments       = driverDocuments || null;

  const updated = await prisma.user.update({
    where: { id },
    data: { ...data, updatedBy: req.user.id },
    select: DRIVER_SELECT,
  });

  return ApiResponse.success(res, 200, "Driver updated successfully.", updated);
});

/* ── Update Status ────────────────────────── */
export const updateDriverStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.user.findFirst({
    where: { id, roles: { has: DRIVER_ROLE } },
    select: { id: true },
  });
  if (!existing) throw new ApiError(404, "Driver not found.");

  const updated = await prisma.user.update({
    where: { id },
    data: { updatedBy: req.user.id,
      status,
      // Invalidate tokens on deactivation
      ...(status === "INACTIVE" ? { passwordChangedAt: new Date() } : {}),
    },
    select: DRIVER_SELECT,
  });

  return ApiResponse.success(res, 200, "Driver status updated successfully.", updated);
});

/* ── Delete Driver ────────────────────────── */
export const deleteDriver = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.user.findFirst({
    where: { id, roles: { has: DRIVER_ROLE } },
    select: { id: true, userId: true },
  });
  if (!existing) throw new ApiError(404, "Driver not found.");

  // Soft delete — set status INACTIVE + passwordChangedAt (token invalidation)
  await prisma.user.update({
    where: { id },
    data: { updatedBy: req.user.id,
      status: "INACTIVE",
      passwordChangedAt: new Date(),
    },
  });

  // Clean up OTPs
  await prisma.otp.deleteMany({ where: { userId: id } });

  return ApiResponse.success(res, 200, "Driver deleted successfully.", null);
});

/* ── Gate list ───────────────────────────────
 * Active drivers for direct gate entry. busyTrip = trip number when the
 * driver already has an open trip (cannot take a new one).
 */
export const getGateDrivers = asyncHandler(async (req, res) => {
  const [drivers, openTrips] = await Promise.all([
    prisma.user.findMany({
      where: { roles: { has: DRIVER_ROLE }, status: "ACTIVE" },
      select: { id: true, userId: true, name: true, phone: true },
      orderBy: { name: "asc" },
    }),
    prisma.trip.findMany({
      where: { status: { notIn: ["TRIP_COMPLETE", "CANCELLED"] } },
      select: { driverId: true, tripNumber: true },
    }),
  ]);
  const busy = Object.fromEntries(openTrips.map((t) => [t.driverId, t.tripNumber]));
  const data = drivers.map((d) => ({ ...d, busyTrip: busy[d.id] || null }));
  return ApiResponse.success(res, 200, "Drivers fetched.", data);
});
