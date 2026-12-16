/**
 * Vehicle Controller
 * vehicleId auto: "VEH-0001", "VEH-0002"...
 * All modal fields saved as-is.
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextVehicleId } from "../utils/generateVehicleId.js";

const ALLOWED_SORT = ["createdAt", "updatedAt", "vehicleId", "registrationNumber", "vehicleType", "operationalStatus", "currentAvailability", "insuranceExpiry"];

const INCLUDES = {
  department: { select: { id: true, departmentId: true, departmentName: true } },
  facility:   { select: { id: true, locationId: true, locationName: true } },
};

/* ── Helper ───────────────────────────────── */
function buildData(body) {
  return {
    registrationNumber:  body.registrationNumber?.trim().toUpperCase(),
    vehicleType:         body.vehicleType,
    make:                body.make || null,
    model:               body.model || null,
    manufacturingYear:   body.manufacturingYear ?? null,
    fuelType:            body.fuelType || null,
    bodyType:            body.bodyType || null,
    vehicleCapacity:     body.vehicleCapacity ?? null,
    capacityUnit:        body.capacityUnit || null,
    chassisNumber:       body.chassisNumber || null,
    engineNumber:        body.engineNumber || null,
    vehiclePhoto:        body.vehiclePhoto || null,
    ownershipType:       body.ownershipType,
    ownerTransporter:    body.ownerTransporter || null,
    assignedDriver:      body.assignedDriver || null,
    departmentId:        body.departmentId || null,
    facilityId:          body.facilityId || null,
    currentAvailability: body.currentAvailability || "AVAILABLE",
    odometerReading:     body.odometerReading ?? null,
    lastServiceDate:     body.lastServiceDate || null,
    nextServiceDue:      body.nextServiceDue || null,
    gpsEnabled:          body.gpsEnabled ?? false,
    gpsDeviceId:         body.gpsDeviceId || null,
    rcNumber:            body.rcNumber || null,
    rcExpiry:            body.rcExpiry || null,
    insurancePolicyNo:   body.insurancePolicyNo || null,
    insuranceCompany:    body.insuranceCompany || null,
    insuranceExpiry:     body.insuranceExpiry || null,
    fitnessExpiry:       body.fitnessExpiry || null,
    permitType:          body.permitType || null,
    permitNumber:        body.permitNumber || null,
    permitExpiry:        body.permitExpiry || null,
    pucExpiry:           body.pucExpiry || null,
    complianceDocuments: body.complianceDocuments || null,
    documentFiles:       body.documentFiles || null,
    operationalStatus:   body.operationalStatus || "ACTIVE",
    remarks:             body.remarks || null,
  };
}

/* ── Create ───────────────────────────────── */
export const createVehicle = asyncHandler(async (req, res) => {
  const regNo = req.body.registrationNumber?.trim().toUpperCase();
  const conflict = await prisma.vehicle.findUnique({ where: { registrationNumber: regNo }, select: { id: true } });
  if (conflict) throw new ApiError(409, "Registration number already exists.");

  const vehicle = await prisma.vehicle.create({
    data: { vehicleId: await nextVehicleId(), ...buildData(req.body) },
    include: INCLUDES,
  });

  return ApiResponse.success(res, 201, "Vehicle created successfully.", vehicle);
});

/* ── Get All ──────────────────────────────── */
export const getAllVehicles = asyncHandler(async (req, res) => {
  const {
    search, vehicleType, ownershipType, operationalStatus,
    currentAvailability, departmentId, facilityId,
    includeDeleted, insuranceExpiryFrom, insuranceExpiryTo,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";
  const where = {};

  if (includeDeleted !== "true") where.isDeleted = false;
  if (search) {
    const term = search.trim();
    where.OR = [
      { registrationNumber: { contains: term, mode: "insensitive" } },
      { vehicleId:          { contains: term } },
      { vehicleType:        { contains: term, mode: "insensitive" } },
      { assignedDriver:     { contains: term, mode: "insensitive" } },
      { make:               { contains: term, mode: "insensitive" } },
      { chassisNumber:      { contains: term, mode: "insensitive" } },
    ];
  }
  if (vehicleType)         where.vehicleType         = { equals: vehicleType, mode: "insensitive" };
  if (ownershipType)       where.ownershipType       = { equals: ownershipType, mode: "insensitive" };
  if (operationalStatus)   where.operationalStatus   = operationalStatus;
  if (currentAvailability) where.currentAvailability = currentAvailability;
  if (departmentId)        where.departmentId        = departmentId;
  if (facilityId)          where.facilityId          = facilityId;
  if (insuranceExpiryFrom || insuranceExpiryTo) {
    where.insuranceExpiry = {
      ...(insuranceExpiryFrom && { gte: new Date(insuranceExpiryFrom) }),
      ...(insuranceExpiryTo   && { lte: new Date(insuranceExpiryTo) }),
    };
  }

  const [total, vehicles] = await Promise.all([
    prisma.vehicle.count({ where }),
    prisma.vehicle.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      include: INCLUDES,
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Vehicles fetched successfully.", vehicles, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / VehicleId ────────────────── */
export const getVehicleById = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id }, include: INCLUDES });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  return ApiResponse.success(res, 200, "Vehicle fetched successfully.", v);
});

export const getVehicleByVehicleId = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { vehicleId: req.params.vehicleId.toUpperCase() }, include: INCLUDES });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  return ApiResponse.success(res, 200, "Vehicle fetched successfully.", v);
});

/* ── Update ───────────────────────────────── */
export const updateVehicle = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await prisma.vehicle.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) throw new ApiError(404, "Vehicle not found.");

  const data = {};
  const b = req.body;

  if (b.registrationNumber !== undefined) {
    const rn = b.registrationNumber.trim().toUpperCase();
    const conflict = await prisma.vehicle.findUnique({ where: { registrationNumber: rn } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Registration number already in use.");
    data.registrationNumber = rn;
  }

  // Build update data for every field that was sent
  const fields = ["vehicleType","make","model","manufacturingYear","fuelType","bodyType",
    "vehicleCapacity","capacityUnit","chassisNumber","engineNumber","vehiclePhoto",
    "ownershipType","ownerTransporter","assignedDriver","departmentId","facilityId",
    "currentAvailability","odometerReading","lastServiceDate","nextServiceDue",
    "gpsEnabled","gpsDeviceId","rcNumber","rcExpiry","insurancePolicyNo","insuranceCompany",
    "insuranceExpiry","fitnessExpiry","permitType","permitNumber","permitExpiry","pucExpiry",
    "complianceDocuments","documentFiles","operationalStatus","remarks"];

  fields.forEach((f) => {
    if (b[f] !== undefined) data[f] = b[f] ?? null;
  });

  const updated = await prisma.vehicle.update({ where: { id }, data, include: INCLUDES });
  return ApiResponse.success(res, 200, "Vehicle updated successfully.", updated);
});

/* ── Operational Status ───────────────────── */
export const updateVehicleStatus = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { operationalStatus: req.body.operationalStatus }, include: INCLUDES });
  return ApiResponse.success(res, 200, "Vehicle operational status updated.", updated);
});

/* ── Availability ─────────────────────────── */
export const updateVehicleAvailability = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { currentAvailability: req.body.currentAvailability }, include: INCLUDES });
  return ApiResponse.success(res, 200, "Vehicle availability updated.", updated);
});

/* ── Soft / Restore / Permanent ──────────── */
export const softDeleteVehicle = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { isDeleted: true, deletedAt: new Date() } });
  return ApiResponse.success(res, 200, "Vehicle deleted (soft).", updated);
});

export const restoreVehicle = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || !v.isDeleted) throw new ApiError(404, "Deleted vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { isDeleted: false, deletedAt: null }, include: INCLUDES });
  return ApiResponse.success(res, 200, "Vehicle restored.", updated);
});

export const permanentDeleteVehicle = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v) throw new ApiError(404, "Vehicle not found.");
  await prisma.vehicle.delete({ where: { id: req.params.id } });
  return ApiResponse.success(res, 200, "Vehicle permanently deleted.", null);
});

// "UP 32 DK 9088" / "up32-dk-9088" → "UP32DK9088"
const normRegNo = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/* ── Gate list ───────────────────────────────
 * Active registered vehicles for the Gate entry screen, each with its open
 * trip (if any). gateState: ARRIVED (waiting for gate-in) | ON_TRIP | AVAILABLE.
 */
const OPEN_TRIP = { notIn: ["TRIP_COMPLETE", "CANCELLED"] };

export const getGateVehicles = asyncHandler(async (req, res) => {
  const [vehicles, openTrips] = await Promise.all([
    prisma.vehicle.findMany({
      // Private (guest) vehicles do not run trips → not in the gate Registered list
      where: {
        isDeleted: false,
        operationalStatus: "ACTIVE",
        NOT: { ownershipType: { equals: "Private", mode: "insensitive" } },
      },
      select: {
        id: true, vehicleId: true, registrationNumber: true, vehicleType: true,
        ownershipType: true, ownerTransporter: true, assignedDriver: true,
      },
      orderBy: { registrationNumber: "asc" },
    }),
    prisma.trip.findMany({
      where: { status: OPEN_TRIP },
      select: { id: true, tripNumber: true, vehicleId: true, driverId: true, status: true },
    }),
  ]);

  // Drivers: open-trip drivers (names) + driver master assignment (User.assignedVehicle)
  const driverIds = [...new Set(openTrips.map((t) => t.driverId))];
  const drivers = await prisma.user.findMany({
    where: {
      roles: { has: "DRIVER_TRANSPORTER" },
      OR: [{ id: { in: driverIds } }, { assignedVehicle: { not: null }, status: "ACTIVE" }],
    },
    select: { id: true, name: true, phone: true, assignedVehicle: true },
  });
  const driverName = Object.fromEntries(drivers.map((d) => [d.id, d.name]));
  const tripByVehicle = Object.fromEntries(openTrips.map((t) => [t.vehicleId, t]));
  const busyDriver = Object.fromEntries(openTrips.map((t) => [t.driverId, t.tripNumber]));

  // assignedVehicle may hold reg no (with/without spaces), VEH-xxxx or uuid
  const driverByKey = {};
  for (const d of drivers) {
    const key = normRegNo(d.assignedVehicle);
    if (key && !driverByKey[key]) driverByKey[key] = d;
  }

  const data = vehicles.map((v) => {
    const trip = tripByVehicle[v.id] || null;
    const gateState = !trip ? "AVAILABLE" : trip.status === "ARRIVED_AT_FACTORY" ? "ARRIVED" : "ON_TRIP";
    const d =
      driverByKey[normRegNo(v.registrationNumber)] ||
      driverByKey[normRegNo(v.vehicleId)] ||
      driverByKey[normRegNo(v.id)] ||
      null;
    return {
      ...v,
      gateState,
      assignedDriverUser: d
        ? { id: d.id, name: d.name, phone: d.phone, busyTrip: busyDriver[d.id] || null }
        : null,
      openTrip: trip ? { ...trip, driverName: driverName[trip.driverId] || null } : null,
    };
  });

  return ApiResponse.success(res, 200, "Gate vehicles fetched.", data);
});
