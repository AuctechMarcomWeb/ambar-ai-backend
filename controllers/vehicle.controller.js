/**
 * Vehicle Controller
 * vehicleId auto: "VEH-0001", "VEH-0002"...
 * All modal fields saved as-is.
 */
import prisma from "../config/db.js";
import { withAuthors } from "../utils/authors.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextVehicleId } from "../utils/generateVehicleId.js";
import { assertDriverNameFree } from "../utils/driverBusy.js";

const ALLOWED_SORT = ["createdAt", "updatedAt", "vehicleId", "registrationNumber", "vehicleType", "operationalStatus", "currentAvailability", "insuranceExpiry"];

const INCLUDES = {
  department: { select: { id: true, departmentId: true, departmentName: true } },
  facility:   { select: { id: true, locationId: true, locationName: true } },
};

/* ── Helper ───────────────────────────────── */
const isPrivateType = (t) => String(t || "").trim().toLowerCase() === "private";

// Customer / supplier must exist and be active (only Private vehicles keep them)
const assertParties = async ({ customerId, vendorId }) => {
  if (customerId) {
    const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { isDeleted: true, status: true } });
    if (!c || c.isDeleted || c.status !== "ACTIVE") throw new ApiError(404, "Customer not found or inactive.");
  }
  if (vendorId) {
    const v = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { isDeleted: true, status: true } });
    if (!v || v.isDeleted || v.status !== "ACTIVE") throw new ApiError(404, "Supplier not found or inactive.");
  }
};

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
    customerId:          isPrivateType(body.ownershipType) ? body.customerId || null : null,
    vendorId:            isPrivateType(body.ownershipType) ? body.vendorId || null : null,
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
  // A driver on a trip cannot be assigned to another vehicle
  if (req.body.assignedDriver) await assertDriverNameFree({ name: req.body.assignedDriver, forRegNo: regNo });
  if (isPrivateType(req.body.ownershipType)) await assertParties(req.body);

  const vehicle = await prisma.vehicle.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id, vehicleId: await nextVehicleId(), ...buildData(req.body) },
    include: INCLUDES,
  });

  return ApiResponse.success(res, 201, "Vehicle created successfully.", (await withParties([vehicle]))[0]);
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

  return ApiResponse.success(res, 200, "Vehicles fetched successfully.", await withParties(vehicles), {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Private vehicle: its customer / supplier (plain ids on Vehicle) ── */
const withParties = async (list) => {
  const custIds = [...new Set(list.map((v) => v.customerId).filter(Boolean))];
  const vendIds = [...new Set(list.map((v) => v.vendorId).filter(Boolean))];
  const [custs, vends] = await Promise.all([
    custIds.length
      ? prisma.customer.findMany({ where: { id: { in: custIds } }, select: { id: true, partyCode: true, partyName: true, isDeleted: true } })
      : [],
    vendIds.length
      ? prisma.vendor.findMany({ where: { id: { in: vendIds } }, select: { id: true, vendorCode: true, vendorName: true, isDeleted: true } })
      : [],
  ]);
  const c = Object.fromEntries(custs.map((x) => [x.id, x]));
  const s = Object.fromEntries(vends.map((x) => [x.id, x]));
  // + who added / last changed it
  return withAuthors(list.map((v) => ({ ...v, customer: c[v.customerId] || null, supplier: s[v.vendorId] || null })));
};

/* ── Get By ID / VehicleId ────────────────── */
export const getVehicleById = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id }, include: INCLUDES });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  return ApiResponse.success(res, 200, "Vehicle fetched successfully.", (await withParties([v]))[0]);
});

export const getVehicleByVehicleId = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { vehicleId: req.params.vehicleId.toUpperCase() }, include: INCLUDES });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  return ApiResponse.success(res, 200, "Vehicle fetched successfully.", (await withParties([v]))[0]);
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
    "complianceDocuments","documentFiles","operationalStatus","remarks","customerId","vendorId"];

  fields.forEach((f) => {
    if (b[f] !== undefined) data[f] = b[f] ?? null;
  });

  // Customer / supplier: only for a Private vehicle (cleared when it stops being Private)
  if (!isPrivateType(data.ownershipType ?? existing.ownershipType)) {
    if (existing.customerId || data.customerId) data.customerId = null;
    if (existing.vendorId || data.vendorId) data.vendorId = null;
  } else {
    await assertParties({
      customerId: data.customerId !== existing.customerId ? data.customerId : null,
      vendorId: data.vendorId !== existing.vendorId ? data.vendorId : null,
    });
  }

  // New / changed driver: not allowed while he is on a trip with another vehicle
  const newDriver = String(data.assignedDriver || "").trim();
  if (newDriver && newDriver.toLowerCase() !== String(existing.assignedDriver || "").trim().toLowerCase()) {
    await assertDriverNameFree({ name: newDriver, forRegNo: data.registrationNumber || existing.registrationNumber });
  }

  const updated = await prisma.vehicle.update({ where: { id }, data: { ...data, updatedBy: req.user.id }, include: INCLUDES });
  return ApiResponse.success(res, 200, "Vehicle updated successfully.", (await withParties([updated]))[0]);
});

/* ── Operational Status ───────────────────── */
export const updateVehicleStatus = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, operationalStatus: req.body.operationalStatus }, include: INCLUDES });
  return ApiResponse.success(res, 200, "Vehicle operational status updated.", updated);
});

/* ── Availability ─────────────────────────── */
export const updateVehicleAvailability = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, currentAvailability: req.body.currentAvailability }, include: INCLUDES });
  return ApiResponse.success(res, 200, "Vehicle availability updated.", updated);
});

/* ── Soft / Restore / Permanent ──────────── */
export const softDeleteVehicle = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || v.isDeleted) throw new ApiError(404, "Vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: true, deletedAt: new Date() } });
  return ApiResponse.success(res, 200, "Vehicle deleted (soft).", updated);
});

export const restoreVehicle = asyncHandler(async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v || !v.isDeleted) throw new ApiError(404, "Deleted vehicle not found.");
  const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data: { updatedBy: req.user.id, isDeleted: false, deletedAt: null }, include: INCLUDES });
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
      // Every active registered vehicle (Own / Rental / Private) runs trips.
      // Guest vehicles are not in this table (they are GateVisit rows).
      where: {
        isDeleted: false,
        operationalStatus: "ACTIVE",
      },
      select: {
        id: true, vehicleId: true, registrationNumber: true, vehicleType: true,
        ownershipType: true, ownerTransporter: true, assignedDriver: true, customerId: true, vendorId: true,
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

  // Private vehicle: its customer (saved on the vehicle, else its last trip's) is pre-selected at gate entry
  const privateVehicles = vehicles.filter((v) => String(v.ownershipType || "").toLowerCase() === "private");
  const privateIds = privateVehicles.filter((v) => !v.customerId).map((v) => v.id);
  const lastCustomerTrips = privateIds.length
    ? await prisma.trip.findMany({
        where: { vehicleId: { in: privateIds }, customerId: { not: null }, status: { not: "CANCELLED" } },
        orderBy: { createdAt: "desc" },
        distinct: ["vehicleId"],
        select: { vehicleId: true, customerId: true },
      })
    : [];
  const wantedCustomerIds = [
    ...new Set([...privateVehicles.map((v) => v.customerId), ...lastCustomerTrips.map((t) => t.customerId)].filter(Boolean)),
  ];
  const custRows = wantedCustomerIds.length
    ? await prisma.customer.findMany({
        where: { id: { in: wantedCustomerIds }, isDeleted: false, status: "ACTIVE" },
        select: { id: true, partyName: true },
      })
    : [];
  const custById = Object.fromEntries(custRows.map((c) => [c.id, c]));
  const lastCustomer = Object.fromEntries(
    lastCustomerTrips.filter((t) => custById[t.customerId]).map((t) => [t.vehicleId, custById[t.customerId]]),
  );
  for (const v of privateVehicles) {
    if (v.customerId && custById[v.customerId]) lastCustomer[v.id] = custById[v.customerId];
  }

  // Private vehicle: its supplier (saved on the vehicle, else its last trip's) and the movement of its last trip
  const allPrivateIds = privateVehicles.map((v) => v.id);
  const [lastVendorTrips, lastTrips] = allPrivateIds.length
    ? await Promise.all([
        prisma.trip.findMany({
          where: { vehicleId: { in: allPrivateIds }, vendorId: { not: null }, status: { not: "CANCELLED" } },
          orderBy: { createdAt: "desc" },
          distinct: ["vehicleId"],
          select: { vehicleId: true, vendorId: true },
        }),
        prisma.trip.findMany({
          where: { vehicleId: { in: allPrivateIds }, movementCategory: { not: null }, status: { not: "CANCELLED" } },
          orderBy: { createdAt: "desc" },
          distinct: ["vehicleId"],
          select: { vehicleId: true, movementCategory: true },
        }),
      ])
    : [[], []];
  const wantedVendorIds = [
    ...new Set([...privateVehicles.map((v) => v.vendorId), ...lastVendorTrips.map((t) => t.vendorId)].filter(Boolean)),
  ];
  const vendorRows = wantedVendorIds.length
    ? await prisma.vendor.findMany({
        where: { id: { in: wantedVendorIds }, isDeleted: false, status: "ACTIVE" },
        select: { id: true, vendorName: true },
      })
    : [];
  const vendorById = Object.fromEntries(vendorRows.map((x) => [x.id, x]));
  const lastSupplier = Object.fromEntries(
    lastVendorTrips.filter((t) => vendorById[t.vendorId]).map((t) => [t.vehicleId, vendorById[t.vendorId]]),
  );
  // Supplier saved on the vehicle wins over the last trip's
  for (const v of privateVehicles) {
    if (v.vendorId && vendorById[v.vendorId]) lastSupplier[v.id] = vendorById[v.vendorId];
  }
  const lastMovement = Object.fromEntries(lastTrips.map((t) => [t.vehicleId, t.movementCategory]));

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
      lastCustomer: lastCustomer[v.id] || null,
      lastSupplier: lastSupplier[v.id] || null,
      lastMovement: lastMovement[v.id] || null,
    };
  });

  return ApiResponse.success(res, 200, "Gate vehicles fetched.", data);
});
