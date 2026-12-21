/**
 * Trip Controller — Full factory-to-customer flow.
 *
 * Status progression:
 * ARRIVED_AT_FACTORY → GATE_IN_COMPLETE → TRIP_ASSIGNED →
 * LOADING_COMPLETE → BILL_GENERATED → GATE_OUT_COMPLETE →
 * IN_TRANSIT → ARRIVED_AT_CUSTOMER → UNLOADING_COMPLETE →
 * RETURN_TO_FACTORY → TRIP_COMPLETE
 *
 * Each action:
 *  1. Updates Trip fields
 *  2. Creates a TripLog entry (audit trail)
 *  3. Returns updated trip + logs
 */

import { randomUUID } from "crypto";
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { nextTripNumber } from "../utils/generateTripNumber.js";
import {
  notifyArrivedAtFactory,
  notifyGateInComplete,
  notifyTripAssigned,
  notifyLoadingComplete,
  notifyBillGenerated,
  notifyGateOutComplete,
  notifyDelayAcknowledged,
  notifyExpenseAdded,
  notifyTripCompleted,
  notifyDriverUpdate,
  notifyDriverProgress,
  notifyTransportManagers,
  notifyLeadership,
} from "../services/tripNotification.service.js";

// ── Trip with populated fields
const TRIP_INCLUDE = {
  logs:     { orderBy: { performedAt: "asc" } },
  expenses: { orderBy: { expenseDate:  "asc" } },
};

// ── Add log helper
async function addLog(tx, tripId, action, performedBy, note = null, photoUrl = null, metadata = null) {
  return tx.tripLog.create({
    data: {
      id: randomUUID(),
      tripId,
      action,
      performedBy,
      note,
      photoUrl,
      metadata: metadata ? JSON.stringify(metadata) : null,
    },
  });
}

// ── Populate users / vehicle / company / customer for many trips at once.
// 4 queries in total (not 4 per trip), so lists stay fast as trips grow.
const USER_FIELDS = ["driverId", "gateInBy", "assignedBy", "dispatchManagerId", "loadingBy", "billGeneratedBy", "gateOutBy", "createdBy"];
const uniq = (arr) => [...new Set(arr.filter(Boolean))];

async function populateTrips(trips) {
  const list = (trips || []).filter(Boolean);
  if (!list.length) return [];

  const userIds     = uniq(list.flatMap((t) => [...USER_FIELDS.map((f) => t[f]), ...(t.logs || []).map((l) => l.performedBy)]));
  const vehicleIds  = uniq(list.map((t) => t.vehicleId));
  const companyIds  = uniq(list.map((t) => t.companyId));
  const customerIds = uniq(list.map((t) => t.customerId));

  const [users, vehicles, companies, customers] = await Promise.all([
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, userId: true, empId: true, name: true, roles: true } })
      : [],
    vehicleIds.length
      ? prisma.vehicle.findMany({ where: { id: { in: vehicleIds } }, select: { id: true, vehicleId: true, registrationNumber: true, vehicleType: true, make: true } })
      : [],
    companyIds.length
      ? prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, companyId: true, companyName: true } })
      : [],
    customerIds.length
      ? prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, partyCode: true, partyName: true, mobileNumber: true } })
      : [],
  ]);

  const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));
  const userMap = byId(users);
  const vehicleMap = byId(vehicles);
  const companyMap = byId(companies);
  const customerMap = byId(customers);

  return list.map((trip) => ({
    ...trip,
    vehicle:         vehicleMap[trip.vehicleId]       || null,
    company:         companyMap[trip.companyId]       || null,
    customer:        customerMap[trip.customerId]     || null,
    driver:          userMap[trip.driverId]          || null,
    gateInUser:      userMap[trip.gateInBy]          || null,
    assignedByUser:  userMap[trip.assignedBy]        || null,
    dispatchManager: userMap[trip.dispatchManagerId] || null,
    loadingByUser:   userMap[trip.loadingBy]         || null,
    billGeneratedByUser: userMap[trip.billGeneratedBy] || null,
    gateOutByUser:   userMap[trip.gateOutBy]         || null,
    // Enrich logs with performer names
    logs: (trip.logs || []).map((log) => ({
      ...log,
      performer: userMap[log.performedBy] || { id: log.performedBy, name: "Unknown" },
    })),
  }));
}

// Single trip (used after each action)
async function populateTrip(trip) {
  if (!trip) return null;
  const [populated] = await populateTrips([trip]);
  return populated;
}

// Fresh trip with logs, expenses and populated users (used by trip corrections)
export async function populateTripById(tripId) {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
  return populateTrip(trip);
}


export const arrivedAtFactory = asyncHandler(async (req, res) => {
  const driverId = req.user.id;
  const { vehicleId, arrivedAtFactoryPhoto, note } = req.body;

  // Vehicle exists check
  const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
  if (!vehicle || vehicle.isDeleted) throw new ApiError(404, "Vehicle not found.");

  // Check no open trip for this driver
  const openTrip = await prisma.trip.findFirst({
    where: {
      driverId,
      status: { notIn: ["TRIP_COMPLETE", "CANCELLED"] },
    },
  });
  if (openTrip) {
    throw new ApiError(409, `You have an active trip: ${openTrip.tripNumber}. Complete it before starting a new one.`);
  }

  const tripNumber = await nextTripNumber();

  const trip = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.create({
      data: {
        id: randomUUID(),
        tripNumber,
        vehicleId,
        driverId,
        vehicleRegNo:          vehicle.registrationNumber,
        arrivedAtFactoryAt:    new Date(),
        arrivedAtFactoryPhoto,
        status:                "ARRIVED_AT_FACTORY",
        createdBy:             driverId,
        updatedAt:             new Date(),
      },
    });

    await addLog(tx, t.id, "ARRIVED_AT_FACTORY", driverId, note, arrivedAtFactoryPhoto, {
      vehicleRegNo: vehicle.registrationNumber,
    });

    return t;
  });

  const populated = await populateTrip({ ...trip, logs: [], expenses: [] });

  // ✅ Send notifications to GATE users
  try {
    await notifyArrivedAtFactory(populated, req.user.name);
    notifyLeadership(populated, "ARRIVED_AT_FACTORY", { actorId: req.user.id });
  } catch (error) {
    console.error("Notification error:", error);
    // Don't block the response if notification fails
  }

  return ApiResponse.success(res, 201, `Trip ${tripNumber} started. Waiting for Gate-In.`, populated);
});


export const gateIn = asyncHandler(async (req, res) => {
  const gateUserId = req.user.id;
  const { tripId, companyId, customerId, movementCategory, gateInPhoto, note } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.status !== "ARRIVED_AT_FACTORY") {
    throw new ApiError(400, `Cannot Gate-In. Current status: ${trip.status}`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        companyId,
        customerId,
        movementCategory,
        gateInBy:    gateUserId,
        gateInAt:    new Date(),
        gateInPhoto,
        status:      "GATE_IN_COMPLETE",
        updatedAt:   new Date(),
      },
    });

    await addLog(tx, tripId, "GATE_IN", gateUserId, note, gateInPhoto, {
      companyId, customerId, movementCategory,
    });

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  // ✅ Send notifications to TRANSPORT_MANAGER users
  try {
    await notifyGateInComplete(populated, req.user.name);
  } catch (error) {
    console.error("Notification error:", error);
  }
  // Driver: never blocks the response (errors are logged inside)
  notifyDriverUpdate(populated, "GATE_IN", req.user.name);
  notifyLeadership(populated, "GATE_IN", { actorName: req.user.name, actorId: req.user.id });

  return ApiResponse.success(res, 200, "Gate-In complete. Trip now visible to Transport Manager.", populated);
});



const OPEN_TRIP = { notIn: ["TRIP_COMPLETE", "CANCELLED"] };

// Gate: direct gate-in of a registered vehicle. Creates the trip and completes
// gate-in in one step (logs ARRIVED_AT_FACTORY + GATE_IN).
export const gateEntry = asyncHandler(async (req, res) => {
  const gateUserId = req.user.id;
  const { vehicleId, driverId, companyId, customerId, movementCategory, gateInPhoto, note } = req.body;

  const [vehicle, driver, company, customer] = await Promise.all([
    prisma.vehicle.findUnique({ where: { id: vehicleId } }),
    prisma.user.findUnique({ where: { id: driverId }, select: { id: true, roles: true, status: true } }),
    prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }),
    prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }),
  ]);
  if (!vehicle || vehicle.isDeleted) throw new ApiError(404, "Vehicle not found.");
  if (vehicle.operationalStatus !== "ACTIVE") throw new ApiError(400, "Vehicle is not active.");
  if (!driver || !driver.roles?.includes("DRIVER_TRANSPORTER")) throw new ApiError(404, "Driver not found.");
  if (driver.status !== "ACTIVE") throw new ApiError(400, "Driver is not active.");
  if (!company) throw new ApiError(404, "Company not found.");
  if (!customer) throw new ApiError(404, "Customer not found.");

  const [vehicleTrip, driverTrip] = await Promise.all([
    prisma.trip.findFirst({ where: { vehicleId, status: OPEN_TRIP }, select: { tripNumber: true, status: true } }),
    prisma.trip.findFirst({ where: { driverId, status: OPEN_TRIP }, select: { tripNumber: true } }),
  ]);
  if (vehicleTrip) {
    throw new ApiError(409, `Vehicle already has an open trip: ${vehicleTrip.tripNumber} (${vehicleTrip.status}).`);
  }
  if (driverTrip) throw new ApiError(409, `Driver already has an open trip: ${driverTrip.tripNumber}.`);

  const tripNumber = await nextTripNumber();
  const now = new Date();

  const trip = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.create({
      data: {
        id: randomUUID(),
        tripNumber,
        vehicleId,
        driverId,
        vehicleRegNo:       vehicle.registrationNumber,
        arrivedAtFactoryAt: now,
        companyId,
        customerId,
        movementCategory,
        gateInBy:           gateUserId,
        gateInAt:           now,
        gateInPhoto,
        status:             "GATE_IN_COMPLETE",
        createdBy:          gateUserId,
        updatedAt:          now,
      },
    });
    await addLog(tx, t.id, "ARRIVED_AT_FACTORY", gateUserId, "Registered vehicle entered at gate", gateInPhoto, {
      vehicleRegNo: vehicle.registrationNumber,
      source: "GATE",
    });
    await addLog(tx, t.id, "GATE_IN", gateUserId, note, gateInPhoto, { companyId, customerId, movementCategory });
    return t;
  });

  const populated = await populateTrip({ ...trip, logs: [], expenses: [] });
  // Same as gate-in: Transport Managers assign it next
  notifyGateInComplete(populated, req.user.name).catch((error) =>
    console.error("Notification error:", error),
  );
  notifyDriverUpdate(populated, "GATE_IN", req.user.name);
  notifyLeadership(populated, "GATE_IN", { actorName: req.user.name, actorId: req.user.id });
  return ApiResponse.success(res, 201, `Gate-In complete. Trip ${tripNumber} created.`, populated);
});



export const acknowledgeDelay = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, delayReason } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  // TM: GATE_IN_COMPLETE · Dispatch: TRIP_ASSIGNED · Accounts: LOADING_COMPLETE
  if (!["GATE_IN_COMPLETE", "TRIP_ASSIGNED", "LOADING_COMPLETE"].includes(trip.status)) {
    throw new ApiError(400, `Cannot acknowledge delay at status: ${trip.status}`);
  }

  await prisma.$transaction(async (tx) => {
    await tx.trip.update({
      where: { id: tripId },
      data: {
        delayReason,
        delayAcknowledgedBy: userId,
        delayAcknowledgedAt: new Date(),
        updatedAt:           new Date(),
      },
    });
    await addLog(tx, tripId, "ACKNOWLEDGE_DELAY", userId, delayReason);
  });

  // ✅ Notify managers about delay
  try {
    const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
    const populated = await populateTrip(trip);
    await notifyDelayAcknowledged(populated, req.user.name, delayReason);

    // Driver: who is delaying and why (TM / Dispatch / Accounts by trip status)
    const DELAY_BY = {
      GATE_IN_COMPLETE: ["Transport Manager", "ट्रांसपोर्ट मैनेजर"],
      TRIP_ASSIGNED: ["Dispatch Manager", "डिस्पैच मैनेजर"],
      LOADING_COMPLETE: ["Accounts", "अकाउंट्स"],
    };
    const [role, roleHi] = DELAY_BY[populated.status] || [];
    notifyLeadership(populated, "DELAY", {
      actorName: req.user.name,
      actorId: req.user.id,
      reason: delayReason,
    });
    notifyDriverUpdate(populated, "DELAY_NOTED", req.user.name, {
      role,
      roleHi,
      reason: delayReason,
    });
  } catch (error) {
    console.error("Notification error:", error);
  }

  return ApiResponse.success(res, 200, "Delay acknowledged.", null);
});



export const assignToDispatch = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const {
    tripId, customerId, deliveryLocation, dispatchManagerId,
    materialDescription, quantity, unit, assignRemark,
  } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");

  // Optional: if the TM form changes the customer, validate and update it
  if (customerId) {
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new ApiError(404, "Customer not found.");
  }
  if (trip.status !== "GATE_IN_COMPLETE") {
    throw new ApiError(400, `Cannot assign. Current status: ${trip.status}`);
  }

  // Validate dispatch manager role
  const dispatcher = await prisma.user.findFirst({
    where: { id: dispatchManagerId, roles: { has: "DISPATCH" } },
    select: { id: true, name: true },
  });
  if (!dispatcher) throw new ApiError(404, "Dispatch manager not found or doesn't have DISPATCH role.");

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        assignedBy:          userId,
        assignedAt:          new Date(),
        ...(customerId ? { customerId } : {}),
        deliveryLocation,
        dispatchManagerId,
        materialDescription,
        quantity,
        unit,
        assignRemark,
        status:              "TRIP_ASSIGNED",
        updatedAt:           new Date(),
      },
    });

    await addLog(tx, tripId, "TRIP_ASSIGNED", userId, assignRemark, null, {
      dispatchManagerId, dispatchManagerName: dispatcher.name,
      materialDescription, quantity, unit, deliveryLocation,
    });

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  // ✅ Notify assigned DISPATCH manager
  try {
    await notifyTripAssigned(populated, req.user.name, dispatchManagerId);
  } catch (error) {
    console.error("Notification error:", error);
  }
  notifyDriverUpdate(populated, "TRIP_ASSIGNED", req.user.name);
  notifyLeadership(populated, "TRIP_ASSIGNED", { actorName: req.user.name, actorId: req.user.id });

  return ApiResponse.success(res, 200, "Trip assigned to Dispatch Manager.", populated);
});


export const startLoading = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.dispatchManagerId !== userId) throw new ApiError(403, "This trip is not assigned to you.");
  if (trip.status !== "TRIP_ASSIGNED") throw new ApiError(400, `Cannot start loading at status: ${trip.status}`);

  await prisma.$transaction(async (tx) => {
    await tx.trip.update({ where: { id: tripId }, data: { updatedAt: new Date() } });
    await addLog(tx, tripId, "LOADING_STARTED", userId, "Loading started");
  });

  notifyDriverUpdate(trip, "LOADING_STARTED", req.user.name);
  notifyTransportManagers(trip, "LOADING_STARTED", req.user.name);
  return ApiResponse.success(res, 200, "Loading started.", null);
});


export const updateDispatchDetails = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, materialDescription, quantity, unit, remark } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.dispatchManagerId !== userId) throw new ApiError(403, "This trip is not assigned to you.");
  if (trip.status !== "TRIP_ASSIGNED") throw new ApiError(400, `Cannot edit details at status: ${trip.status}`);

  // Customer & delivery location are locked — only material / qty / unit can change
  const changes = {};
  if (materialDescription !== undefined) changes.materialDescription = materialDescription;
  if (quantity !== undefined)            changes.quantity = quantity;
  if (unit !== undefined)                changes.unit = unit;

  const before = {
    materialDescription: trip.materialDescription,
    quantity: trip.quantity,
    unit: trip.unit,
  };

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: { ...changes, updatedAt: new Date() },
    });
    // TripLogAction enum has no separate value (avoids a DB schema change) → TRIP_ASSIGNED + metadata.type
    await addLog(tx, tripId, "TRIP_ASSIGNED", userId, remark || "Details updated by Dispatch Manager", null, {
      type: "DISPATCH_EDIT",
      before,
      after: changes,
    });
    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });
  notifyDriverUpdate(populated, "DETAILS_UPDATED", req.user.name);
  notifyTransportManagers(populated, "DETAILS_UPDATED", req.user.name);
  return ApiResponse.success(res, 200, "Details updated.", populated);
});


export const loadingComplete = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, actualMaterial, actualQuantity, unit, loadingPhoto, loadingRemark } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.dispatchManagerId !== userId) throw new ApiError(403, "This trip is not assigned to you.");
  if (trip.status !== "TRIP_ASSIGNED") throw new ApiError(400, `Cannot complete loading at status: ${trip.status}`);

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        actualMaterial,
        actualQuantity,
        unit,
        loadingPhoto: loadingPhoto || null,
        loadingRemark,
        loadingBy:  userId,
        loadingAt:  new Date(),
        status:     "LOADING_COMPLETE",
        updatedAt:  new Date(),
      },
    });

    await addLog(tx, tripId, "LOADING_COMPLETE", userId, loadingRemark, loadingPhoto || null, {
      actualMaterial, actualQuantity, unit,
    });

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  // ✅ Notify ACCOUNT users
  try {
    await notifyLoadingComplete(populated, req.user.name);
  } catch (error) {
    console.error("Notification error:", error);
  }
  notifyDriverUpdate(populated, "LOADING_COMPLETE", req.user.name);
  notifyTransportManagers(populated, "LOADING_COMPLETE", req.user.name);
  notifyLeadership(populated, "LOADING_COMPLETE", { actorName: req.user.name, actorId: req.user.id });

  return ApiResponse.success(res, 200, "Loading complete. Waiting for Bill generation.", populated);
});


export const generateBill = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, billNumber, billPhoto, billRemark } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.status !== "LOADING_COMPLETE") throw new ApiError(400, `Cannot generate bill at status: ${trip.status}`);

  // Bill number unique check
  if (billNumber) {
    const existing = await prisma.trip.findFirst({ where: { billNumber }, select: { id: true } });
    if (existing && existing.id !== tripId) throw new ApiError(409, `Bill number ${billNumber} already exists.`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        billNumber,
        billPhoto,
        billRemark,
        billGeneratedBy: userId,
        billGeneratedAt: new Date(),
        status:          "BILL_GENERATED",
        updatedAt:       new Date(),
      },
    });

    await addLog(tx, tripId, "BILL_GENERATED", userId, billRemark, billPhoto, { billNumber });

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  // ✅ Notify GATE users
  try {
    await notifyBillGenerated(populated, req.user.name);
  } catch (error) {
    console.error("Notification error:", error);
  }
  notifyDriverUpdate(populated, "BILL_GENERATED", req.user.name);
  notifyTransportManagers(populated, "BILL_GENERATED", req.user.name);
  notifyLeadership(populated, "BILL_GENERATED", { actorName: req.user.name, actorId: req.user.id });

  return ApiResponse.success(res, 200, "Bill generated. Ready for Gate-Out.", populated);
});


export const gateOut = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, note } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.status !== "BILL_GENERATED") throw new ApiError(400, `Cannot Gate-Out. Bill must be generated first. Status: ${trip.status}`);

  // Gate exit starts the customer trip: no separate "Start Transit" by driver.
  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        gateOutBy:   userId,
        gateOutAt:   now,
        inTransitAt: now,
        status:      "IN_TRANSIT",
        updatedAt:   now,
      },
    });

    await addLog(tx, tripId, "GATE_OUT", userId, note || `Gate-Out: Bill ${trip.billNumber}`);
    await addLog(tx, tripId, "IN_TRANSIT", userId, "Trip to customer started at gate exit");

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  // ✅ Notify driver and transport managers
  try {
    await notifyGateOutComplete(populated, req.user.name);
    notifyLeadership(populated, "GATE_OUT", { actorName: req.user.name, actorId: req.user.id });
  } catch (error) {
    console.error("Notification error:", error);
  }

  return ApiResponse.success(res, 200, "Gate-Out complete. Driver is now In Transit.", populated);
});


export const updateDriverStatus = asyncHandler(async (req, res) => {
  const driverId = req.user.id;
  const { tripId, action, photo, note } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.driverId !== driverId) throw new ApiError(403, "This trip is not yours.");

  // Status transition map. Gate-out already sets IN_TRANSIT, and unloading
  // done moves straight to RETURN_TO_FACTORY (no "Start Transit" / "Departed
  // from Site" buttons). `from` also lists the old in-between statuses so
  // trips created before this change can still move on.
  const transitions = {
    IN_TRANSIT:            { from: ["GATE_OUT_COMPLETE"],                    to: "IN_TRANSIT",          logAction: "IN_TRANSIT" },
    ARRIVED_AT_CUSTOMER:   { from: ["IN_TRANSIT", "GATE_OUT_COMPLETE"],      to: "ARRIVED_AT_CUSTOMER", logAction: "ARRIVED_AT_CUSTOMER" },
    UNLOADING_COMPLETE:    { from: ["ARRIVED_AT_CUSTOMER"],                  to: "RETURN_TO_FACTORY",   logAction: "UNLOADING_COMPLETE", photoRequired: true, alsoLog: "RETURN_TO_FACTORY" },
    RETURN_TO_FACTORY:     { from: ["UNLOADING_COMPLETE"],                   to: "RETURN_TO_FACTORY",   logAction: "RETURN_TO_FACTORY" },
    ARRIVED_AT_FACTORY_FINAL: { from: ["RETURN_TO_FACTORY", "UNLOADING_COMPLETE"], to: "TRIP_COMPLETE", logAction: "TRIP_COMPLETE" },
  };

  const transition = transitions[action];
  if (!transition) throw new ApiError(400, "Invalid action.");
  if (!transition.from.includes(trip.status)) {
    throw new ApiError(400, `Cannot perform "${action}" at status: ${trip.status}. Expected: ${transition.from.join(" / ")}`);
  }
  if (transition.photoRequired && !photo) throw new ApiError(400, "Photo is required for this action.");

  // Data to update per action
  const dataMap = {
    IN_TRANSIT:            { inTransitAt: new Date() },
    ARRIVED_AT_CUSTOMER:   { arrivedAtCustomerAt: new Date(), ...(trip.inTransitAt ? {} : { inTransitAt: new Date() }) },
    UNLOADING_COMPLETE:    { unloadingAt: new Date(), unloadingPhoto: photo, unloadingRemark: note, returnToFactoryAt: new Date() },
    RETURN_TO_FACTORY:     { returnToFactoryAt: new Date() },
    ARRIVED_AT_FACTORY_FINAL: { tripCompleteAt: new Date(), ...(trip.returnToFactoryAt ? {} : { returnToFactoryAt: new Date() }) },
  };

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        ...dataMap[action],
        status:    transition.to,
        updatedAt: new Date(),
      },
    });

    await addLog(tx, tripId, transition.logAction, driverId, note, photo);
    if (transition.alsoLog) {
      await addLog(tx, tripId, transition.alsoLog, driverId, "Departed from site, returning to factory");
    }

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  // Notifications after Gate-Out: managers see progress, driver gets the next step.
  // Fire-and-forget – each helper logs its own errors.
  const driverName = req.user.name;
  if (action === "ARRIVED_AT_CUSTOMER") {
    notifyDriverProgress(populated, "REACHED_CUSTOMER", driverName);
    notifyDriverUpdate(populated, "REACHED_CUSTOMER");
    notifyLeadership(populated, "REACHED_CUSTOMER", { actorId: req.user.id });
  } else if (action === "UNLOADING_COMPLETE") {
    notifyDriverProgress(populated, "UNLOADING_DONE", driverName);
    notifyDriverUpdate(populated, "UNLOADING_DONE");
    notifyLeadership(populated, "UNLOADING_DONE", { actorId: req.user.id });
  } else if (action === "ARRIVED_AT_FACTORY_FINAL") {
    notifyTripCompleted(populated, driverName).catch((error) =>
      console.error("Trip complete notification failed:", error?.message),
    );
    notifyDriverUpdate(populated, "TRIP_COMPLETE");
    notifyLeadership(populated, "TRIP_COMPLETE", { actorId: req.user.id });
  }

  return ApiResponse.success(res, 200, `Status updated to ${transition.to}.`, populated);
});


export const addExpense = asyncHandler(async (req, res) => {
  const driverId = req.user.id;
  const { tripId, amount, description, expenseDate, receiptPhoto } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.driverId !== driverId) throw new ApiError(403, "This trip is not yours.");
  if (["TRIP_COMPLETE", "CANCELLED"].includes(trip.status)) {
    throw new ApiError(400, "Cannot add expense to a completed/cancelled trip.");
  }

  const expense = await prisma.$transaction(async (tx) => {
    const e = await tx.tripExpense.create({
      data: {
        id: randomUUID(),
        tripId,
        addedBy:     driverId,
        amount,
        description,
        expenseDate: new Date(expenseDate),
        receiptPhoto: receiptPhoto || null,
      },
    });

    await addLog(tx, tripId, "EXPENSE_ADDED", driverId, description, receiptPhoto, {
      amount, description, expenseDate,
    });

    return e;
  });

  // ✅ Notify managers about expense
  try {
    const tripData = await prisma.trip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
    const populated = await populateTrip(tripData);
    await notifyExpenseAdded(populated, req.user.name, expense);
  } catch (error) {
    console.error("Notification error:", error);
  }

  return ApiResponse.success(res, 201, "Expense added.", expense);
});


export const getTrips = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const userRoles = req.user.roles;

  const {
    status, movementCategory, driverId, dispatchManagerId,
    companyId, customerId, startDate, endDate, dateField,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const ALLOWED_SORT = ["createdAt", "updatedAt", "tripNumber", "status", "gateInAt"];
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  const where = {};
  // Statuses a role may see at all; null = no limit. A `status` query is
  // intersected with this, so it can never widen the role's view.
  let allowedStatuses = null;

  // Role-based filtering
  if (userRoles.includes("DRIVER_TRANSPORTER")) {
    where.driverId = userId; // Driver sees only their trips
  } else if (userRoles.includes("DISPATCH")) {
    where.dispatchManagerId = userId; // Dispatch sees assigned trips
  } else if (userRoles.includes("GATE")) {
    // Gate: every trip that passed (or waits at) the gate. Post-exit statuses
    // are needed for "gate-out today" / Today's Entries. Cancelled trips hidden.
    allowedStatuses = [
      "ARRIVED_AT_FACTORY",
      "GATE_IN_COMPLETE",
      "TRIP_ASSIGNED",
      "LOADING_COMPLETE",
      "BILL_GENERATED",
      "GATE_OUT_COMPLETE",
      "IN_TRANSIT",
      "ARRIVED_AT_CUSTOMER",
      "UNLOADING_COMPLETE",
      "RETURN_TO_FACTORY",
      "TRIP_COMPLETE",
    ];
  }
  // TRANSPORT_MANAGER, ADMIN, SUPERADMIN see all

  // Apply additional filters
  // `status` supports a single value or a comma separated list (e.g. "GATE_IN_COMPLETE,TRIP_ASSIGNED")
  let statuses = status
    ? String(status).split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  if (allowedStatuses) {
    statuses = statuses.length
      ? statuses.filter((s) => allowedStatuses.includes(s))
      : allowedStatuses;
    // Asked only for statuses outside the role's view → nothing to return
    if (!statuses.length) statuses = ["__NONE__"];
  }
  if (statuses.includes("__NONE__")) {
    where.id = "__none__";
  } else if (statuses.length > 1) {
    where.status = { in: statuses };
  } else if (statuses.length === 1) {
    where.status = statuses[0];
  }
  if (movementCategory)   where.movementCategory   = movementCategory;
  if (driverId)           where.driverId           = driverId;
  if (dispatchManagerId)  where.dispatchManagerId  = dispatchManagerId;
  if (companyId)          where.companyId          = companyId;
  if (customerId)         where.customerId         = customerId;
  if (startDate || endDate) {
    // e.g. dateField=billGeneratedAt → "billed today" even if the trip has moved on
    const DATE_FIELDS = ["createdAt", "arrivedAtFactoryAt", "gateInAt", "assignedAt", "loadingAt", "billGeneratedAt", "gateOutAt", "tripCompleteAt"];
    const dateKey = DATE_FIELDS.includes(dateField) ? dateField : "createdAt";
    where[dateKey] = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate   && { lte: new Date(endDate) }),
    };
  }

  const [total, trips] = await Promise.all([
    prisma.trip.count({ where }),
    prisma.trip.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      include: TRIP_INCLUDE, // logs needed by app (LOADING_STARTED, delay ack performer)
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  // Lightweight populate (no full relation loading for list)
  const populated = await populateTrips(trips);

  return ApiResponse.success(res, 200, "Trips fetched successfully.", populated, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});


export const getTripById = asyncHandler(async (req, res) => {
  const trip = await prisma.trip.findUnique({
    where: { id: req.params.id },
    include: {
      logs:     { orderBy: { performedAt: "asc" } },
      expenses: { orderBy: { expenseDate:  "asc" } },
    },
  });
  if (!trip) throw new ApiError(404, "Trip not found.");

  // A driver may open only their own trip (same rule as the GET /trips list)
  const roles = req.user.roles || [];
  if (roles.includes("DRIVER_TRANSPORTER") && trip.driverId !== req.user.id) {
    throw new ApiError(404, "Trip not found.");
  }

  const populated = await populateTrip(trip);
  return ApiResponse.success(res, 200, "Trip fetched.", populated);
});


export const getMyActiveTrip = asyncHandler(async (req, res) => {
  const trip = await prisma.trip.findFirst({
    where: {
      driverId: req.user.id,
      status: { notIn: ["TRIP_COMPLETE", "CANCELLED"] },
    },
    include: {
      logs:     { orderBy: { performedAt: "asc" } },
      expenses: { orderBy: { expenseDate:  "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!trip) return ApiResponse.success(res, 200, "No active trip.", null);

  const populated = await populateTrip(trip);
  return ApiResponse.success(res, 200, "Active trip.", populated);
});
