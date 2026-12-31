// Rule: a driver who is on a trip (any open trip – at the gate, loading, on
// the road or on the way back) cannot be assigned to another vehicle until
// that trip is complete or cancelled.
import prisma from "../config/db.js";
import { ApiError } from "./ApiError.js";

const OPEN_TRIP = { notIn: ["TRIP_COMPLETE", "CANCELLED"] };
const normRegNo = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** The driver's open trip, or null */
export const openTripOfDriver = (driverId, db = prisma) =>
  db.trip.findFirst({
    where: { driverId, status: OPEN_TRIP },
    select: { id: true, tripNumber: true, vehicleRegNo: true, status: true },
    orderBy: { createdAt: "desc" },
  });

const busyError = (name, trip) =>
  new ApiError(
    409,
    `${name || "This driver"} is on trip ${trip.tripNumber} (${trip.vehicleRegNo}). ` +
      "A driver on a trip cannot be assigned to another vehicle until the trip is complete.",
  );

/**
 * Throw 409 if the driver is on an open trip with a different vehicle.
 * `forRegNo` = vehicle he is being assigned to (same vehicle = no change, allowed).
 */
export const assertDriverFree = async ({ driverId, name, forRegNo, db = prisma }) => {
  const trip = await openTripOfDriver(driverId, db);
  if (trip && (!forRegNo || normRegNo(trip.vehicleRegNo) !== normRegNo(forRegNo))) {
    throw busyError(name, trip);
  }
};

/**
 * Vehicle master keeps the driver as a name. Check every active driver with
 * that exact name (case-insensitive).
 */
export const assertDriverNameFree = async ({ name, forRegNo, db = prisma }) => {
  const n = String(name || "").trim();
  if (!n) return;
  const drivers = await db.user.findMany({
    where: { roles: { has: "DRIVER_TRANSPORTER" }, name: { equals: n, mode: "insensitive" } },
    select: { id: true, name: true },
  });
  for (const d of drivers) {
    await assertDriverFree({ driverId: d.id, name: d.name, forRegNo, db });
  }
};
