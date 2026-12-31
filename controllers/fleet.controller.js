/**
 * Fleet Controller dashboard (view only) — GET /api/v1/reports/fleet
 *
 * Live position of every registered vehicle:
 *   AT_GATE · INSIDE (factory) · ON_ROAD · RETURNING · AVAILABLE · MAINTENANCE
 * with the trip, driver, customer / supplier, time in the current stage and
 * whether it is late (stage SLA from the Acknowledgement Time master; road /
 * return time from the customer's travel time + 15 min grace).
 * Also: counts by state and ownership, drivers free / busy, today's gate-in /
 * gate-out / completed trips, and the late list (most overdue first).
 */
import prisma from "../config/db.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getSlaMinutes } from "../services/slaTime.service.js";
import { travelMinutes } from "./tripReport.controller.js";

const CLOSED = ["TRIP_COMPLETE", "CANCELLED"];
const ROAD_GRACE_MIN = 15;

// Trip status → fleet state, stage text, the time the stage started, SLA key
const STAGE = {
  ARRIVED_AT_FACTORY: { state: "AT_GATE", label: "Waiting at gate", since: "arrivedAtFactoryAt", sla: "gate" },
  GATE_IN_COMPLETE:   { state: "INSIDE", label: "Awaiting allocation", since: "gateInAt", sla: "assign" },
  TRIP_ASSIGNED:      { state: "INSIDE", label: "Loading / unloading", since: "assignedAt", sla: "loading" },
  LOADING_COMPLETE:   { state: "INSIDE", label: "Bill pending", since: "loadingAt", sla: "billing" },
  BILL_GENERATED:     { state: "INSIDE", label: "Ready for exit", since: "billGeneratedAt", sla: "exit" },
  GATE_OUT_COMPLETE:  { state: "ON_ROAD", label: "Left factory", since: "gateOutAt", road: "gateOutAt" },
  IN_TRANSIT:         { state: "ON_ROAD", label: "In transit", since: "inTransitAt", road: "gateOutAt" },
  ARRIVED_AT_CUSTOMER:{ state: "ON_ROAD", label: "At customer", since: "arrivedAtCustomerAt" },
  UNLOADING_COMPLETE: { state: "RETURNING", label: "Unloaded – to return", since: "unloadingAt", road: "unloadingAt" },
  RETURN_TO_FACTORY:  { state: "RETURNING", label: "Returning to factory", since: "returnToFactoryAt", road: "unloadingAt" },
};

const STATES = ["AT_GATE", "INSIDE", "ON_ROAD", "RETURNING", "AVAILABLE", "MAINTENANCE"];

// Midnight in India (Asia/Kolkata, UTC+5:30) as a UTC Date
const istMidnight = (now = new Date()) => {
  const OFF = 330 * 60 * 1000;
  const ist = new Date(now.getTime() + OFF);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - OFF);
};

const minsSince = (d, now) => (d ? Math.max(0, Math.round((now - new Date(d)) / 60000)) : null);

export const getFleetDashboard = asyncHandler(async (req, res) => {
  const now = new Date();
  const today = istMidnight(now);

  const [sla, vehicles, openTrips, driverTotal, gateIns, gateOuts, completed] = await Promise.all([
    getSlaMinutes(),
    prisma.vehicle.findMany({
      where: { isDeleted: false },
      select: {
        id: true, registrationNumber: true, vehicleType: true, ownershipType: true,
        ownerTransporter: true, operationalStatus: true,
      },
      orderBy: { registrationNumber: "asc" },
    }),
    prisma.trip.findMany({
      where: { status: { notIn: CLOSED } },
      select: {
        id: true, tripNumber: true, vehicleId: true, vehicleRegNo: true, driverId: true, status: true,
        movementCategory: true, customerId: true, vendorId: true, travelTime: true,
        arrivedAtFactoryAt: true, gateInAt: true, assignedAt: true, loadingAt: true, billGeneratedAt: true,
        gateOutAt: true, inTransitAt: true, arrivedAtCustomerAt: true, unloadingAt: true,
        returnToFactoryAt: true, createdAt: true, delayAcknowledgedAt: true, delayReason: true,
      },
    }),
    prisma.user.count({ where: { roles: { has: "DRIVER_TRANSPORTER" }, status: "ACTIVE" } }),
    prisma.trip.count({ where: { gateInAt: { gte: today } } }),
    prisma.trip.count({ where: { gateOutAt: { gte: today } } }),
    prisma.trip.count({ where: { tripCompleteAt: { gte: today } } }),
  ]);

  // Names: drivers, customers, suppliers of the open trips
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const [drivers, customers, vendors] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: uniq(openTrips.map((t) => t.driverId)) } }, select: { id: true, name: true, phone: true } }),
    prisma.customer.findMany({ where: { id: { in: uniq(openTrips.map((t) => t.customerId)) } }, select: { id: true, partyName: true } }),
    prisma.vendor.findMany({ where: { id: { in: uniq(openTrips.map((t) => t.vendorId)) } }, select: { id: true, vendorName: true } }),
  ]);
  const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));
  const D = byId(drivers), Cu = byId(customers), V = byId(vendors);
  const tripByVehicle = {};
  for (const t of openTrips) {
    // Newest open trip wins if there were ever two
    if (!tripByVehicle[t.vehicleId] || new Date(t.createdAt) > new Date(tripByVehicle[t.vehicleId].createdAt)) {
      tripByVehicle[t.vehicleId] = t;
    }
  }

  const rows = vehicles.map((v) => {
    const t = tripByVehicle[v.id];
    const base = {
      vehicleId: v.id,
      vehicleNo: v.registrationNumber,
      vehicleType: v.vehicleType,
      ownership: v.ownershipType || "-",
      transporter: v.ownerTransporter || null,
    };
    if (!t) {
      const state = v.operationalStatus === "ACTIVE" ? "AVAILABLE" : "MAINTENANCE";
      return { ...base, state, stage: state === "AVAILABLE" ? "Free" : v.operationalStatus.replace(/_/g, " ").toLowerCase(), late: false };
    }
    const st = STAGE[t.status] || { state: "INSIDE", label: t.status, since: "createdAt" };
    const since = t[st.since] || t.createdAt;
    const minutes = minsSince(since, now);
    let limit = null;
    let late = false;
    if (st.sla) {
      limit = sla[st.sla] ?? null;
      late = limit != null && minutes > limit;
    } else if (st.road) {
      const planned = travelMinutes(t.travelTime);
      const onRoad = minsSince(t[st.road], now);
      if (planned != null && onRoad != null) {
        limit = planned + ROAD_GRACE_MIN;
        late = onRoad > limit;
      }
    }
    const inward = t.movementCategory === "INLOADING";
    return {
      ...base,
      state: st.state,
      stage: st.label,
      tripId: t.id,
      tripNumber: t.tripNumber,
      status: t.status,
      movementCategory: t.movementCategory,
      driverName: D[t.driverId]?.name || "-",
      driverPhone: D[t.driverId]?.phone || null,
      party: inward ? V[t.vendorId]?.vendorName || null : Cu[t.customerId]?.partyName || null,
      since,
      minutes,
      limit,
      late,
      overdueMins: late && limit != null ? (st.road ? minsSince(t[st.road], now) : minutes) - limit : 0,
      acknowledged: Boolean(t.delayAcknowledgedAt && since && new Date(t.delayAcknowledgedAt) >= new Date(since)),
      delayReason: t.delayReason || null,
    };
  });

  const count = (fn) => rows.filter(fn).length;
  const byState = Object.fromEntries(STATES.map((s) => [s, count((r) => r.state === s)]));
  const ownerships = [...new Set(rows.map((r) => r.ownership))];
  const byOwnership = Object.fromEntries(
    ownerships.map((o) => [o, { total: count((r) => r.ownership === o), busy: count((r) => r.ownership === o && r.tripId) }]),
  );
  const busyDrivers = uniq(openTrips.map((t) => t.driverId)).length;

  return ApiResponse.success(res, 200, "Fleet dashboard fetched.", {
    at: now,
    summary: {
      totalVehicles: rows.length,
      byState,
      byOwnership,
      late: count((r) => r.late),
      lateInside: count((r) => r.late && (r.state === "INSIDE" || r.state === "AT_GATE")),
      lateOnRoad: count((r) => r.late && (r.state === "ON_ROAD" || r.state === "RETURNING")),
      drivers: { total: driverTotal, busy: busyDrivers, free: Math.max(0, driverTotal - busyDrivers) },
      today: { gateIn: gateIns, gateOut: gateOuts, completed },
    },
    sla,
    late: rows.filter((r) => r.late).sort((a, b) => b.overdueMins - a.overdueMins),
    vehicles: rows,
  });
});
