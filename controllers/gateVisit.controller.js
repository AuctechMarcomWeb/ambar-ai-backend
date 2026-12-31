/**
 * Gate Visit Controller — private / guest vehicles (no trip flow).
 * Entry creates a GateVisit (INSIDE), exit closes it (EXITED).
 * Private vehicles live only in GateVisit — never in the Vehicle master.
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// "UP 32 DK 9088" → "UP32DK9088"
const normRegNo = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function nextVisitNumber() {
  const last = await prisma.gateVisit.findFirst({
    orderBy: { visitNumber: "desc" },
    select: { visitNumber: true },
  });
  const lastNum = last ? parseInt(last.visitNumber.replace("GV-", ""), 10) : 0;
  return "GV-" + String(lastNum + 1).padStart(4, "0");
}

/* ── Entry ────────────────────────────────── */
export const createGateVisit = asyncHandler(async (req, res) => {
  const gateUserId = req.user.id;
  const { vehicleType, driverName, driverMobile, businessName, purpose } = req.body;
  const regNo = normRegNo(req.body.vehicleRegNo);

  // A registered vehicle may come as a visitor (no loading / unloading), but not
  // while it has an open trip. (Master may store numbers with spaces → normalized.)
  const masters = await prisma.vehicle.findMany({
    where: { isDeleted: false },
    select: { id: true, registrationNumber: true },
  });
  const master = masters.find((v) => normRegNo(v.registrationNumber) === regNo);
  if (master) {
    const open = await prisma.trip.findFirst({
      where: { vehicleId: master.id, status: { notIn: ["TRIP_COMPLETE", "CANCELLED"] } },
      select: { tripNumber: true, status: true },
    });
    if (open) {
      throw new ApiError(409, `${master.registrationNumber} has an open trip ${open.tripNumber}. It cannot enter as a visitor.`);
    }
  }

  const inside = await prisma.gateVisit.findFirst({
    where: { vehicleRegNo: regNo, status: "INSIDE" },
    select: { visitNumber: true },
  });
  if (inside) throw new ApiError(409, `${regNo} is already inside (${inside.visitNumber}). Do its exit first.`);

  const visitNumber = await nextVisitNumber();
  const visit = await prisma.gateVisit.create({
    data: {
      visitNumber,
      vehicleRegNo: regNo,
      vehicleType,
      driverName,
      driverMobile: driverMobile || null,
      businessName,
      purpose:      purpose || null,
      entryBy:      gateUserId,
    },
  });

  return ApiResponse.success(res, 201, `Entry ${visitNumber} saved.`, visit);
});

/* ── List ─────────────────────────────────── */
export const getGateVisits = asyncHandler(async (req, res) => {
  const { status, dateField = "entryAt", startDate, endDate, search } = req.query;
  const where = {};
  if (status) where.status = status;
  if (startDate || endDate) {
    where[dateField] = {};
    if (startDate) where[dateField].gte = new Date(startDate);
    if (endDate) where[dateField].lte = new Date(endDate);
  }
  if (search) {
    where.OR = [
      { vehicleRegNo: { contains: normRegNo(search) || search, mode: "insensitive" } },
      { driverName:   { contains: search, mode: "insensitive" } },
      { businessName: { contains: search, mode: "insensitive" } },
      { visitNumber:  { contains: search, mode: "insensitive" } },
    ];
  }

  const visits = await prisma.gateVisit.findMany({
    where,
    orderBy: { entryAt: "desc" },
    take: 500,
  });
  return ApiResponse.success(res, 200, "Gate visits fetched.", visits);
});

/* ── Exit ─────────────────────────────────── */
export const exitGateVisit = asyncHandler(async (req, res) => {
  const visit = await prisma.gateVisit.findUnique({ where: { id: req.params.id } });
  if (!visit) throw new ApiError(404, "Entry not found.");
  if (visit.status !== "INSIDE") throw new ApiError(400, `${visit.vehicleRegNo} has already exited.`);

  const updated = await prisma.gateVisit.update({
    where: { id: visit.id },
    data: {
      status:   "EXITED",
      exitAt:   new Date(),
      exitBy:   req.user.id,
      exitNote: req.body?.note || null,
    },
  });
  return ApiResponse.success(res, 200, `${updated.vehicleRegNo} exited.`, updated);
});
