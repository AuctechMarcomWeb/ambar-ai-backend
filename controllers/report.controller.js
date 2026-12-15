/**
 * Report Controller — Admin / Director dashboard + reports.
 *
 * GET /api/v1/reports/dashboard?range=today|7d|30d   (or startDate & endDate ISO)
 *     optional: recentLimit (default 15), slaLimit (default 20) — max 100
 *
 * live   → current position (independent of range): at gate, inside, on road, by status
 * period → range me kya hua: arrived, gate-in, assigned, loaded, billed, gate-out, completed
 * sla    → currently overdue stages (owner + minutes overdue)
 * recent → latest trip activity (audit trail)
 * trend  → day-wise arrived / completed (range ke andar, max 31 din)
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const INSIDE = ["GATE_IN_COMPLETE", "TRIP_ASSIGNED", "LOADING_COMPLETE", "BILL_GENERATED"];
const ON_ROAD = ["GATE_OUT_COMPLETE", "IN_TRANSIT", "ARRIVED_AT_CUSTOMER", "UNLOADING_COMPLETE", "RETURN_TO_FACTORY"];
const CLOSED = ["TRIP_COMPLETE", "CANCELLED"];

// Stage SLA (minutes) — in sync with the app's FLOWS.Outward.sla
const SLA = [
  { status: "ARRIVED_AT_FACTORY", since: "arrivedAtFactoryAt", limit: 30,  stage: "Waiting at gate",      owner: "Gate" },
  { status: "GATE_IN_COMPLETE",   since: "gateInAt",           limit: 30,  stage: "Awaiting allocation",  owner: "Transport Manager" },
  { status: "TRIP_ASSIGNED",      since: "assignedAt",         limit: 180, stage: "Loading",              owner: "Dispatch Manager" },
  { status: "LOADING_COMPLETE",   since: "loadingAt",          limit: 30,  stage: "Bill pending",         owner: "Accounts" },
  { status: "BILL_GENERATED",     since: "billGeneratedAt",    limit: 30,  stage: "Ready for exit",       owner: "Gate" },
];

const DAY = 24 * 60 * 60 * 1000;

function resolveRange(query) {
  const now = new Date();
  if (query.startDate || query.endDate) {
    const start = query.startDate ? new Date(query.startDate) : new Date(0);
    const end = query.endDate ? new Date(query.endDate) : now;
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new ApiError(400, "Invalid startDate / endDate.");
    }
    if (start > end) throw new ApiError(400, "startDate must be before endDate.");
    return { start, end, key: "custom" };
  }
  const key = ["today", "7d", "30d"].includes(query.range) ? query.range : "today";
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (key === "7d") start.setTime(start.getTime() - 6 * DAY);
  if (key === "30d") start.setTime(start.getTime() - 29 * DAY);
  return { start, end: now, key };
}

const between = (start, end) => ({ gte: start, lte: end });
const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

export const getDashboardReport = asyncHandler(async (req, res) => {
  const { start, end, key } = resolveRange(req.query);
  const now = new Date();
  const inRange = between(start, end);
  // "View all" screens: zyada items (max 100)
  const clampLimit = (v, def) => Math.min(Math.max(parseInt(v, 10) || def, 1), 100);
  const recentLimit = clampLimit(req.query.recentLimit, 15);
  const slaLimit = clampLimit(req.query.slaLimit, 20);

  const [
    statusGroups,
    openByMovement,
    arrived, gateIn, assigned, loaded, billed, gateOut, completed,
    periodByMovement,
    expenseAgg,
    slaCandidates,
    recentLogs,
    trendArrived,
    trendCompleted,
  ] = await Promise.all([
    prisma.trip.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.trip.groupBy({
      by: ["movementCategory"],
      where: { status: { notIn: CLOSED } },
      _count: { _all: true },
    }),
    prisma.trip.count({ where: { arrivedAtFactoryAt: inRange } }),
    prisma.trip.count({ where: { gateInAt: inRange } }),
    prisma.trip.count({ where: { assignedAt: inRange } }),
    prisma.trip.count({ where: { loadingAt: inRange } }),
    prisma.trip.count({ where: { billGeneratedAt: inRange } }),
    prisma.trip.count({ where: { gateOutAt: inRange } }),
    prisma.trip.count({ where: { tripCompleteAt: inRange } }),
    prisma.trip.groupBy({
      by: ["movementCategory"],
      where: { gateInAt: inRange },
      _count: { _all: true },
    }),
    prisma.tripExpense.aggregate({
      where: { expenseDate: inRange },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.trip.findMany({
      where: { status: { in: SLA.map((s) => s.status) } },
      select: {
        id: true, tripNumber: true, vehicleRegNo: true, status: true, movementCategory: true,
        arrivedAtFactoryAt: true, gateInAt: true, assignedAt: true, loadingAt: true, billGeneratedAt: true,
        delayAcknowledgedAt: true, delayReason: true, createdAt: true,
      },
    }),
    prisma.tripLog.findMany({
      orderBy: { performedAt: "desc" },
      take: recentLimit,
      include: { trip: { select: { tripNumber: true, vehicleRegNo: true } } },
    }),
    prisma.trip.findMany({ where: { arrivedAtFactoryAt: inRange }, select: { arrivedAtFactoryAt: true } }),
    prisma.trip.findMany({ where: { tripCompleteAt: inRange }, select: { tripCompleteAt: true } }),
  ]);

  // ── live
  const statusCounts = Object.fromEntries(statusGroups.map((g) => [g.status, g._count._all]));
  const sum = (list) => list.reduce((n, s) => n + (statusCounts[s] || 0), 0);
  const movementCount = (groups) => {
    const m = Object.fromEntries(groups.map((g) => [g.movementCategory || "UNSET", g._count._all]));
    return { outward: m.OUTLOADING || 0, inward: m.INLOADING || 0, unset: m.UNSET || 0 };
  };

  const live = {
    atGate: statusCounts.ARRIVED_AT_FACTORY || 0,
    inside: sum(INSIDE),
    onRoad: sum(ON_ROAD),
    open: Object.entries(statusCounts)
      .filter(([s]) => !CLOSED.includes(s))
      .reduce((n, [, c]) => n + c, 0),
    totalTrips: Object.values(statusCounts).reduce((n, c) => n + c, 0),
    ...movementCount(openByMovement),
    statusCounts,
  };

  // ── sla
  const slaItems = slaCandidates
    .map((t) => {
      const rule = SLA.find((s) => s.status === t.status);
      const since = t[rule.since] || t.createdAt;
      const minutes = Math.max(0, Math.round((now - new Date(since)) / 60000));
      return {
        tripId: t.id,
        tripNumber: t.tripNumber,
        vehicleRegNo: t.vehicleRegNo,
        movementCategory: t.movementCategory,
        status: t.status,
        stage: rule.stage,
        owner: rule.owner,
        minutes,
        limit: rule.limit,
        acknowledged: Boolean(t.delayAcknowledgedAt && new Date(t.delayAcknowledgedAt) >= new Date(since)),
        delayReason: t.delayReason || null,
      };
    })
    .filter((i) => i.minutes > i.limit)
    .sort((a, b) => b.minutes - b.limit - (a.minutes - a.limit));

  // ── recent (performer names)
  const performerIds = [...new Set(recentLogs.map((l) => l.performedBy).filter(Boolean))];
  const performers = performerIds.length
    ? await prisma.user.findMany({ where: { id: { in: performerIds } }, select: { id: true, name: true, roles: true } })
    : [];
  const performerMap = Object.fromEntries(performers.map((u) => [u.id, u]));
  const recent = recentLogs.map((l) => ({
    id: l.id,
    tripId: l.tripId,
    action: l.action,
    note: l.note,
    performedAt: l.performedAt,
    tripNumber: l.trip?.tripNumber || null,
    vehicleRegNo: l.trip?.vehicleRegNo || null,
    performer: performerMap[l.performedBy]
      ? { id: l.performedBy, name: performerMap[l.performedBy].name, roles: performerMap[l.performedBy].roles }
      : { id: l.performedBy, name: "Unknown", roles: [] },
  }));

  // ── trend (day-wise, max 31 days)
  const days = [];
  const firstDay = new Date(Math.max(start.getTime(), end.getTime() - 30 * DAY));
  firstDay.setHours(0, 0, 0, 0);
  for (let d = new Date(firstDay); d <= end; d = new Date(d.getTime() + DAY)) {
    days.push({ date: dayKey(d), arrived: 0, completed: 0 });
  }
  const byDay = Object.fromEntries(days.map((d) => [d.date, d]));
  trendArrived.forEach((t) => { const k = dayKey(t.arrivedAtFactoryAt); if (byDay[k]) byDay[k].arrived += 1; });
  trendCompleted.forEach((t) => { const k = dayKey(t.tripCompleteAt); if (byDay[k]) byDay[k].completed += 1; });

  return ApiResponse.success(res, 200, "Dashboard report fetched.", {
    range: { key, startDate: start, endDate: end },
    generatedAt: now,
    live,
    period: {
      arrived, gateIn, assigned, loaded, billed, gateOut, completed,
      ...movementCount(periodByMovement),
      expenseTotal: expenseAgg._sum.amount || 0,
      expenseCount: expenseAgg._count._all || 0,
    },
    sla: {
      overdue: slaItems.length,
      unacknowledged: slaItems.filter((i) => !i.acknowledged).length,
      items: slaItems.slice(0, slaLimit),
    },
    recent,
    trend: days,
  });
});
