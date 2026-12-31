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
  notifyReadyForExit,
  notifyInwardGateOut,
  notifyDelayAcknowledged,
  notifyExpenseAdded,
  notifyTripCompleted,
  notifyDriverUpdate,
  notifyDriverProgress,
  notifyTransportManagers,
  notifyLeadership,
  notifyReturnedToFactory,
} from "../services/tripNotification.service.js";
import { computeTripTimings } from "../utils/tripTimings.js";
import { getSlaMinutes } from "../services/slaTime.service.js";
import { cleanInvoiceList, tripInvoices, joinInvoices, normalizeInvoice, invoiceSafe, hidesInvoices } from "../utils/invoice.js";

// ── Trip with populated fields
const TRIP_INCLUDE = {
  logs:     { orderBy: { performedAt: "asc" } },
  expenses: { orderBy: { expenseDate:  "asc" } },
};

// The assigned Dispatch Manager – or the Fleet Controller, who can do any
// step for any trip (the log keeps the Fleet Controller's own name).
const canActForDispatch = (req, trip) =>
  trip.dispatchManagerId === req.user.id || (req.user.roles || []).includes("FLEET_CONTROLLER");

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

// ── Serialise trip creation per driver / vehicle.
// Two requests at the same moment (driver taps "Arrived" while the Gate does
// a direct gate-in) must never create two open trips. A transaction-scoped
// Postgres advisory lock makes the second request wait; it then re-checks and
// sees the first trip. Locks are taken in sorted order (no deadlocks) and are
// released automatically at commit / rollback.
async function lockTripKeys(tx, keys) {
  const sorted = [...new Set(keys.filter(Boolean))].sort();
  for (const key of sorted) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"trip:" + key}))`;
  }
}

const OPEN_STATUSES = ["TRIP_COMPLETE", "CANCELLED"];
// Trip still at the factory (before gate exit): a repeated "Arrived at Factory"
// from the driver just returns this trip instead of failing.
const AT_FACTORY_STATUSES = ["ARRIVED_AT_FACTORY", "GATE_IN_COMPLETE", "TRIP_ASSIGNED", "LOADING_COMPLETE", "BILL_GENERATED"];

// "Returned from TRP-xxxx" for a trip started by the return tap of the previous trip
function returnedFromOf(trip) {
  const log = (trip.logs || []).find((l) => l.action === "ARRIVED_AT_FACTORY" && l.metadata);
  if (!log) return null;
  try {
    const m = JSON.parse(log.metadata);
    if (!m?.previousTripNumber) return null;
    return {
      tripId: m.previousTripId || null,
      tripNumber: m.previousTripNumber,
      returnTotalMins: Number.isFinite(m.returnTotalMins) ? m.returnTotalMins : null,
    };
  } catch {
    return null;
  }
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
  const vendorIds   = uniq(list.map((t) => t.vendorId));

  const [users, vehicles, companies, customers, vendors] = await Promise.all([
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, userId: true, empId: true, name: true, roles: true } })
      : [],
    vehicleIds.length
      ? prisma.vehicle.findMany({ where: { id: { in: vehicleIds } }, select: { id: true, vehicleId: true, registrationNumber: true, vehicleType: true, make: true, ownershipType: true, ownerTransporter: true } })
      : [],
    companyIds.length
      ? prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, companyId: true, companyName: true } })
      : [],
    customerIds.length
      ? prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, partyCode: true, partyName: true, mobileNumber: true, distance: true, travelTime: true } })
      : [],
    vendorIds.length
      ? prisma.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true, vendorCode: true, vendorName: true, mobileNumber: true } })
      : [],
  ]);

  const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));
  const userMap = byId(users);
  const vehicleMap = byId(vehicles);
  const companyMap = byId(companies);
  const customerMap = byId(customers);
  const vendorMap = byId(vendors);

  return list.map((trip) => ({
    ...trip,
    vehicle:         vehicleMap[trip.vehicleId]       || null,
    company:         companyMap[trip.companyId]       || null,
    customer:        customerMap[trip.customerId]     || null,
    vendor:          vendorMap[trip.vendorId]         || null,
    driver:          userMap[trip.driverId]          || null,
    gateInUser:      userMap[trip.gateInBy]          || null,
    assignedByUser:  userMap[trip.assignedBy]        || null,
    dispatchManager: userMap[trip.dispatchManagerId] || null,
    loadingByUser:   userMap[trip.loadingBy]         || null,
    billGeneratedByUser: userMap[trip.billGeneratedBy] || null,
    gateOutByUser:   userMap[trip.gateOutBy]         || null,
    // Stage-wise minutes (gate wait, loading, transit, return …) + live stage
    timings:         computeTripTimings(trip),
    returnedFrom:    returnedFromOf(trip),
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

  const result = await prisma.$transaction(async (tx) => {
    await lockTripKeys(tx, [`driver:${driverId}`, `vehicle:${vehicleId}`]);

    // Checked inside the lock, so a Gate direct gate-in at the same moment is seen
    const [driverTrip, vehicleTrip] = await Promise.all([
      tx.trip.findFirst({
        where: { driverId, status: { notIn: OPEN_STATUSES } },
        orderBy: { createdAt: "desc" },
      }),
      tx.trip.findFirst({
        where: { vehicleId, status: { notIn: OPEN_STATUSES } },
        select: { id: true, tripNumber: true, status: true, driverId: true },
      }),
    ]);

    if (driverTrip) {
      // Gate already created this trip (direct gate-in) or the driver tapped
      // twice: show the trip that exists, never a second one.
      if (AT_FACTORY_STATUSES.includes(driverTrip.status)) return { existing: driverTrip };
      throw new ApiError(409, `You have an active trip: ${driverTrip.tripNumber}. Complete it before starting a new one.`);
    }
    if (vehicleTrip) {
      throw new ApiError(409, `Vehicle ${vehicle.registrationNumber} already has an open trip: ${vehicleTrip.tripNumber} (${vehicleTrip.status}).`);
    }

    const tripNumber = await nextTripNumber(tx);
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

    return { created: t };
  });

  if (result.existing) {
    const populated = await populateTripById(result.existing.id);
    const msg = result.existing.status === "ARRIVED_AT_FACTORY"
      ? `Trip ${result.existing.tripNumber} already started. Waiting for Gate-In.`
      : `Gate-In already done by Gate for trip ${result.existing.tripNumber}.`;
    return ApiResponse.success(res, 200, msg, populated);
  }

  const trip = result.created;
  const populated = await populateTripById(trip.id);

  // ✅ Send notifications to GATE users
  try {
    await notifyArrivedAtFactory(populated, req.user.name);
    notifyLeadership(populated, "ARRIVED_AT_FACTORY", { actorId: req.user.id });
  } catch (error) {
    console.error("Notification error:", error);
    // Don't block the response if notification fails
  }

  return ApiResponse.success(res, 201, `Trip ${trip.tripNumber} started. Waiting for Gate-In.`, populated);
});


export const gateIn = asyncHandler(async (req, res) => {
  const gateUserId = req.user.id;
  const { tripId, companyId, customerId, vendorId, movementCategory, gateInPhoto, note } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.status !== "ARRIVED_AT_FACTORY") {
    throw new ApiError(400, `Cannot Gate-In. Current status: ${trip.status}`);
  }

  // Outward: copy the customer's distance onto the trip
  const gateCustomer =
    movementCategory !== "INLOADING" && customerId
      ? await prisma.customer.findUnique({ where: { id: customerId }, select: { distance: true, travelTime: true, shippingAddress: true, billingAddress: true, city: true } })
      : null;

  const updated = await prisma.$transaction(async (tx) => {
    const updateData = {
      companyId,
      movementCategory,
      gateInBy:    gateUserId,
      gateInAt:    new Date(),
      gateInPhoto,
      status:      "GATE_IN_COMPLETE",
      updatedAt:   new Date(),
    };

    // For INLOADING (inward), use vendorId; for OUTLOADING, use customerId
    if (movementCategory === "INLOADING") {
      updateData.vendorId = vendorId;
      updateData.customerId = null;
      updateData.distance = null;
      updateData.travelTime = null;
    } else {
      updateData.customerId = customerId;
      updateData.vendorId = null;
      updateData.distance = gateCustomer?.distance || null;
      updateData.travelTime = gateCustomer?.travelTime || null;
      const addr = gateCustomer?.shippingAddress || gateCustomer?.billingAddress || gateCustomer?.city;
      if (addr) updateData.deliveryLocation = addr;
    }

    // Only if still waiting: two Gate users tapping together cannot both apply
    const moved = await tx.trip.updateMany({
      where: { id: tripId, status: "ARRIVED_AT_FACTORY" },
      data: updateData,
    });
    if (!moved.count) throw new ApiError(409, "Gate-In was already done for this trip. Refresh the list.");
    const t = await tx.trip.findUnique({ where: { id: tripId } });

    await addLog(tx, tripId, "GATE_IN", gateUserId, note, gateInPhoto, {
      companyId, customerId, vendorId, movementCategory,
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

// Trip whose vehicle is on the way back from the customer
const RETURNING_STATUSES = ["UNLOADING_COMPLETE", "RETURN_TO_FACTORY"];
const TRIP_CLOSE_SELECT = {
  id: true, tripNumber: true, status: true, unloadingAt: true,
  returnToFactoryAt: true, arrivedAtFactoryAt: true,
};
const uniqTrips = (list) => {
  const seen = new Set();
  return list.filter((t) => t && !seen.has(t.id) && seen.add(t.id));
};

// Close a returning trip because the vehicle is back at the gate
async function closeReturnedTrip(tx, open, gateUserId, now) {
  const timings = computeTripTimings({ ...open, tripCompleteAt: now, returnToFactoryAt: open.returnToFactoryAt || now, status: "TRIP_COMPLETE" });
  await tx.trip.update({
    where: { id: open.id },
    data: {
      status: "TRIP_COMPLETE",
      tripCompleteAt: now,
      ...(open.returnToFactoryAt ? {} : { returnToFactoryAt: now }),
      updatedAt: now,
    },
  });
  await addLog(tx, open.id, "TRIP_COMPLETE", gateUserId, "Vehicle back at factory – closed at Gate-In", null, {
    source: "GATE",
    returnTotalMins: timings?.returnTotalMins ?? null,
    totalMins: timings?.totalMins ?? null,
  });
  return { id: open.id, tripNumber: open.tripNumber, returnTotalMins: timings?.returnTotalMins ?? null };
}

// Gate: direct gate-in of a registered vehicle. Creates the trip and completes
// gate-in in one step (logs ARRIVED_AT_FACTORY + GATE_IN).
export const gateEntry = asyncHandler(async (req, res) => {
  const gateUserId = req.user.id;
  const { vehicleId, driverId, companyId, customerId, vendorId, movementCategory, gateInPhoto, note } = req.body;

  // Validate that either customerId OR vendorId is provided based on movementCategory
  if (movementCategory === "INLOADING" && !vendorId) {
    throw new ApiError(400, "vendorId is required for INLOADING movement.");
  }
  // OUTLOADING: customer is optional here – the Dispatch Manager chooses it

  const [vehicle, driver, company, customer, vendor] = await Promise.all([
    prisma.vehicle.findUnique({ where: { id: vehicleId } }),
    prisma.user.findUnique({ where: { id: driverId }, select: { id: true, roles: true, status: true } }),
    prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }),
    customerId ? prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, distance: true, travelTime: true, shippingAddress: true, billingAddress: true, city: true } }) : null,
    vendorId ? prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true } }) : null,
  ]);
  if (!vehicle || vehicle.isDeleted) throw new ApiError(404, "Vehicle not found.");
  if (vehicle.operationalStatus !== "ACTIVE") throw new ApiError(400, "Vehicle is not active.");
  // Inside as a visitor → its visitor exit must be done before a loading / unloading trip
  const visitInside = await prisma.gateVisit.findFirst({
    where: { status: "INSIDE", vehicleRegNo: vehicle.registrationNumber.toUpperCase().replace(/[^A-Z0-9]/g, "") },
    select: { visitNumber: true },
  });
  if (visitInside) {
    throw new ApiError(409, `${vehicle.registrationNumber} is inside as a visitor (${visitInside.visitNumber}). Do its visitor exit first.`);
  }
  if (!driver || !driver.roles?.includes("DRIVER_TRANSPORTER")) throw new ApiError(404, "Driver not found.");
  if (driver.status !== "ACTIVE") throw new ApiError(400, "Driver is not active.");
  if (!company) throw new ApiError(404, "Company not found.");
  if (customerId && !customer) throw new ApiError(404, "Customer not found.");
  if (vendorId && !vendor) throw new ApiError(404, "Vendor not found.");

  const now = new Date();
  const closedReturns = [];

  const trip = await prisma.$transaction(async (tx) => {
    // Same lock as the driver's "Arrived at Factory": only one open trip ever
    await lockTripKeys(tx, [`driver:${driverId}`, `vehicle:${vehicleId}`]);
    let [vehicleTrip, driverTrip] = await Promise.all([
      tx.trip.findFirst({ where: { vehicleId, status: OPEN_TRIP }, select: TRIP_CLOSE_SELECT }),
      tx.trip.findFirst({ where: { driverId, status: OPEN_TRIP }, select: TRIP_CLOSE_SELECT }),
    ]);

    // Vehicle is back from a delivery but the driver never tapped "Returned to
    // Factory": this gate-in confirms the return, so close that trip first.
    for (const open of uniqTrips([vehicleTrip, driverTrip])) {
      if (!RETURNING_STATUSES.includes(open.status)) continue;
      const closed = await closeReturnedTrip(tx, open, gateUserId, now);
      closedReturns.push(closed);
      if (vehicleTrip?.id === open.id) vehicleTrip = null;
      if (driverTrip?.id === open.id) driverTrip = null;
    }

    if (vehicleTrip) {
      throw new ApiError(
        409,
        vehicleTrip.status === "ARRIVED_AT_FACTORY"
          ? `Driver already tapped "Arrived at Factory" (${vehicleTrip.tripNumber}). Do Gate-In from the Arrived list.`
          : `Vehicle already has an open trip: ${vehicleTrip.tripNumber} (${vehicleTrip.status}).`,
      );
    }
    if (driverTrip) {
      throw new ApiError(
        409,
        driverTrip.status === "ARRIVED_AT_FACTORY"
          ? `Driver already tapped "Arrived at Factory" (${driverTrip.tripNumber}). Do Gate-In from the Arrived list.`
          : `Driver already has an open trip: ${driverTrip.tripNumber}.`,
      );
    }
    const tripNumber = await nextTripNumber(tx);

    const createData = {
      id: randomUUID(),
      tripNumber,
      vehicleId,
      driverId,
      vehicleRegNo:       vehicle.registrationNumber,
      arrivedAtFactoryAt: now,
      companyId,
      movementCategory,
      gateInBy:           gateUserId,
      gateInAt:           now,
      gateInPhoto,
      status:             "GATE_IN_COMPLETE",
      createdBy:          gateUserId,
      updatedAt:          now,
    };

    // For INLOADING (inward), use vendorId; for OUTLOADING, use customerId
    if (movementCategory === "INLOADING") {
      createData.vendorId = vendorId;
      createData.customerId = null;
    } else {
      createData.customerId = customerId;
      createData.vendorId = null;
      createData.distance = customer?.distance || null;
      createData.travelTime = customer?.travelTime || null;
      // Private vehicle: customer chosen at the gate → its address is the delivery location
      const addr = customer?.shippingAddress || customer?.billingAddress || customer?.city;
      if (addr) createData.deliveryLocation = addr;
    }

    const t = await tx.trip.create({
      data: createData,
    });
    // Private vehicle: remember the customer / supplier the gate chose (pre-selected next time)
    if (String(vehicle.ownershipType || "").toLowerCase() === "private") {
      const remember = {};
      if (createData.customerId && vehicle.customerId !== createData.customerId) remember.customerId = createData.customerId;
      if (createData.vendorId && vehicle.vendorId !== createData.vendorId) remember.vendorId = createData.vendorId;
      if (Object.keys(remember).length) await tx.vehicle.update({ where: { id: vehicle.id }, data: { ...remember, updatedBy: req.user.id } });
    }
    const prev = closedReturns[0];
    await addLog(tx, t.id, "ARRIVED_AT_FACTORY", gateUserId, "Registered vehicle entered at gate", gateInPhoto, {
      vehicleRegNo: vehicle.registrationNumber,
      source: "GATE",
      ...(prev
        ? { previousTripId: prev.id, previousTripNumber: prev.tripNumber, returnTotalMins: prev.returnTotalMins }
        : {}),
    });
    await addLog(tx, t.id, "GATE_IN", gateUserId, note, gateInPhoto, { companyId, customerId, vendorId, movementCategory });
    return t;
  });

  // Returns closed by this gate-in: driver / managers / leadership see it
  for (const closed of closedReturns) {
    const done = await populateTripById(closed.id);
    notifyDriverUpdate(done, "TRIP_COMPLETE", req.user.name);
    notifyLeadership(done, "TRIP_COMPLETE", { actorName: req.user.name, actorId: req.user.id });
    notifyTripCompleted(done, done?.driver?.name || "Driver").catch((error) =>
      console.error("Trip complete notification failed:", error?.message),
    );
  }

  const populated = await populateTripById(trip.id);
  // Same as gate-in: Transport Managers assign it next
  notifyGateInComplete(populated, req.user.name).catch((error) =>
    console.error("Notification error:", error),
  );
  notifyDriverUpdate(populated, "GATE_IN", req.user.name);
  notifyLeadership(populated, "GATE_IN", { actorName: req.user.name, actorId: req.user.id });
  return ApiResponse.success(res, 201, `Gate-In complete. Trip ${trip.tripNumber} created.`, populated);
});



export const acknowledgeDelay = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, delayReason, expectedBy } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  // TM: GATE_IN_COMPLETE · Dispatch: TRIP_ASSIGNED · Accounts: LOADING_COMPLETE
  if (!["GATE_IN_COMPLETE", "TRIP_ASSIGNED", "LOADING_COMPLETE"].includes(trip.status)) {
    throw new ApiError(400, `Cannot acknowledge delay at status: ${trip.status}`);
  }
  // Expected time (Dispatch): not in the past, at most 7 days ahead
  if (expectedBy) {
    const t = new Date(expectedBy).getTime();
    if (t < Date.now() - 2 * 60 * 1000) throw new ApiError(422, "Expected time cannot be in the past.");
    if (t > Date.now() + 7 * 24 * 60 * 60 * 1000) throw new ApiError(422, "Expected time must be within 7 days.");
  }
  // Text for notifications: reason + "expected by …" (India time)
  const expectedText = expectedBy
    ? new Date(expectedBy).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
      })
    : "";
  const reasonText = expectedText ? `${delayReason} (expected by ${expectedText})` : delayReason;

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
    await addLog(
      tx, tripId, "ACKNOWLEDGE_DELAY", userId, delayReason, null,
      expectedBy ? { expectedBy: new Date(expectedBy).toISOString(), status: trip.status } : null,
    );
  });

  // ✅ Notify managers about delay
  try {
    const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
    const populated = await populateTrip(trip);
    await notifyDelayAcknowledged(populated, req.user.name, reasonText);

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
      reason: reasonText,
    });
    notifyDriverUpdate(populated, "DELAY_NOTED", req.user.name, {
      role,
      roleHi,
      reason: reasonText,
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
  let newCustomer = null;
  if (customerId) {
    newCustomer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!newCustomer) throw new ApiError(404, "Customer not found.");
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
        ...(customerId
          ? { customerId, distance: newCustomer?.distance || null, travelTime: newCustomer?.travelTime || null }
          : {}),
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


// Loading start of the current assignment (a reverted start is deleted, see revertStartLoading)
const activeStartLog = (tx, trip) =>
  tx.tripLog.findFirst({
    where: { tripId: trip.id, action: "LOADING_STARTED", ...(trip.assignedAt ? { performedAt: { gte: trip.assignedAt } } : {}) },
    orderBy: { performedAt: "desc" },
  });

// Dispatch stage is late (assigned more than the Loading SLA ago) and its delay is not acknowledged yet
export const loadingDelayPending = async (trip, now = Date.now()) => {
  if (!trip.assignedAt) return null;
  const { loading: limit } = await getSlaMinutes();
  const mins = Math.floor((now - new Date(trip.assignedAt).getTime()) / 60000);
  if (mins <= limit) return null;
  const ack = await prisma.tripLog.findFirst({
    where: { tripId: trip.id, action: "ACKNOWLEDGE_DELAY", performedAt: { gte: trip.assignedAt } },
    select: { id: true },
  });
  return ack ? null : { mins, limit };
};

export const startLoading = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (!canActForDispatch(req, trip)) throw new ApiError(403, "This trip is not assigned to you.");
  if (trip.status !== "TRIP_ASSIGNED") throw new ApiError(400, `Cannot start loading at status: ${trip.status}`);

  // Inward vehicles are unloaded at the factory – same step, other name
  const isInward = trip.movementCategory === "INLOADING";
  const word = isInward ? "Unloading" : "Loading";

  // Late: first say why (Acknowledge Delay), then start – the reason goes to the reports
  const pending = await loadingDelayPending(trip);
  if (pending) {
    throw new ApiError(
      422,
      `${word} is late (${pending.mins} min, limit ${pending.limit} min). Acknowledge the delay first, then start ${word.toLowerCase()}.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"trip:" + tripId}))`;
    // Two taps / two phones: only one start
    if (await activeStartLog(tx, trip)) throw new ApiError(409, `${word} has already started.`);
    await tx.trip.update({ where: { id: tripId }, data: { updatedAt: new Date() } });
    await addLog(
      tx,
      tripId,
      "LOADING_STARTED",
      userId,
      isInward ? "Unloading started" : "Loading started",
      null,
      { movementCategory: trip.movementCategory },
    );
  });

  notifyDriverUpdate(trip, "LOADING_STARTED", req.user.name);
  notifyTransportManagers(trip, "LOADING_STARTED", req.user.name);
  return ApiResponse.success(
    res,
    200,
    isInward ? "Unloading started." : "Loading started.",
    null,
  );
});

/* Start Loading tapped by mistake → back to "Waiting". The start log is
 * removed (so every screen treats the trip as not started) and a CANCELLED
 * log (type UNDO, step LOADING_START) keeps who / when / why for the reports. */
export const revertStartLoading = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, reason } = req.body;
  const isAdmin = (req.user.roles || []).some((r) => ["SUPERADMIN", "ADMIN"].includes(r));

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (!isAdmin && !canActForDispatch(req, trip)) throw new ApiError(403, "This trip is not assigned to you.");
  const word = trip.movementCategory === "INLOADING" ? "Unloading" : "Loading";
  if (trip.status !== "TRIP_ASSIGNED") {
    throw new ApiError(409, `${word} can no longer be reverted (trip is now ${trip.status.replace(/_/g, " ").toLowerCase()}).`);
  }

  const startLog = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"trip:" + tripId}))`;
    const fresh = await tx.trip.findUnique({ where: { id: tripId }, select: { status: true } });
    if (fresh?.status !== "TRIP_ASSIGNED") throw new ApiError(409, `${word} can no longer be reverted.`);
    const log = await activeStartLog(tx, trip);
    if (!log) throw new ApiError(409, `${word} has not started.`);
    await tx.tripLog.deleteMany({
      where: { tripId, action: "LOADING_STARTED", ...(trip.assignedAt ? { performedAt: { gte: trip.assignedAt } } : {}) },
    });
    await tx.trip.update({ where: { id: tripId }, data: { updatedAt: new Date() } });
    // Same log shape as the step corrections (CANCELLED + type UNDO): no new enum value
    await addLog(tx, tripId, "CANCELLED", userId, reason, null, {
      type: "UNDO",
      step: "LOADING_START",
      fromStatus: "TRIP_ASSIGNED",
      toStatus: "TRIP_ASSIGNED",
      startedAt: log.performedAt.toISOString(),
      startedBy: log.performedBy || null,
      movementCategory: trip.movementCategory,
    });
    return log;
  });

  notifyTransportManagers({ ...trip, _reason: reason }, "LOADING_START_REVERTED", req.user.name);
  return ApiResponse.success(res, 200, `${word} start reverted. The vehicle is back in Waiting.`, {
    startedAt: startLog.performedAt,
  });
});


export const updateDispatchDetails = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, customerId, materialDescription, quantity, unit, remark } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (!canActForDispatch(req, trip)) throw new ApiError(403, "This trip is not assigned to you.");
  if (trip.status !== "TRIP_ASSIGNED") throw new ApiError(400, `Cannot edit details at status: ${trip.status}`);

  const changes = {};
  const before = {};

  // Customer (outward only). The Dispatch Manager chooses it; for a Private
  // vehicle an already chosen customer can only be changed with a remark.
  let customer = null;
  if (customerId !== undefined && customerId !== trip.customerId) {
    if (trip.movementCategory === "INLOADING") throw new ApiError(400, "Inward trips have a supplier, not a customer.");
    customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, partyName: true, shippingAddress: true, billingAddress: true, city: true, distance: true, travelTime: true, isDeleted: true },
    });
    if (!customer || customer.isDeleted) throw new ApiError(404, "Customer not found.");
    if (trip.customerId) {
      const vehicle = trip.vehicleId
        ? await prisma.vehicle.findUnique({ where: { id: trip.vehicleId }, select: { ownershipType: true } })
        : null;
      const isPrivate = String(vehicle?.ownershipType || "").toLowerCase() === "private";
      if (isPrivate && !(remark && remark.trim().length >= 5)) {
        throw new ApiError(422, "Private vehicle: give a remark (why the customer is changed) to change the customer.");
      }
    }
    before.customerId = trip.customerId;
    changes.customerId = customer.id;
    changes.distance = customer.distance || null;
    changes.travelTime = customer.travelTime || null;
    const addr = customer.shippingAddress || customer.billingAddress || customer.city;
    if (addr) changes.deliveryLocation = addr;
  }
  if (materialDescription !== undefined) { before.materialDescription = trip.materialDescription; changes.materialDescription = materialDescription; }
  if (quantity !== undefined)            { before.quantity = trip.quantity; changes.quantity = quantity; }
  if (unit !== undefined)                { before.unit = trip.unit; changes.unit = unit; }
  if (!Object.keys(changes).length) throw new ApiError(400, "Nothing changed.");

  const updated = await prisma.$transaction(async (tx) => {
    // Re-check inside the transaction: the trip must still be waiting for loading
    const moved = await tx.trip.updateMany({
      where: { id: tripId, status: "TRIP_ASSIGNED" },
      data: { ...changes, updatedAt: new Date() },
    });
    if (!moved.count) throw new ApiError(409, "Trip already moved on. Refresh the list.");
    const t = await tx.trip.findUnique({ where: { id: tripId } });
    // TripLogAction enum has no separate value (avoids a DB schema change) → TRIP_ASSIGNED + metadata.type
    await addLog(
      tx,
      tripId,
      "TRIP_ASSIGNED",
      userId,
      remark || (customer ? `Customer ${before.customerId ? "changed to" : "set to"} ${customer.partyName}` : "Details updated by Dispatch Manager"),
      null,
      {
        type: customer ? (before.customerId ? "CUSTOMER_CHANGED" : "CUSTOMER_SET") : "DISPATCH_EDIT",
        before,
        after: changes,
        ...(customer ? { customerName: customer.partyName } : {}),
      },
    );
    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });
  notifyDriverUpdate(populated, "DETAILS_UPDATED", req.user.name);
  notifyTransportManagers(populated, "DETAILS_UPDATED", req.user.name);
  return ApiResponse.success(res, 200, customer ? `Customer saved: ${customer.partyName}.` : "Details updated.", populated);
});


export const loadingComplete = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, actualMaterial, actualQuantity, unit, loadingPhoto, loadingPhotos, loadingRemark } = req.body;
  // 1–5 photos (new app) or the single photo (older app)
  const photos = [...new Set((loadingPhotos?.length ? loadingPhotos : [loadingPhoto]).filter(Boolean))];

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (!canActForDispatch(req, trip)) throw new ApiError(403, "This trip is not assigned to you.");
  if (trip.status !== "TRIP_ASSIGNED") throw new ApiError(400, `Cannot complete loading at status: ${trip.status}`);
  if (trip.movementCategory !== "INLOADING" && !trip.customerId) {
    throw new ApiError(422, "Select the customer before completing loading.");
  }
  if (!photos.length) throw new ApiError(422, "Upload at least one loading photo.");
  if (photos.length > 5) throw new ApiError(422, "Up to 5 loading photos.");

  // Inward = material comes IN and is unloaded at the factory. After this the
  // vehicle goes straight to gate exit: no bill, no customer journey.
  const isInward = trip.movementCategory === "INLOADING";

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        ...(actualMaterial ? { actualMaterial } : {}),
        ...(actualQuantity ? { actualQuantity } : {}),
        ...(unit ? { unit } : {}),
        loadingPhoto:  photos[0],
        loadingPhotos: photos,
        loadingRemark,
        loadingBy:  userId,
        loadingAt:  new Date(),
        // BILL_GENERATED = "ready for gate exit" for inward (kept as is so
        // the Gate screens need no new status)
        status:     isInward ? "BILL_GENERATED" : "LOADING_COMPLETE",
        updatedAt:  new Date(),
      },
    });

    await addLog(
      tx,
      tripId,
      "LOADING_COMPLETE",
      userId,
      isInward
        ? `Unloading complete${loadingRemark ? ` – ${loadingRemark}` : ""}`
        : loadingRemark,
      photos[0],
      { actualMaterial, actualQuantity, unit, movementCategory: trip.movementCategory, photoCount: photos.length },
    );

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  if (isInward) {
    // Gate exits the vehicle next; Accounts is not involved.
    try {
      await notifyReadyForExit(populated, req.user.name);
    } catch (error) {
      console.error("Notification error:", error);
    }
    notifyDriverUpdate(populated, "READY_FOR_EXIT", req.user.name);
    notifyTransportManagers(populated, "UNLOADING_COMPLETE", req.user.name);
    notifyLeadership(populated, "UNLOADING_COMPLETE", { actorName: req.user.name, actorId: req.user.id });

    return ApiResponse.success(res, 200, "Unloading complete. Ready for Gate exit.", populated);
  }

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
  const { tripId, billNumbers, billNumber, billPhoto, billRemark } = req.body;
  const invoices = cleanInvoiceList(billNumbers?.length ? billNumbers : [billNumber]);
  if (!invoices.length) throw new ApiError(422, "Enter at least one invoice number.");

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  
  // OUTLOADING: LOADING_COMPLETE → BILL_GENERATED (or re-record while still at the gate)
  // Inward: the vehicle is already "ready for exit" (or exited) without a bill.
  // Accounts records the supplier invoice afterwards; the status is not changed.
  const isInward = trip.movementCategory === "INLOADING";
  const allowedStatuses = isInward
    ? ["BILL_GENERATED", "TRIP_COMPLETE"]
    : ["LOADING_COMPLETE", "BILL_GENERATED"];
  if (!allowedStatuses.includes(trip.status)) {
    throw new ApiError(
      400, 
      `Trip not ready for invoice. Current status: ${trip.status} (must be ${allowedStatuses.join(' or ')})`
    );
  }

  // An invoice number belongs to one trip only
  const existing = await prisma.trip.findFirst({
    where: { id: { not: tripId }, billNumbers: { hasSome: invoices } },
    select: { billNumbers: true, tripNumber: true },
  });
  if (existing) {
    const dup = invoices.find((n) => existing.billNumbers.includes(n));
    throw new ApiError(409, `Invoice ${dup} is already on trip ${existing.tripNumber}.`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        billNumber:  joinInvoices(invoices), // old column: all invoices as text (older screens / reports)
        billNumbers: invoices,
        ...(billPhoto ? { billPhoto } : {}),
        billRemark,
        billGeneratedBy: userId,
        billGeneratedAt: new Date(),
        ...(isInward ? {} : { status: "BILL_GENERATED" }),
        updatedAt:       new Date(),
      },
    });

    await addLog(tx, tripId, "BILL_GENERATED", userId, billRemark, billPhoto || null, { billNumbers: invoices });

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  if (isInward) {
    // Vehicle was already sent to the gate after unloading: no Gate / driver alert
    notifyTransportManagers(populated, "INWARD_INVOICE", req.user.name);
    return ApiResponse.success(res, 200, `${invoices.length > 1 ? `${invoices.length} invoices` : "Invoice"} recorded for inward trip.`, populated);
  }

  // ✅ Notify GATE users
  try {
    await notifyBillGenerated(populated, req.user.name);
  } catch (error) {
    console.error("Notification error:", error);
  }
  notifyDriverUpdate(populated, "BILL_GENERATED", req.user.name);
  notifyTransportManagers(populated, "BILL_GENERATED", req.user.name);
  notifyLeadership(populated, "BILL_GENERATED", { actorName: req.user.name, actorId: req.user.id });

  return ApiResponse.success(res, 200, `${invoices.length > 1 ? `${invoices.length} invoices` : "Invoice"} recorded. Ready for Gate-Out.`, populated);
});


export const gateOut = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, note, invoiceNumbers } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.status !== "BILL_GENERATED") throw new ApiError(400, `Cannot Gate-Out. Bill must be generated first. Status: ${trip.status}`);

  // Inward: the vehicle was unloaded at the factory, so gate exit ends the
  // trip – there is no customer journey.
  const isInward = trip.movementCategory === "INLOADING";

  // Outward: the gate types every invoice number from the driver's papers.
  // They must match the invoices Accounts recorded (the gate never sees them).
  const invoices = tripInvoices(trip);
  if (!isInward && invoices.length) {
    const typed = cleanInvoiceList(invoiceNumbers || []);
    const wrong = typed.filter((n) => !invoices.includes(n));
    if (wrong.length) {
      throw new ApiError(422, `Invoice galat hai: ${wrong.join(", ")} · This invoice is not on this trip.`);
    }
    if (typed.length < invoices.length) {
      throw new ApiError(
        422,
        `Enter all ${invoices.length} invoice number${invoices.length > 1 ? "s" : ""} (${typed.length} entered) · सभी इनवॉइस नंबर डालें।`,
      );
    }
  }

  // Gate exit starts the customer trip (outward): no separate "Start Transit".
  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: isInward
        ? {
            gateOutBy:    userId,
            gateOutAt:    now,
            tripCompleteAt: now,
            status:       "TRIP_COMPLETE",
            updatedAt:    now,
          }
        : {
            gateOutBy:   userId,
            gateOutAt:   now,
            inTransitAt: now,
            status:      "IN_TRANSIT",
            updatedAt:   now,
          },
    });

    await addLog(
      tx, tripId, "GATE_OUT", userId,
      note || (isInward ? "Gate-Out: inward vehicle" : `Gate-Out: ${invoices.length} invoice${invoices.length === 1 ? "" : "s"} verified`),
    );
    if (isInward) {
      await addLog(tx, tripId, "TRIP_COMPLETE", userId, "Inward trip completed at gate exit");
    } else {
      await addLog(tx, tripId, "IN_TRANSIT", userId, "Trip to customer started at gate exit");
    }

    return t;
  });

  const populated = await populateTrip({ ...updated, logs: [], expenses: [] });

  // ✅ Notify driver and transport managers
  try {
    if (isInward) {
      await notifyInwardGateOut(populated, req.user.name);
    } else {
      await notifyGateOutComplete(populated, req.user.name);
    }
    notifyLeadership(populated, "GATE_OUT", { actorName: req.user.name, actorId: req.user.id });
  } catch (error) {
    console.error("Notification error:", error);
  }

  return ApiResponse.success(
    res,
    200,
    isInward
      ? "Gate-Out complete. Inward trip closed."
      : "Gate-Out complete. Driver is now In Transit.",
    invoiceSafe(populated, req.user.roles || []),
  );
});

/**
 * Gate Man: check one typed invoice number while typing (exit screen).
 * Says only "matches / does not match" and how many invoices the trip has –
 * the real numbers are never sent to the gate.
 */
export const verifyInvoice = asyncHandler(async (req, res) => {
  const { tripId, invoiceNumber } = req.body;
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { id: true, status: true, movementCategory: true, billNumber: true, billNumbers: true },
  });
  if (!trip) throw new ApiError(404, "Trip not found.");
  const invoices = tripInvoices(trip);
  const match = invoices.includes(normalizeInvoice(invoiceNumber));
  return ApiResponse.success(
    res,
    200,
    match ? "Invoice matches." : "Invoice galat hai · This invoice is not on this trip.",
    { match, total: invoices.length },
  );
});


export const updateDriverStatus = asyncHandler(async (req, res) => {
  const driverId = req.user.id;
  const { tripId, action, photo, note, startNextTrip } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  if (trip.driverId !== driverId) throw new ApiError(403, "This trip is not yours.");

  // Status transition map. Gate-out already sets IN_TRANSIT. Unloading stays
  // at UNLOADING_COMPLETE so the driver gets a "Start Return to Factory"
  // button; tapping it records RETURN_TO_FACTORY, and the final "Arrived at
  // Factory" tap closes the trip. `from` also lists in-between statuses so
  // trips created before this change can still move on.
  const transitions = {
    IN_TRANSIT:            { from: ["GATE_OUT_COMPLETE"],                    to: "IN_TRANSIT",          logAction: "IN_TRANSIT" },
    ARRIVED_AT_CUSTOMER:   { from: ["IN_TRANSIT", "GATE_OUT_COMPLETE"],      to: "ARRIVED_AT_CUSTOMER", logAction: "ARRIVED_AT_CUSTOMER" },
    UNLOADING_COMPLETE:    { from: ["ARRIVED_AT_CUSTOMER"],                  to: "UNLOADING_COMPLETE",  logAction: "UNLOADING_COMPLETE", photoRequired: true },
    RETURN_TO_FACTORY:     { from: ["UNLOADING_COMPLETE", "RETURN_TO_FACTORY"], to: "RETURN_TO_FACTORY", logAction: "RETURN_TO_FACTORY" },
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
    UNLOADING_COMPLETE:    { unloadingAt: new Date(), unloadingPhoto: photo, unloadingRemark: note },
    RETURN_TO_FACTORY:     { returnToFactoryAt: new Date() },
    ARRIVED_AT_FACTORY_FINAL: { tripCompleteAt: new Date(), ...(trip.returnToFactoryAt ? {} : { returnToFactoryAt: new Date() }) },
  };

  // "Returned to factory" can also be the NEXT trip's "Arrived at factory":
  // same tap ends this trip and starts a new one (same vehicle) at the gate.
  const startNext = action === "ARRIVED_AT_FACTORY_FINAL" && startNextTrip === true;
  if (startNext && !photo) throw new ApiError(400, "Factory arrival photo is required to start the next trip.");
  let nextTripId = null;

  // Return timing (starts at unloading) – kept on the TRIP_COMPLETE log too
  const finalTimings = action === "ARRIVED_AT_FACTORY_FINAL"
    ? computeTripTimings({ ...trip, ...dataMap[action], status: "TRIP_COMPLETE" })
    : null;

  const updated = await prisma.$transaction(async (tx) => {
    if (startNext) {
      await lockTripKeys(tx, [`driver:${driverId}`, `vehicle:${trip.vehicleId}`]);
      const otherOpen = await tx.trip.findFirst({
        where: {
          id: { not: tripId },
          status: { notIn: ["TRIP_COMPLETE", "CANCELLED"] },
          OR: [{ driverId }, { vehicleId: trip.vehicleId }],
        },
        select: { tripNumber: true },
      });
      if (otherOpen) throw new ApiError(409, `Another open trip exists: ${otherOpen.tripNumber}.`);
    }

    // Status re-checked inside the transaction: a double tap cannot apply twice
    const fresh = await tx.trip.findUnique({ where: { id: tripId }, select: { status: true } });
    if (!transition.from.includes(fresh?.status)) {
      throw new ApiError(409, `Trip already moved on (status: ${fresh?.status}). Refresh the screen.`);
    }

    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        ...dataMap[action],
        status:    transition.to,
        updatedAt: new Date(),
      },
    });

    await addLog(
      tx, tripId, transition.logAction, driverId, note, photo,
      finalTimings
        ? {
            returnTotalMins: finalTimings.returnTotalMins,
            returnStartDelayMins: finalTimings.returnStartDelayMins,
            returnTravelMins: finalTimings.returnTravelMins,
            totalMins: finalTimings.totalMins,
          }
        : null,
    );
    if (transition.alsoLog) {
      await addLog(tx, tripId, transition.alsoLog, driverId, "Departed from site, returning to factory");
    }

    if (startNext) {
      const now = new Date();
      const next = await tx.trip.create({
        data: {
          id: randomUUID(),
          tripNumber:            await nextTripNumber(tx),
          vehicleId:             trip.vehicleId,
          driverId,
          vehicleRegNo:          trip.vehicleRegNo,
          arrivedAtFactoryAt:    now,
          arrivedAtFactoryPhoto: photo,
          status:                "ARRIVED_AT_FACTORY",
          createdBy:             driverId,
          updatedAt:             now,
        },
      });
      await addLog(tx, next.id, "ARRIVED_AT_FACTORY", driverId, `Returned from ${trip.tripNumber} – next trip`, photo, {
        vehicleRegNo: trip.vehicleRegNo,
        previousTripId: trip.id,
        previousTripNumber: trip.tripNumber,
        returnTotalMins: finalTimings?.returnTotalMins ?? null,
      });
      nextTripId = next.id;
    }

    return t;
  });

  // Full trip (logs + expenses) so the driver app never shows empty lists
  const populated = await populateTripById(tripId);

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
  } else if (action === "RETURN_TO_FACTORY") {
    notifyDriverProgress(populated, "RETURN_STARTED", driverName);
    notifyDriverUpdate(populated, "RETURN_STARTED");
    notifyLeadership(populated, "RETURN_STARTED", { actorId: req.user.id });
  } else if (action === "ARRIVED_AT_FACTORY_FINAL") {
    notifyTripCompleted(populated, driverName).catch((error) =>
      console.error("Trip complete notification failed:", error?.message),
    );
    notifyDriverUpdate(populated, "TRIP_COMPLETE");
    notifyLeadership(populated, "TRIP_COMPLETE", { actorId: req.user.id });
  }

  // Next trip started at the same time → Gate gets ONE "returned, waiting for
  // Gate-In" alert (with the return time); Admin / Director see the arrival.
  if (nextTripId) {
    const nextTrip = await populateTripById(nextTripId);
    notifyReturnedToFactory(populated, driverName, { nextTrip, timings: finalTimings });
    notifyLeadership(nextTrip, "ARRIVED_AT_FACTORY", { actorId: req.user.id });
    return ApiResponse.success(
      res,
      200,
      `Trip ${trip.tripNumber} completed. New trip ${nextTrip.tripNumber} started – waiting at gate.`,
      { ...populated, nextTrip },
    );
  }

  // Returned without a next trip: Gate still learns the vehicle is back
  if (action === "ARRIVED_AT_FACTORY_FINAL") {
    notifyReturnedToFactory(populated, driverName, { timings: finalTimings });
  }

  return ApiResponse.success(res, 200, `Status updated to ${transition.to}.`, populated);
});


export const addExpense = asyncHandler(async (req, res) => {
  const driverId = req.user.id;
  const { tripId, amount, description, expenseDate, receiptPhoto, expenseCategoryId } = req.body;

  // Expense type from the Expense Category master (active only)
  let category = null;
  if (expenseCategoryId) {
    category = await prisma.expenseCategory.findFirst({
      where: { id: expenseCategoryId, isDeleted: false, status: "ACTIVE" },
      select: { id: true, categoryName: true },
    });
    if (!category) throw new ApiError(404, "Expense type not found or inactive.");
  }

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
        expenseCategoryId: category?.id || null,
        categoryName:      category?.categoryName || null,
        expenseDate: new Date(expenseDate),
        receiptPhoto: receiptPhoto || null,
      },
    });

    await addLog(tx, tripId, "EXPENSE_ADDED", driverId, description, receiptPhoto, {
      amount, description, expenseDate, categoryName: category?.categoryName || null,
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
    companyId, customerId, startDate, endDate, dateField, search,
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
  const q = String(search || "").trim();
  if (q) {
    const contains = { contains: q, mode: "insensitive" };
    where.OR = [
      { tripNumber: contains },
      { vehicleRegNo: contains },
      // Gate users never search by invoice (they must not learn the numbers)
      ...(hidesInvoices(userRoles || []) ? [] : [{ billNumber: { contains: normalizeInvoice(q), mode: "insensitive" } }]),
    ];
  }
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
  const populated = invoiceSafe(await populateTrips(trips), userRoles || []);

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

  const populated = invoiceSafe(await populateTrip(trip), roles);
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

export const forceEndTrip = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { tripId, reason } = req.body;

  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw new ApiError(404, "Trip not found.");
  
  // Only Gate, Admin, or Superadmin can force-end a trip
  const roles = req.user.roles || [];
  const canForceEnd = ["GATE", "FLEET_CONTROLLER", "ADMIN", "SUPERADMIN"].some((r) => roles.includes(r));
  if (!canForceEnd) {
    throw new ApiError(403, "Only Gate or Admin can force-end a trip.");
  }

  // Cannot force-end already completed trips
  if (trip.status === "TRIP_COMPLETE" || trip.status === "CANCELLED") {
    throw new ApiError(400, `Cannot force-end a ${trip.status} trip.`);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: {
        status: "TRIP_COMPLETE",
        tripCompleteAt: now,
        gateOutBy: userId,
        gateOutAt: now,
        inTransitAt: trip.inTransitAt || now,
        updatedAt: now,
      },
    });

    await addLog(tx, tripId, "TRIP_COMPLETE", userId, reason || "Force ended by Gate Man");

    return t;
  });

  const populated = await populateTripById(tripId);

  // Notify driver + managers/accounts + leadership
  notifyDriverUpdate(populated, "TRIP_COMPLETE", req.user.name);
  notifyLeadership(populated, "TRIP_COMPLETE", { actorName: req.user.name, actorId: req.user.id });
  try {
    await notifyTripCompleted(populated, populated?.driver?.name || "Driver").catch((error) =>
      console.error("Trip complete notification failed:", error?.message),
    );
  } catch (error) {
    console.error("Notification error:", error);
  }

  return ApiResponse.success(res, 200, "Trip force-ended successfully.", populated);
});
