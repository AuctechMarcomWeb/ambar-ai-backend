/**
 * Trip corrections — a role can EDIT or UNDO (cancel) its own step when it was
 * done by mistake, but only until the NEXT role has acted on the trip.
 *
 *   step      who                      editable / undoable while            undo → status
 *   GATE_IN   Gate                     GATE_IN_COMPLETE (TM not assigned)    ARRIVED_AT_FACTORY
 *                                                                           (direct gate-entry → CANCELLED)
 *   ASSIGN    Transport Manager        TRIP_ASSIGNED, loading not started    GATE_IN_COMPLETE
 *   LOADING   Dispatch (trip's DM)     LOADING_COMPLETE (no bill yet)        TRIP_ASSIGNED
 *   BILL      Accounts                 BILL_GENERATED (no gate-out yet)      LOADING_COMPLETE
 *   GATE_OUT  Gate (undo only)         IN_TRANSIT, driver not at customer    BILL_GENERATED
 *
 * Every edit / undo writes a TripLog (no schema change: the step's own log
 * action, or CANCELLED for an undo, with metadata.type = "EDIT" | "UNDO",
 * metadata.step, before / after) and notifies the next role + driver.
 */

import { randomUUID } from "crypto";
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { notifyTripCorrection } from "../services/tripNotification.service.js";
import { populateTripById } from "./trip.controller.js";
import { cleanInvoiceList, joinInvoices, invoiceSafe } from "../utils/invoice.js";

const ADMINS = ["SUPERADMIN", "ADMIN"];
// Admins + the Fleet Controller can correct any step of any trip
const OVERSEERS = [...ADMINS, "FLEET_CONTROLLER"];

const STEPS = {
  GATE_IN: {
    label: "Gate-In",
    roles: ["GATE", ...OVERSEERS],
    status: "GATE_IN_COMPLETE",
    lockedMsg: "Transport Manager has already assigned this trip.",
    logAction: "GATE_IN",
  },
  ASSIGN: {
    label: "Assignment",
    roles: ["TRANSPORT_MANAGER", ...OVERSEERS],
    status: "TRIP_ASSIGNED",
    lockedMsg: "Dispatch Manager has already started / completed loading.",
    logAction: "TRIP_ASSIGNED",
  },
  LOADING: {
    label: "Loading",
    roles: ["DISPATCH", ...OVERSEERS],
    status: "LOADING_COMPLETE",
    lockedMsg: "Accounts has already generated the bill.",
    logAction: "LOADING_COMPLETE",
  },
  BILL: {
    label: "Bill",
    roles: ["ACCOUNT", "HOD", ...OVERSEERS],
    status: "BILL_GENERATED",
    lockedMsg: "Gate has already done the Gate-Out.",
    logAction: "BILL_GENERATED",
  },
  GATE_OUT: {
    label: "Gate-Out",
    roles: ["GATE", ...OVERSEERS],
    status: "IN_TRANSIT",
    lockedMsg: "Driver has already reached the customer.",
    logAction: "GATE_OUT",
    undoOnly: true,
  },
};

const pick = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

const parseMeta = (m) => {
  if (!m) return null;
  try {
    return typeof m === "string" ? JSON.parse(m) : m;
  } catch {
    return null;
  }
};

async function addLog(tx, tripId, action, performedBy, note, metadata, photoUrl = null) {
  return tx.tripLog.create({
    data: {
      id: randomUUID(),
      tripId,
      action,
      performedBy,
      note: note || null,
      photoUrl,
      metadata: metadata ? JSON.stringify(metadata) : null,
    },
  });
}

/**
 * Loads the trip and checks role, status and "next role has not acted yet".
 * Returns the trip with logs.
 */
async function loadForCorrection(req, step) {
  const cfg = STEPS[step];
  if (!cfg) throw new ApiError(400, "Invalid step.");

  const roles = req.user.roles || [];
  if (!cfg.roles.some((r) => roles.includes(r))) {
    throw new ApiError(403, `You cannot change the ${cfg.label} step.`);
  }

  const trip = await prisma.trip.findUnique({
    where: { id: req.body.tripId },
    include: { logs: { orderBy: { performedAt: "asc" } } },
  });
  if (!trip) throw new ApiError(404, "Trip not found.");

  // Inward unloading complete keeps the trip at BILL_GENERATED (ready for
  // gate exit), so the loading step can still be corrected until gate-out.
  const inwardUnloadingDone =
    step === "LOADING" &&
    trip.movementCategory === "INLOADING" &&
    trip.status === "BILL_GENERATED";

  if (trip.status !== cfg.status && !inwardUnloadingDone) {
    throw new ApiError(
      409,
      `${cfg.label} can no longer be changed (trip is now ${trip.status.replace(/_/g, " ").toLowerCase()}). ${cfg.lockedMsg}`,
    );
  }

  const isAdmin = OVERSEERS.some((r) => roles.includes(r));

  if (step === "ASSIGN") {
    // Locked once the Dispatch Manager started loading this assignment
    const started = trip.logs.some(
      (l) => l.action === "LOADING_STARTED" && trip.assignedAt && l.performedAt >= trip.assignedAt,
    );
    if (started) throw new ApiError(409, `Assignment can no longer be changed. ${cfg.lockedMsg}`);
  }
  if (step === "LOADING" && !isAdmin && trip.dispatchManagerId !== req.user.id) {
    throw new ApiError(403, "This trip is not assigned to you.");
  }
  if (step === "GATE_OUT" && trip.arrivedAtCustomerAt) {
    throw new ApiError(409, `Gate-Out can no longer be cancelled. ${cfg.lockedMsg}`);
  }
  return trip;
}

// ─────────────────────────────────────────────
// EDIT — change the data of your own step (status does not change)
// ─────────────────────────────────────────────
export const editTripStep = asyncHandler(async (req, res) => {
  const { tripId, step, reason } = req.body;
  const cfg = STEPS[step];
  if (cfg?.undoOnly) throw new ApiError(400, `${cfg.label} can only be cancelled, not edited.`);

  const trip = await loadForCorrection(req, step);
  const b = req.body;
  let changes = {};
  const extraMeta = {};

  if (step === "GATE_IN") {
    changes = pick(b, ["companyId", "customerId", "movementCategory", "gateInPhoto"]);
    if (changes.companyId) {
      const c = await prisma.company.findUnique({ where: { id: changes.companyId }, select: { id: true } });
      if (!c) throw new ApiError(404, "Company not found.");
    }
    if (changes.customerId) {
      const c = await prisma.customer.findUnique({ where: { id: changes.customerId }, select: { id: true } });
      if (!c) throw new ApiError(404, "Customer not found.");
    }
  } else if (step === "ASSIGN") {
    changes = pick(b, [
      "customerId", "deliveryLocation", "dispatchManagerId",
      "materialDescription", "quantity", "unit", "assignRemark",
    ]);
    if (changes.customerId) {
      const c = await prisma.customer.findUnique({ where: { id: changes.customerId }, select: { id: true } });
      if (!c) throw new ApiError(404, "Customer not found.");
    }
    if (changes.dispatchManagerId) {
      const dm = await prisma.user.findFirst({
        where: { id: changes.dispatchManagerId, roles: { has: "DISPATCH" } },
        select: { id: true, name: true },
      });
      if (!dm) throw new ApiError(404, "Dispatch manager not found.");
      extraMeta.dispatchManagerName = dm.name;
    }
  } else if (step === "LOADING") {
    changes = pick(b, ["actualMaterial", "actualQuantity", "unit", "loadingPhoto", "loadingPhotos", "loadingRemark"]);
    // Photo list (1–5): the first one stays in the old single column
    if (changes.loadingPhotos) {
      changes.loadingPhotos = [...new Set(changes.loadingPhotos)];
      changes.loadingPhoto = changes.loadingPhotos[0];
    } else if (changes.loadingPhoto) {
      changes.loadingPhotos = [changes.loadingPhoto];
    }
  } else if (step === "BILL") {
    changes = pick(b, ["billNumbers", "billNumber", "billPhoto", "billRemark"]);
    if (changes.billNumbers || changes.billNumber) {
      const invoices = cleanInvoiceList(changes.billNumbers || [changes.billNumber]);
      if (!invoices.length) throw new ApiError(422, "Enter at least one invoice number.");
      const dup = await prisma.trip.findFirst({
        where: { id: { not: tripId }, billNumbers: { hasSome: invoices } },
        select: { billNumbers: true, tripNumber: true },
      });
      if (dup) {
        const n = invoices.find((x) => dup.billNumbers.includes(x));
        throw new ApiError(409, `Invoice ${n} is already on trip ${dup.tripNumber}.`);
      }
      changes.billNumbers = invoices;
      changes.billNumber = joinInvoices(invoices);
    }
  }

  // Only real changes
  changes = Object.fromEntries(
    Object.entries(changes).filter(([k, v]) => String(trip[k] ?? "") !== String(v ?? "")),
  );
  if (!Object.keys(changes).length) throw new ApiError(400, "Nothing changed.");

  const before = pick(trip, Object.keys(changes));
  const photo = changes.gateInPhoto || changes.loadingPhoto || changes.billPhoto || null;

  // New customer → its distance goes onto the trip too
  const extraData = {};
  if (changes.customerId) {
    const c = await prisma.customer.findUnique({ where: { id: changes.customerId }, select: { distance: true, travelTime: true } });
    extraData.distance = c?.distance || null;
    extraData.travelTime = c?.travelTime || null;
  }

  await prisma.$transaction(async (tx) => {
    await tx.trip.update({ where: { id: tripId }, data: { ...changes, ...extraData, updatedAt: new Date() } });
    await addLog(tx, tripId, cfg.logAction, req.user.id, reason || `${cfg.label} edited`, {
      type: "EDIT",
      step,
      before,
      after: changes,
      ...extraMeta,
    }, photo);
  });

  const populated = await populateTripById(tripId);
  notifyTripCorrection(populated, step, "EDIT", {
    actorName: req.user.name,
    actorId: req.user.id,
    reason,
    previousDispatchManagerId: trip.dispatchManagerId,
  });

  return ApiResponse.success(res, 200, `${cfg.label} updated.`, invoiceSafe(populated, req.user.roles || []));
});

// ─────────────────────────────────────────────
// UNDO — cancel your own step; the trip goes back one stage
// ─────────────────────────────────────────────
export const undoTripStep = asyncHandler(async (req, res) => {
  const { tripId, step, reason } = req.body;
  const cfg = STEPS[step];
  const trip = await loadForCorrection(req, step);
  const now = new Date();

  let data;
  let toStatus;

  if (step === "GATE_IN") {
    // Direct gate-entry (gate created the trip) → nothing to go back to: cancel the trip
    const directEntry = trip.createdBy !== trip.driverId;
    toStatus = directEntry ? "CANCELLED" : "ARRIVED_AT_FACTORY";
    data = directEntry
      ? { status: toStatus }
      : {
          status: toStatus,
          companyId: null,
          customerId: null,
          distance: null,
          travelTime: null,
          movementCategory: null,
          gateInBy: null,
          gateInAt: null,
          gateInPhoto: null,
        };
  } else if (step === "ASSIGN") {
    toStatus = "GATE_IN_COMPLETE";
    data = {
      status: toStatus,
      assignedBy: null,
      assignedAt: null,
      deliveryLocation: null,
      dispatchManagerId: null,
      materialDescription: null,
      quantity: null,
      unit: null,
      assignRemark: null,
    };
  } else if (step === "LOADING") {
    // loading-complete overwrote `unit` with the actual one → restore the planned unit
    const plannedUnit = [...trip.logs]
      .reverse()
      .map((l) => (l.action === "TRIP_ASSIGNED" ? parseMeta(l.metadata) : null))
      .map((m) => m?.after?.unit ?? m?.unit)
      .find(Boolean);
    toStatus = "TRIP_ASSIGNED";
    data = {
      status: toStatus,
      actualMaterial: null,
      actualQuantity: null,
      loadingPhoto: null,
      loadingPhotos: [],
      loadingRemark: null,
      loadingBy: null,
      loadingAt: null,
      ...(plannedUnit ? { unit: plannedUnit } : {}),
    };
  } else if (step === "BILL") {
    toStatus = "LOADING_COMPLETE";
    data = {
      status: toStatus,
      billNumber: null,
      billNumbers: [],
      billPhoto: null,
      billRemark: null,
      billGeneratedBy: null,
      billGeneratedAt: null,
    };
  } else if (step === "GATE_OUT") {
    toStatus = "BILL_GENERATED";
    data = { status: toStatus, gateOutBy: null, gateOutAt: null, inTransitAt: null };
  }

  const before = pick(trip, Object.keys(data));

  await prisma.$transaction(async (tx) => {
    await tx.trip.update({ where: { id: tripId }, data: { ...data, updatedAt: now } });
    await addLog(tx, tripId, "CANCELLED", req.user.id, reason, {
      type: "UNDO",
      step,
      fromStatus: trip.status,
      toStatus,
      before,
    });
  });

  const populated = await populateTripById(tripId);
  notifyTripCorrection(populated, step, "UNDO", {
    actorName: req.user.name,
    actorId: req.user.id,
    reason,
    previousDispatchManagerId: trip.dispatchManagerId,
    tripCancelled: toStatus === "CANCELLED",
  });

  return ApiResponse.success(
    res,
    200,
    toStatus === "CANCELLED" ? "Gate entry cancelled. Trip closed." : `${cfg.label} cancelled.`,
    invoiceSafe(populated, req.user.roles || []),
  );
});
