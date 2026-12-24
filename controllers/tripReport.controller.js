/**
 * Trip Reports — Director / Admin (mounted on /api/v1/reports, roles checked there).
 *
 * GET /reports/expenses          ?startDate&endDate&driverId&vehicleId&categoryId&page&limit&isPagination
 *     One row per driver expense: date, driver, vehicle, amount, expense type,
 *     distance, planned travel time, actual travel time.
 * GET /reports/expenses/monthly  ?month=YYYY-MM
 *     Day-wise totals with one column per expense type (Diesel, Toll, ...).
 * GET /reports/delayed-trips     ?startDate&endDate&page&limit&isPagination
 *     Trips that reached the customer late, broke a stage SLA, or have a delay reason.
 * GET /reports/trip-performance  ?startDate&endDate&page&limit&isPagination
 *     Stage times per trip + summary + driver-wise performance.
 *
 * Dates: YYYY-MM-DD (IST day) or ISO. Default range = current month.
 * Speed: only the needed columns are selected, totals are aggregated in the DB,
 * names are fetched once per report (no per-row queries).
 */
import prisma from "../config/db.js";
import { Prisma } from "../generated/prisma/index.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { applySlaLimits } from "../services/slaTime.service.js";

const IST_OFFSET_MIN = 330; // Asia/Kolkata, no DST
const MIN = 60 * 1000;
const MAX_LIMIT = 500;

// Stage SLA (minutes) — defaults; live values come from the Acknowledgement
// Time master (services/slaTime.service.js) at the start of each report.
const STAGES = [
  { key: "gate",    label: "Gate wait",  owner: "Gate",              from: "arrivedAtFactoryAt", to: "gateInAt",        limit: 30 },
  { key: "assign",  label: "Allocation", owner: "Transport Manager", from: "gateInAt",           to: "assignedAt",      limit: 30 },
  { key: "loading", label: "Loading",    owner: "Dispatch",          from: "assignedAt",         to: "loadingAt",       limit: 180 },
  { key: "billing", label: "Billing",    owner: "Accounts",          from: "loadingAt",          to: "billGeneratedAt", limit: 30 },
  { key: "exit",    label: "Gate exit",  owner: "Gate",              from: "billGeneratedAt",    to: "gateOutAt",       limit: 30 },
];

// Delay on the road counts only when it is above this many minutes
const TRAVEL_GRACE_MIN = 15;

/* ── helpers ─────────────────────────────────────────────── */

// "2026-12-05" → that IST day's start (or end) as a UTC Date; ISO strings as is
function parseDay(value, endOfDay = false) {
  if (!value) return null;
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let d;
  if (m) {
    const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], 0, 0, 0, 0) - IST_OFFSET_MIN * MIN;
    d = new Date(endOfDay ? utc + 24 * 60 * MIN - 1 : utc);
  } else {
    d = new Date(s);
  }
  if (Number.isNaN(d.getTime())) throw new ApiError(400, `Invalid date: ${s}`);
  return d;
}

// Current IST month as [start, end]
function currentMonthRange() {
  const ist = new Date(Date.now() + IST_OFFSET_MIN * MIN);
  return monthRange(ist.getUTCFullYear(), ist.getUTCMonth() + 1);
}

function monthRange(year, month) {
  const start = new Date(Date.UTC(year, month - 1, 1) - IST_OFFSET_MIN * MIN);
  const end = new Date(Date.UTC(year, month, 1) - IST_OFFSET_MIN * MIN - 1);
  return { start, end };
}

function resolveRange(q) {
  if (!q.startDate && !q.endDate) return currentMonthRange();
  const start = parseDay(q.startDate) || new Date(0);
  const end = parseDay(q.endDate, true) || new Date();
  if (start > end) throw new ApiError(400, "startDate must be before endDate.");
  if (end - start > 366 * 24 * 60 * MIN) throw new ApiError(400, "Range can be at most 1 year.");
  return { start, end };
}

function pageOf(q) {
  const isPagination = q.isPagination !== "false";
  const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(q.limit, 10) || 50));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  return { isPagination, page, limit, skip: (page - 1) * limit };
}

const pageMeta = ({ isPagination, page, limit }, total) => ({
  isPagination,
  totalRecords: total,
  ...(isPagination ? { page, limit, totalPages: Math.ceil(total / limit) || 1 } : {}),
});

// IST "YYYY-MM-DD" for a date
const istDay = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MIN * MIN).toISOString().slice(0, 10);

// Travel time text from the customer master → minutes ("4" = 4 hr, "04:30" = 4 hr 30 min)
export function travelMinutes(v) {
  const t = String(v ?? "").trim();
  let m = t.match(/^(\d{1,3})(?:\.(\d+))?$/);
  if (m) return Math.round(parseFloat(t) * 60);
  m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return +m[1] * 60 + +m[2];
  return null;
}

const minsBetween = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / MIN)) : null);

// Road time factory → customer (driver starts at gate-out)
const actualTravelMins = (t) => minsBetween(t.inTransitAt || t.gateOutAt, t.arrivedAtCustomerAt);

const userName = (map, id) => (id && map[id]?.name) || "-";

async function lookups({ userIds = [], customerIds = [], vehicleIds = [] }) {
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const [users, customers, vehicles] = await Promise.all([
    uniq(userIds).length
      ? prisma.user.findMany({ where: { id: { in: uniq(userIds) } }, select: { id: true, name: true } })
      : [],
    uniq(customerIds).length
      ? prisma.customer.findMany({ where: { id: { in: uniq(customerIds) } }, select: { id: true, partyName: true } })
      : [],
    uniq(vehicleIds).length
      ? prisma.vehicle.findMany({ where: { id: { in: uniq(vehicleIds) } }, select: { id: true, registrationNumber: true, vehicleType: true } })
      : [],
  ]);
  const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));
  return { users: byId(users), customers: byId(customers), vehicles: byId(vehicles) };
}

/* ── filters (all optional) ──────────────────────────────
 * driverId    user id of the driver
 * vehicleId   vehicle id
 * companyId   company id (trip's company)
 * expenseType expense type name (also accepts categoryId = ExpenseCategory id)
 */
const idOf = (v) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s && s.length <= 64 ? s : null;
};
function filtersOf(q) {
  return {
    driverId: idOf(q.driverId),
    vehicleId: idOf(q.vehicleId),
    companyId: idOf(q.companyId),
    categoryId: idOf(q.categoryId),
    expenseType: typeof q.expenseType === "string" && q.expenseType.trim() ? q.expenseType.trim().slice(0, 100) : null,
  };
}
const activeFilters = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v));

// Trip fields used by the delay / performance reports
const TRIP_SELECT = {
  id: true, tripNumber: true, vehicleRegNo: true, vehicleId: true, driverId: true, customerId: true,
  status: true, movementCategory: true, distance: true, travelTime: true,
  arrivedAtFactoryAt: true, gateInAt: true, assignedAt: true, loadingAt: true, billGeneratedAt: true,
  gateOutAt: true, inTransitAt: true, arrivedAtCustomerAt: true, tripCompleteAt: true,
  delayReason: true, delayAcknowledgedAt: true, createdAt: true,
};

// Stage times + travel vs plan for one trip
function analyseTrip(t) {
  const stages = STAGES.map((s) => {
    const mins = minsBetween(t[s.from], t[s.to]);
    return {
      key: s.key, label: s.label, owner: s.owner, limit: s.limit, minutes: mins,
      late: mins != null && mins > s.limit,
      lateBy: mins != null && mins > s.limit ? mins - s.limit : 0,
    };
  });
  const factoryMins = minsBetween(t.arrivedAtFactoryAt || t.gateInAt, t.gateOutAt);
  const plannedMins = travelMinutes(t.travelTime);
  const actualMins = actualTravelMins(t);
  const travelDelay =
    plannedMins != null && actualMins != null && actualMins - plannedMins > TRAVEL_GRACE_MIN
      ? actualMins - plannedMins
      : 0;
  const lateStages = stages.filter((s) => s.late);
  return {
    stages,
    factoryMins,
    plannedMins,
    actualMins,
    travelDelayMins: travelDelay,
    lateStages: lateStages.map((s) => s.label),
    stageDelayMins: lateStages.reduce((a, s) => a + s.lateBy, 0),
    totalMins: minsBetween(t.arrivedAtFactoryAt || t.createdAt, t.tripCompleteAt),
    onTime: !lateStages.length && !travelDelay,
  };
}

function tripRow(t, a, names) {
  return {
    tripId: t.id,
    tripNumber: t.tripNumber,
    date: t.gateOutAt || t.gateInAt || t.createdAt,
    vehicleNo: names.vehicles[t.vehicleId]?.registrationNumber || t.vehicleRegNo,
    driverName: userName(names.users, t.driverId),
    customerName: names.customers[t.customerId]?.partyName || "-",
    movementCategory: t.movementCategory,
    status: t.status,
    distance: t.distance || null,
    plannedMins: a.plannedMins,
    actualMins: a.actualMins,
    travelDelayMins: a.travelDelayMins,
    factoryMins: a.factoryMins,
    totalMins: a.totalMins,
    stages: a.stages,
    lateStages: a.lateStages,
    stageDelayMins: a.stageDelayMins,
    delayReason: t.delayReason || null,
    onTime: a.onTime,
  };
}

/* ── 0. Filter options for the report screens ─────────────── */
// GET /reports/filters → { drivers, vehicles, expenseTypes, companies } (lists for the dropdowns)
export const getReportFilters = asyncHandler(async (req, res) => {
  const [drivers, vehicles, categories, usedTypes, companies] = await Promise.all([
    prisma.user.findMany({
      where: { roles: { has: "DRIVER_TRANSPORTER" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.vehicle.findMany({
      where: { isDeleted: false },
      select: { id: true, registrationNumber: true, vehicleType: true },
      orderBy: { registrationNumber: "asc" },
    }),
    prisma.expenseCategory.findMany({
      where: { isDeleted: false },
      select: { id: true, categoryName: true },
      orderBy: { categoryName: "asc" },
    }),
    prisma.tripExpense.findMany({ distinct: ["categoryName"], select: { categoryName: true } }),
    prisma.company.findMany({
      where: { isDeleted: false },
      select: { id: true, companyName: true },
      orderBy: { companyName: "asc" },
    }),
  ]);
  const typeNames = [
    ...new Set([...categories.map((c) => c.categoryName), ...usedTypes.map((t) => t.categoryName).filter(Boolean)]),
  ].sort((a, b) => a.localeCompare(b));

  return ApiResponse.success(res, 200, "Report filters.", {
    drivers: drivers.map((d) => ({ value: d.id, label: d.name || "Driver" })),
    vehicles: vehicles.map((v) => ({
      value: v.id,
      label: v.registrationNumber,
      ...(v.vehicleType ? { sub: v.vehicleType } : {}),
    })),
    expenseTypes: typeNames.map((t) => ({ value: t, label: t })),
    companies: companies.map((c) => ({ value: c.id, label: c.companyName })),
  });
});

/* ── 1. Expense report ───────────────────────────────────── */

export const getExpenseReport = asyncHandler(async (req, res) => {
  const { start, end } = resolveRange(req.query);
  const pg = pageOf(req.query);
  const f = filtersOf(req.query);
  const tripWhere = { ...(f.vehicleId ? { vehicleId: f.vehicleId } : {}), ...(f.companyId ? { companyId: f.companyId } : {}) };

  const where = {
    expenseDate: { gte: start, lte: end },
    ...(f.driverId ? { addedBy: f.driverId } : {}),
    ...(f.categoryId ? { expenseCategoryId: f.categoryId } : {}),
    ...(f.expenseType ? { categoryName: f.expenseType } : {}),
    ...(Object.keys(tripWhere).length ? { trip: tripWhere } : {}),
  };

  const [total, agg, byType, rows] = await Promise.all([
    prisma.tripExpense.count({ where }),
    prisma.tripExpense.aggregate({ where, _sum: { amount: true } }),
    prisma.tripExpense.groupBy({
      by: ["categoryName"],
      where,
      _sum: { amount: true },
      _count: { _all: true },
      orderBy: { _sum: { amount: "desc" } },
    }),
    prisma.tripExpense.findMany({
      where,
      orderBy: { expenseDate: "desc" },
      ...(pg.isPagination ? { skip: pg.skip, take: pg.limit } : {}),
      select: {
        id: true, amount: true, description: true, categoryName: true, expenseDate: true,
        receiptPhoto: true, addedBy: true,
        trip: {
          select: {
            id: true, tripNumber: true, vehicleId: true, vehicleRegNo: true, customerId: true,
            distance: true, travelTime: true, gateOutAt: true, inTransitAt: true, arrivedAtCustomerAt: true,
          },
        },
      },
    }),
  ]);

  const names = await lookups({
    userIds: rows.map((r) => r.addedBy),
    vehicleIds: rows.map((r) => r.trip?.vehicleId),
    customerIds: rows.map((r) => r.trip?.customerId),
  });

  const data = rows.map((r) => {
    const t = r.trip || {};
    return {
      id: r.id,
      date: r.expenseDate,
      driverName: userName(names.users, r.addedBy),
      vehicleNo: names.vehicles[t.vehicleId]?.registrationNumber || t.vehicleRegNo || "-",
      vehicleType: names.vehicles[t.vehicleId]?.vehicleType || null,
      tripNumber: t.tripNumber || "-",
      customerName: names.customers[t.customerId]?.partyName || "-",
      amount: r.amount,
      expenseType: r.categoryName || "Other",
      description: r.description,
      receiptPhoto: r.receiptPhoto,
      distance: t.distance || null,
      plannedMins: travelMinutes(t.travelTime),
      actualMins: actualTravelMins(t),
    };
  });

  return ApiResponse.success(res, 200, "Expense report fetched.", data, {
    range: { startDate: start, endDate: end },
    filters: activeFilters(f),
    summary: {
      totalAmount: agg._sum.amount || 0,
      count: total,
      byType: byType.map((g) => ({
        expenseType: g.categoryName || "Other",
        amount: g._sum.amount || 0,
        count: g._count._all,
      })),
    },
    pagination: pageMeta(pg, total),
  });
});

/* ── 2. Monthly expense report (day × expense type) ──────── */

export const getMonthlyExpenseReport = asyncHandler(async (req, res) => {
  let year, month;
  if (req.query.month) {
    const m = String(req.query.month).match(/^(\d{4})-(\d{2})$/);
    if (!m || +m[2] < 1 || +m[2] > 12) throw new ApiError(400, "month must be YYYY-MM.");
    [year, month] = [+m[1], +m[2]];
  } else {
    const ist = new Date(Date.now() + IST_OFFSET_MIN * MIN);
    [year, month] = [ist.getUTCFullYear(), ist.getUTCMonth() + 1];
  }
  const { start, end } = monthRange(year, month);
  const f = filtersOf(req.query);
  const cond = [Prisma.sql`e."expenseDate" BETWEEN ${start} AND ${end}`];
  if (f.driverId) cond.push(Prisma.sql`e."addedBy" = ${f.driverId}`);
  if (f.categoryId) cond.push(Prisma.sql`e."expenseCategoryId" = ${f.categoryId}`);
  if (f.expenseType) cond.push(Prisma.sql`e."categoryName" = ${f.expenseType}`);
  if (f.vehicleId) cond.push(Prisma.sql`t."vehicleId" = ${f.vehicleId}`);
  if (f.companyId) cond.push(Prisma.sql`t."companyId" = ${f.companyId}`);
  const needTrip = f.vehicleId || f.companyId;

  // One grouped query in the DB: IST day + type
  const [grouped, categories] = await Promise.all([
    prisma.$queryRaw(Prisma.sql`
      SELECT to_char((e."expenseDate" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
             COALESCE(e."categoryName", 'Other') AS type,
             SUM(e."amount")::float AS amount,
             COUNT(*)::int AS count
      FROM "TripExpense" e
      ${needTrip ? Prisma.sql`JOIN "Trip" t ON t."id" = e."tripId"` : Prisma.empty}
      WHERE ${Prisma.join(cond, " AND ")}
      GROUP BY 1, 2
      ORDER BY 1, 2`),
    prisma.expenseCategory.findMany({
      where: { isDeleted: false, status: "ACTIVE" },
      select: { categoryName: true },
      orderBy: { categoryName: "asc" },
    }),
  ]);

  // Columns: every active type + any old type that has data (only the chosen type when filtered)
  const types = f.expenseType
    ? [f.expenseType]
    : [...new Set([...categories.map((c) => c.categoryName), ...grouped.map((g) => g.type)])];

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const byDay = {};
  for (const g of grouped) {
    byDay[g.day] = byDay[g.day] || {};
    byDay[g.day][g.type] = g.amount;
  }

  const typeTotals = Object.fromEntries(types.map((t) => [t, 0]));
  const rows = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const day = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const amounts = Object.fromEntries(types.map((t) => [t, byDay[day]?.[t] || 0]));
    const total = Object.values(amounts).reduce((a, b) => a + b, 0);
    types.forEach((t) => (typeTotals[t] += amounts[t]));
    rows.push({ date: day, amounts, total });
  }

  return ApiResponse.success(res, 200, "Monthly expense report fetched.", {
    month: `${year}-${String(month).padStart(2, "0")}`,
    filters: activeFilters(f),
    types,
    rows,
    totals: {
      byType: typeTotals,
      grandTotal: Object.values(typeTotals).reduce((a, b) => a + b, 0),
      count: grouped.reduce((a, g) => a + g.count, 0),
    },
  });
});

/* ── 3 + 4. Trip based reports ───────────────────────────── */

// Trips with any activity in the range (gate-in or gate-out inside it)
const tripsInRange = (start, end, f = {}) =>
  prisma.trip.findMany({
    where: {
      status: { not: "CANCELLED" },
      ...(f.driverId ? { driverId: f.driverId } : {}),
      ...(f.vehicleId ? { vehicleId: f.vehicleId } : {}),
      ...(f.companyId ? { companyId: f.companyId } : {}),
      OR: [{ gateInAt: { gte: start, lte: end } }, { gateOutAt: { gte: start, lte: end } }],
    },
    select: TRIP_SELECT,
    orderBy: { gateInAt: "desc" },
  });

export const getDelayedTripsReport = asyncHandler(async (req, res) => {
  await applySlaLimits(STAGES);
  const { start, end } = resolveRange(req.query);
  const pg = pageOf(req.query);
  const f = filtersOf(req.query);

  const trips = await tripsInRange(start, end, f);
  const delayed = trips
    .map((t) => ({ t, a: analyseTrip(t) }))
    .filter(({ t, a }) => !a.onTime || t.delayReason);

  const pageItems = pg.isPagination ? delayed.slice(pg.skip, pg.skip + pg.limit) : delayed;
  const names = await lookups({
    userIds: pageItems.map(({ t }) => t.driverId),
    vehicleIds: pageItems.map(({ t }) => t.vehicleId),
    customerIds: pageItems.map(({ t }) => t.customerId),
  });

  // Which stage is late most often
  const stageCounts = Object.fromEntries(STAGES.map((s) => [s.label, 0]));
  delayed.forEach(({ a }) => a.lateStages.forEach((l) => (stageCounts[l] += 1)));

  return ApiResponse.success(
    res, 200, "Delayed trips fetched.",
    pageItems.map(({ t, a }) => tripRow(t, a, names)),
    {
      range: { startDate: start, endDate: end },
      filters: activeFilters(f),
      summary: {
        totalTrips: trips.length,
        delayedTrips: delayed.length,
        delayedPct: trips.length ? Math.round((delayed.length / trips.length) * 100) : 0,
        travelDelayed: delayed.filter(({ a }) => a.travelDelayMins > 0).length,
        avgTravelDelayMins: avg(delayed.map(({ a }) => a.travelDelayMins).filter((m) => m > 0)),
        lateByStage: stageCounts,
      },
      pagination: pageMeta(pg, delayed.length),
    },
  );
});

const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);

export const getTripPerformanceReport = asyncHandler(async (req, res) => {
  await applySlaLimits(STAGES);
  const { start, end } = resolveRange(req.query);
  const pg = pageOf(req.query);
  const f = filtersOf(req.query);

  const trips = await tripsInRange(start, end, f);
  const analysed = trips.map((t) => ({ t, a: analyseTrip(t) }));

  // Driver-wise
  const drivers = {};
  for (const { t, a } of analysed) {
    const d = (drivers[t.driverId] = drivers[t.driverId] || { driverId: t.driverId, trips: 0, onTime: 0, travel: [], delay: [] });
    d.trips += 1;
    if (a.onTime) d.onTime += 1;
    if (a.actualMins != null) d.travel.push(a.actualMins);
    if (a.travelDelayMins) d.delay.push(a.travelDelayMins);
  }

  const pageItems = pg.isPagination ? analysed.slice(pg.skip, pg.skip + pg.limit) : analysed;
  const names = await lookups({
    userIds: [...pageItems.map(({ t }) => t.driverId), ...Object.keys(drivers)],
    vehicleIds: pageItems.map(({ t }) => t.vehicleId),
    customerIds: pageItems.map(({ t }) => t.customerId),
  });

  const stageSummary = STAGES.map((s, i) => {
    const mins = analysed.map(({ a }) => a.stages[i].minutes).filter((m) => m != null);
    const late = mins.filter((m) => m > s.limit).length;
    return {
      key: s.key, label: s.label, owner: s.owner, limit: s.limit,
      count: mins.length,
      avgMinutes: avg(mins),
      maxMinutes: mins.length ? Math.max(...mins) : 0,
      late,
      onTimePct: mins.length ? Math.round(((mins.length - late) / mins.length) * 100) : null,
    };
  });

  const onTime = analysed.filter(({ a }) => a.onTime).length;
  const delivered = analysed.filter(({ a }) => a.actualMins != null);

  return ApiResponse.success(
    res, 200, "Trip performance fetched.",
    pageItems.map(({ t, a }) => tripRow(t, a, names)),
    {
      range: { startDate: start, endDate: end },
      filters: activeFilters(f),
      summary: {
        totalTrips: analysed.length,
        completedTrips: analysed.filter(({ t }) => t.status === "TRIP_COMPLETE").length,
        onTimeTrips: onTime,
        onTimePct: analysed.length ? Math.round((onTime / analysed.length) * 100) : 0,
        avgFactoryMins: avg(analysed.map(({ a }) => a.factoryMins).filter((m) => m != null)),
        avgTravelMins: avg(delivered.map(({ a }) => a.actualMins)),
        avgPlannedMins: avg(delivered.map(({ a }) => a.plannedMins).filter((m) => m != null)),
        stages: stageSummary,
      },
      drivers: Object.values(drivers)
        .map((d) => ({
          driverId: d.driverId,
          driverName: userName(names.users, d.driverId),
          trips: d.trips,
          onTimeTrips: d.onTime,
          onTimePct: Math.round((d.onTime / d.trips) * 100),
          avgTravelMins: avg(d.travel),
          avgDelayMins: avg(d.delay),
        }))
        .sort((x, y) => y.trips - x.trips),
      pagination: pageMeta(pg, analysed.length),
    },
  );
});

export { istDay, analyseTrip, lookups, STAGES, TRIP_SELECT, minsBetween, userName };
