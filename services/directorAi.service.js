/**
 * Director AI assistant — Claude (Anthropic) and Gemini (Google).
 *
 * Fast by design: one model call per question, no database round-trips from
 * the model. The server builds a compact data snapshot (live trips, last 31
 * days of trips and expenses, totals already computed) and caches it for
 * 2 minutes; the snapshot goes in the system prompt (prompt-cached on Claude),
 * so follow-up questions inside that window reuse it.
 *
 * Env (set at least one key):
 *   ANTHROPIC_API_KEY   Claude Console API key
 *   GEMINI_API_KEY      Google AI Studio API key
 *   AI_PROVIDER         auto (default) | anthropic | gemini
 *                       auto = Claude first, Gemini if Claude fails; whichever has a key
 *   AI_MODEL            Claude model, default claude-opus-5-5
 *   AI_EFFORT           Claude effort: low | medium | high (default low = fastest)
 *   AI_FAST             true → Claude fast mode (up to 2.5× faster output, 2× price)
 *   GEMINI_MODEL        default gemini-3.8-flash
 *   GEMINI_FALLBACK_MODELS  tried in order when the main model is busy/down
 *                       (comma list, default gemini-3.5-flash-lite)
 *   GEMINI_BASE_URL     optional (proxy)
 */
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI, ApiError as GeminiApiError } from "@google/genai";
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { getSlaTimes } from "./slaTime.service.js";
import {
  analyseTrip,
  lookups,
  STAGES,
  TRIP_SELECT,
  istDay,
  minsBetween,
  userName,
} from "../controllers/tripReport.controller.js";

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const IST_MS = 330 * MIN;
const SNAPSHOT_TTL = 2 * MIN;
const WINDOW_DAYS = 31;
const MAX_TRIPS = 400;
const MAX_EXPENSE_LINES = 300;

const env = (k) => process.env[k]?.trim() || "";
const CLAUDE_MODEL = env("AI_MODEL") || "claude-opus-5-5";
const EFFORT = ["low", "medium", "high"].includes(env("AI_EFFORT")) ? env("AI_EFFORT") : "low";
const FAST = env("AI_FAST").toLowerCase() === "true";
const GEMINI_MODEL = env("GEMINI_MODEL") || "gemini-3.8-flash";
const GEMINI_MODELS = [
  GEMINI_MODEL,
  ...(env("GEMINI_FALLBACK_MODELS") || "gemini-3.5-flash-lite").split(",").map((m) => m.trim()),
].filter((m, i, a) => m && a.indexOf(m) === i);
// Busy / overloaded / quota for that one model → try the next Gemini model
const GEMINI_RETRY_STATUS = new Set([429, 500, 503, 504]);

const hasClaude = () => Boolean(env("ANTHROPIC_API_KEY"));
const hasGemini = () => Boolean(env("GEMINI_API_KEY"));

// Order to try: AI_PROVIDER forces one; auto = Claude then Gemini (only those with a key)
function providerOrder() {
  const want = env("AI_PROVIDER").toLowerCase();
  if (want === "anthropic" || want === "claude") return hasClaude() ? ["anthropic"] : [];
  if (want === "gemini" || want === "google") return hasGemini() ? ["gemini"] : [];
  return [hasClaude() && "anthropic", hasGemini() && "gemini"].filter(Boolean);
}

let claude = null;
let gemini = null;
const getClaude = () => (claude ||= new Anthropic({ timeout: 60 * 1000, maxRetries: 1 }));
const getGemini = () =>
  (gemini ||= new GoogleGenAI({
    apiKey: env("GEMINI_API_KEY"),
    ...(env("GEMINI_BASE_URL") ? { httpOptions: { baseUrl: env("GEMINI_BASE_URL") } } : {}),
  }));

/* ── formatting helpers (IST, compact) ─────────────────────── */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const istTime = (d) => {
  if (!d) return "-";
  const x = new Date(new Date(d).getTime() + IST_MS);
  const hh = String(x.getUTCHours()).padStart(2, "0");
  const mm = String(x.getUTCMinutes()).padStart(2, "0");
  return `${String(x.getUTCDate()).padStart(2, "0")} ${MON[x.getUTCMonth()]} ${hh}:${mm}`;
};
const dur = (m) => {
  if (m === null || m === undefined) return "-";
  const v = Math.max(0, Math.round(m));
  const h = Math.floor(v / 60);
  return h ? `${h}h${v % 60 ? `${v % 60}m` : ""}` : `${v}m`;
};
const rs = (n) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;
const clean = (v) => String(v ?? "-").replace(/[|\n\r]+/g, " ").trim() || "-";
const sumBy = (rows, key, val) => {
  const out = {};
  for (const r of rows) {
    const k = key(r);
    out[k] = (out[k] || 0) + val(r);
  }
  return Object.entries(out).sort((a, b) => b[1] - a[1]);
};

const OPEN_SINCE = {
  ARRIVED_AT_FACTORY: "arrivedAtFactoryAt",
  GATE_IN_COMPLETE: "gateInAt",
  TRIP_ASSIGNED: "assignedAt",
  LOADING_COMPLETE: "loadingAt",
  BILL_GENERATED: "billGeneratedAt",
  GATE_OUT_COMPLETE: "gateOutAt",
  IN_TRANSIT: "inTransitAt",
  ARRIVED_AT_CUSTOMER: "arrivedAtCustomerAt",
  UNLOADING_COMPLETE: "unloadingAt",
  RETURN_TO_FACTORY: "returnToFactoryAt",
};
const SLA_KEY_BY_STATUS = {
  ARRIVED_AT_FACTORY: "gate",
  GATE_IN_COMPLETE: "assign",
  TRIP_ASSIGNED: "loading",
  LOADING_COMPLETE: "billing",
  BILL_GENERATED: "exit",
};
const CLOSED = ["TRIP_COMPLETE", "CANCELLED"];
const RETURNING = ["UNLOADING_COMPLETE", "RETURN_TO_FACTORY"];

/* ── snapshot ──────────────────────────────────────────────── */
let snap = null;
let snapAt = 0;
let building = null;

async function buildSnapshot() {
  const now = new Date();
  const from = new Date(now.getTime() - WINDOW_DAYS * DAY);
  const todayKey = istDay(now);
  const weekFrom = now.getTime() - 7 * DAY;

  const [trips, expenses, vehicles, sla, visits] = await Promise.all([
    prisma.trip.findMany({
      where: { OR: [{ createdAt: { gte: from } }, { status: { notIn: CLOSED } }] },
      select: TRIP_SELECT,
      orderBy: { createdAt: "desc" },
      take: MAX_TRIPS,
    }),
    prisma.tripExpense.findMany({
      where: { expenseDate: { gte: from } },
      select: { amount: true, categoryName: true, description: true, expenseDate: true, tripId: true, addedBy: true, createdAt: true },
      orderBy: { expenseDate: "desc" },
    }),
    prisma.vehicle.findMany({
      where: { isDeleted: false },
      select: {
        id: true, registrationNumber: true, vehicleType: true, currentAvailability: true, operationalStatus: true,
        insuranceExpiry: true, fitnessExpiry: true, pucExpiry: true, permitExpiry: true, rcExpiry: true,
      },
    }),
    getSlaTimes(),
    // Visitor / other vehicles at the gate (not company trips)
    prisma.gateVisit.findMany({
      where: { OR: [{ entryAt: { gte: from } }, { status: "INSIDE" }] },
      select: { visitNumber: true, vehicleRegNo: true, vehicleType: true, driverName: true, businessName: true,
                purpose: true, entryAt: true, exitAt: true, status: true },
      orderBy: { entryAt: "desc" },
      take: 300,
    }).catch(() => []),
  ]);

  const names = await lookups({
    userIds: [...trips.map((t) => t.driverId), ...expenses.map((e) => e.addedBy)],
    customerIds: trips.map((t) => t.customerId),
    vehicleIds: trips.map((t) => t.vehicleId),
  });
  const tripById = Object.fromEntries(trips.map((t) => [t.id, t]));
  const vehNo = (t) => names.vehicles[t.vehicleId]?.registrationNumber || t.vehicleRegNo || "-";
  const cust = (t) => names.customers[t.customerId]?.partyName || "-";
  const drv = (id) => userName(names.users, id);
  const slaMin = Object.fromEntries(sla.map((s) => [s.key, s.minutes]));

  // Analyse every trip once
  const rows = trips.map((t) => ({ t, a: analyseTrip(t) }));

  // ── open trips (live position)
  const open = rows.filter(({ t }) => !CLOSED.includes(t.status));
  const openLines = open.map(({ t }) => {
    const sinceField = OPEN_SINCE[t.status];
    const since = (sinceField && t[sinceField]) || t.createdAt;
    const age = minsBetween(since, now);
    const limit = slaMin[SLA_KEY_BY_STATUS[t.status]];
    const late = limit && age > limit ? ` LATE by ${dur(age - limit)} (limit ${dur(limit)})` : limit ? ` (limit ${dur(limit)})` : "";
    const ack = t.delayAcknowledgedAt ? ` reason: ${clean(t.delayReason)}` : "";
    const ret = RETURNING.includes(t.status) && t.unloadingAt
      ? ` | returning: ${dur(minsBetween(t.unloadingAt, now))} since unloading, ${t.returnToFactoryAt ? `return started ${istTime(t.returnToFactoryAt)}` : "return NOT started yet"}`
      : "";
    return [t.tripNumber, vehNo(t), drv(t.driverId), cust(t), t.movementCategory === "INLOADING" ? "IN" : "OUT",
      t.status, `in status ${dur(age)}${late}${ack}${ret}`].map(clean).join(" | ");
  });

  // ── all trips in window (one line each)
  const tripLines = rows.map(({ t, a }) => {
    const st = a.stages.map((s) => `${s.key}:${s.minutes == null ? "-" : dur(s.minutes)}${s.late ? "!" : ""}`).join(",");
    const road = a.plannedMins != null || a.actualMins != null
      ? `road plan ${dur(a.plannedMins)} act ${dur(a.actualMins)}${a.travelDelayMins ? ` (+${dur(a.travelDelayMins)})` : ""}`
      : "road -";
    return [t.tripNumber, istTime(t.gateInAt || t.arrivedAtFactoryAt || t.createdAt), vehNo(t), drv(t.driverId), cust(t),
      t.movementCategory === "INLOADING" ? "IN" : "OUT", t.status, t.distance ? `${t.distance}km` : "-", st, road,
      `factory ${dur(a.factoryMins)}`,
      `unload ${dur(minsBetween(t.arrivedAtCustomerAt, t.unloadingAt))}`,
      a.ret ? `return ${a.ret.state === "RETURNING" ? "on the way" : "done"} ${dur(a.ret.totalMins)}${a.ret.travelMins != null ? ` (road ${dur(a.ret.travelMins)})` : ""}${a.ret.delayMins ? ` LATE +${dur(a.ret.delayMins)}` : ""}` : "return -",
      a.onTime ? "on-time" : "LATE", t.delayReason ? `reason: ${t.delayReason}` : ""]
      .map(clean).join(" | ");
  });

  // ── return journeys (starts at unloading)
  const returning = rows.filter(({ a }) => a.ret?.state === "RETURNING");
  const returned = rows.filter(({ a }) => a.ret?.state === "RETURNED" && a.ret.totalMins != null);
  const avgOf = (list) => (list.length ? list.reduce((x, y) => x + y, 0) / list.length : null);
  const retByDriver = {};
  for (const { t, a } of returned) (retByDriver[t.driverId] = retByDriver[t.driverId] || []).push(a.ret.totalMins);
  const returnLines = [
    `Returning now: ${returning.length}${returning.length ? " — " + returning.map(({ t, a }) =>
      `${t.tripNumber} ${vehNo(t)} ${drv(t.driverId)} ${dur(a.ret.totalMins)} since unloading${a.ret.plannedMins != null ? ` (expected ${dur(a.ret.plannedMins)})` : ""}${a.ret.delayMins ? ` LATE by ${dur(a.ret.delayMins)}` : ""}${a.ret.startedReturn ? "" : " (return not started)"}`).join("; ") : ""}`,
    `Late returns (over expected = planned road time + ${15}m grace): ${rows.filter(({ a }) => a.returnDelayMins > 0).length} trips — ` +
      (rows.filter(({ a }) => a.returnDelayMins > 0).slice(0, 15)
        .map(({ t, a }) => `${t.tripNumber} ${vehNo(t)} ${drv(t.driverId)} +${dur(a.returnDelayMins)}${a.ret.state === "RETURNING" ? " (still on the way)" : ""}`).join("; ") || "none"),
    `Returned (last ${WINDOW_DAYS} days): ${returned.length} trips, avg return ${dur(avgOf(returned.map(({ a }) => a.ret.totalMins)))}, ` +
      `avg start delay ${dur(avgOf(returned.map(({ a }) => a.ret.startDelayMins).filter((m) => m != null)))}, ` +
      `avg return road ${dur(avgOf(returned.map(({ a }) => a.ret.travelMins).filter((m) => m != null)))}`,
    `Slowest returns: ${[...returned].sort((x, y) => y.a.ret.totalMins - x.a.ret.totalMins).slice(0, 5)
      .map(({ t, a }) => `${t.tripNumber} ${vehNo(t)} ${drv(t.driverId)} ${dur(a.ret.totalMins)}`).join("; ") || "none"}`,
    `Avg return by driver: ${Object.entries(retByDriver).map(([id, l]) => `${drv(id)} ${dur(avgOf(l))} (${l.length})`).join("; ") || "none"}`,
  ];

  // ── gate visitors (non-trip vehicles)
  const inside = visits.filter((v) => v.status === "INSIDE");
  const visitToday = visits.filter((v) => istDay(v.entryAt) === todayKey);
  const visitLines = [
    `Inside now: ${inside.length}${inside.length ? " — " + inside.slice(0, 30).map((v) =>
      `${v.vehicleRegNo} (${clean(v.businessName)}${v.purpose ? `, ${clean(v.purpose)}` : ""}) since ${istTime(v.entryAt)}`).join("; ") : ""}`,
    `Today: ${visitToday.length} entries, ${visitToday.filter((v) => v.exitAt).length} exited. Last ${WINDOW_DAYS} days: ${visits.length} entries.`,
    `By business: ${sumBy(visits, (v) => clean(v.businessName) || "-", () => 1).slice(0, 20).map(([k, n]) => `${k} ${n}`).join("; ") || "none"}`,
  ];

  // ── expenses
  const exp = expenses.map((e) => ({
    ...e,
    amount: Number(e.amount) || 0,
    type: e.categoryName || "Other",
    day: istDay(e.expenseDate),
    driver: drv(e.addedBy),
    vehicle: tripById[e.tripId] ? vehNo(tripById[e.tripId]) : "-",
    trip: tripById[e.tripId]?.tripNumber || "-",
    // added after unloading = spent on the return journey
    leg: (() => {
      const t = tripById[e.tripId];
      if (!t || t.movementCategory === "INLOADING" || !t.unloadingAt) return "onward";
      return new Date(e.createdAt) >= new Date(t.unloadingAt) ? "return" : "onward";
    })(),
  }));
  const total = (list) => list.reduce((n, e) => n + e.amount, 0);
  const expToday = exp.filter((e) => e.day === todayKey);
  const expWeek = exp.filter((e) => new Date(e.expenseDate).getTime() >= weekFrom);
  const fmtPairs = (pairs, max = 30) => pairs.slice(0, max).map(([k, v]) => `${k}: ${rs(v)}`).join("; ") || "none";

  // ── drivers (window)
  const drivers = {};
  for (const { t, a } of rows) {
    if (!t.driverId) continue;
    const d = (drivers[t.driverId] = drivers[t.driverId] || { trips: 0, onTime: 0, delay: 0, lateTrips: 0 });
    d.trips += 1;
    if (a.onTime) d.onTime += 1;
    else d.lateTrips += 1;
    d.delay += a.travelDelayMins + a.stageDelayMins + (a.returnDelayMins || 0);
  }
  const expByDriver = Object.fromEntries(sumBy(exp, (e) => e.addedBy, (e) => e.amount));
  const driverLines = Object.entries(drivers)
    .sort((x, y) => y[1].trips - x[1].trips)
    .map(([id, d]) =>
      `${drv(id)} | trips ${d.trips} | on-time ${Math.round((d.onTime / d.trips) * 100)}% | late ${d.lateTrips} | total delay ${dur(d.delay)} | expenses ${rs(expByDriver[id])}`);

  // ── stages (window)
  const stageLines = STAGES.map((s, i) => {
    const mins = rows.map(({ a }) => a.stages[i].minutes).filter((m) => m != null);
    const late = mins.filter((m) => m > s.limit).length;
    const avg = mins.length ? mins.reduce((x, y) => x + y, 0) / mins.length : null;
    return `${s.label} (${s.owner}) | limit ${dur(s.limit)} | trips ${mins.length} | avg ${dur(avg)} | late ${late}`;
  });

  // ── period counts
  const inPeriod = (d, fromMs) => d && new Date(d).getTime() >= fromMs;
  const todayStart = new Date(`${todayKey}T00:00:00.000Z`).getTime() - IST_MS;
  const period = (fromMs) => ({
    arrived: trips.filter((t) => inPeriod(t.arrivedAtFactoryAt || t.gateInAt, fromMs)).length,
    gateOut: trips.filter((t) => inPeriod(t.gateOutAt, fromMs)).length,
    completed: trips.filter((t) => inPeriod(t.tripCompleteAt, fromMs)).length,
    late: rows.filter(({ t, a }) => inPeriod(t.gateInAt || t.createdAt, fromMs) && !a.onTime).length,
  });
  const p = { today: period(todayStart), week: period(weekFrom), month: period(from.getTime()) };

  // ── vehicles
  const soon = now.getTime() + 30 * DAY;
  const expiring = vehicles.flatMap((v) =>
    [["Insurance", v.insuranceExpiry], ["Fitness", v.fitnessExpiry], ["PUC", v.pucExpiry], ["Permit", v.permitExpiry], ["RC", v.rcExpiry]]
      .filter(([, d]) => d && new Date(d).getTime() <= soon)
      .map(([k, d]) => `${v.registrationNumber} ${k} ${new Date(d) < now ? "EXPIRED" : "expires"} ${istDay(d)}`));
  const byAvail = sumBy(vehicles, (v) => v.currentAvailability, () => 1).map(([k, n]) => `${k} ${n}`).join(", ");

  const text = [
    `DATA SNAPSHOT — built ${istTime(now)} IST (today = ${todayKey}). Covers live trips + the last ${WINDOW_DAYS} days.`,
    `Stage codes: gate=waiting at gate, assign=vehicle allocation (Transport Manager), loading=loading/unloading (Dispatch), billing=bill & documents (Accounts), exit=final gate exit. "!" after a stage = late. OUT=outward (loading for customer), IN=inward (unloading).`,
    `Acknowledgement time (SLA) per stage: ${sla.map((s) => `${s.key} ${s.roleLabel} ${s.minutes}m`).join(", ")}.`,
    "",
    `## Counts`,
    `Today: arrived ${p.today.arrived}, gate-out ${p.today.gateOut}, completed ${p.today.completed}, late ${p.today.late}`,
    `Last 7 days: arrived ${p.week.arrived}, gate-out ${p.week.gateOut}, completed ${p.week.completed}, late ${p.week.late}`,
    `Last ${WINDOW_DAYS} days: trips ${rows.length}, arrived ${p.month.arrived}, gate-out ${p.month.gateOut}, completed ${p.month.completed}, late ${p.month.late}`,
    `Open now: ${open.length} (${sumBy(open, ({ t }) => t.status, () => 1).map(([k, n]) => `${k} ${n}`).join(", ") || "none"})`,
    "",
    `## Open trips now (trip | vehicle | driver | customer | OUT/IN | status | time in status)`,
    ...(openLines.length ? openLines : ["none"]),
    "",
    `## Expenses`,
    `Today ${rs(total(expToday))} (${expToday.length} entries) by type: ${fmtPairs(sumBy(expToday, (e) => e.type, (e) => e.amount))}`,
    `Last 7 days ${rs(total(expWeek))} by type: ${fmtPairs(sumBy(expWeek, (e) => e.type, (e) => e.amount))}`,
    `Last ${WINDOW_DAYS} days ${rs(total(exp))} (${exp.length} entries)`,
    `By type: ${fmtPairs(sumBy(exp, (e) => e.type, (e) => e.amount))}`,
    `By trip leg (onward = before unloading, return = on the way back): ${fmtPairs(sumBy(exp, (e) => e.leg, (e) => e.amount))}`,
    `By driver: ${fmtPairs(sumBy(exp, (e) => e.driver, (e) => e.amount))}`,
    `By vehicle: ${fmtPairs(sumBy(exp, (e) => e.vehicle, (e) => e.amount))}`,
    `By day: ${fmtPairs(sumBy(exp, (e) => e.day, (e) => e.amount).sort((a, b) => (a[0] < b[0] ? 1 : -1)), 31)}`,
    `Latest entries (date | driver | vehicle | trip | leg | type | amount | note):`,
    ...exp.slice(0, MAX_EXPENSE_LINES).map((e) =>
      [istTime(e.expenseDate), e.driver, e.vehicle, e.trip, e.leg, e.type, rs(e.amount), e.description].map(clean).join(" | ")),
    "",
    `## Drivers (last ${WINDOW_DAYS} days)`,
    ...(driverLines.length ? driverLines : ["none"]),
    "",
    `## Stage performance (last ${WINDOW_DAYS} days)`,
    ...stageLines,
    "",
    `## Return journeys (return time counts from unloading done until back at factory)`,
    ...returnLines,
    "",
    `## Gate visitors (other vehicles, not trips)`,
    ...visitLines,
    "",
    `## Vehicles: ${vehicles.length} total — ${byAvail || "none"}`,
    `Documents expired / expiring in 30 days: ${expiring.slice(0, 60).join("; ") || "none"}`,
    "",
    `## Trips (trip | gate-in | vehicle | driver | customer | OUT/IN | status | distance | stage times | road plan vs actual | time in factory | unloading time | return | result | delay reason)`,
    ...tripLines,
  ].join("\n");

  return { text, builtAt: now, trips: rows.length };
}

async function getSnapshot({ fresh = false } = {}) {
  if (!fresh && snap && Date.now() - snapAt < SNAPSHOT_TTL) return snap;
  if (!building) {
    building = buildSnapshot()
      .then((s) => {
        snap = s;
        snapAt = Date.now();
        return s;
      })
      .finally(() => {
        building = null;
      });
  }
  return building;
}

/* ── prompt + output format ────────────────────────────────── */
const SYSTEM = `You are the AI assistant inside Amber AI, a transport and gate operations app for a factory in India. You answer the company Director.

The Director asks about trips, vehicles, drivers, delays, stage times, unloading and return journeys (vehicles coming back to the factory and how long the return took), gate visitors, acknowledgement (SLA) times and driver expenses. Answer only from the DATA SNAPSHOT that follows; it is refreshed every 2 minutes. Never invent trips, names or numbers. If the answer is not in the snapshot (for example, older than its window), say so plainly and say what the snapshot does cover.

Language: reply in the language and script the Director used. Hinglish in Roman script gets Hinglish in Roman script; Hindi in Devanagari gets Hindi in Devanagari; English gets English. Questions may come from voice typing, so read past small spelling mistakes and match names loosely (vehicle numbers without spaces, partial driver names).

Style: lead with the direct answer in one or two short sentences, then only the detail that helps a decision. Money in rupees with Indian grouping (₹1,25,000). Times in IST. Durations like "2h 15m".

Fill the response fields:
- answer: the reply text, at most about 8 short lines. Plain text, line breaks allowed, no markdown tables.
- kpis: up to 4 headline numbers that answer the question (label, value, tone). tone: good, bad, warn or info. Empty list when no number matters.
- table: when the answer is a list (trips, drivers, expenses, vehicles), give it here: a short title, 2 to 6 columns, up to 20 rows of short strings. Otherwise null.
- followUps: 2 or 3 short next questions the Director may want, in the same language as the question.`;

const FORMAT = {
  type: "json_schema",
  schema: {
    type: "object",
    properties: {
      answer: { type: "string" },
      kpis: {
        type: "array",
        items: {
          type: "object",
          properties: {
            label: { type: "string" },
            value: { type: "string" },
            tone: { type: "string", enum: ["good", "bad", "warn", "info"] },
          },
          required: ["label", "value", "tone"],
          additionalProperties: false,
        },
      },
      table: {
        anyOf: [
          {
            type: "object",
            properties: {
              title: { type: "string" },
              columns: { type: "array", items: { type: "string" } },
              rows: { type: "array", items: { type: "array", items: { type: "string" } } },
            },
            required: ["title", "columns", "rows"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      followUps: { type: "array", items: { type: "string" } },
    },
    required: ["answer", "kpis", "table", "followUps"],
    additionalProperties: false,
  },
};

// Keep the shape the app expects even if a field is off
function tidy(out) {
  const str = (v) => (v === null || v === undefined ? "" : String(v));
  const table =
    out?.table && Array.isArray(out.table.columns) && Array.isArray(out.table.rows) && out.table.rows.length
      ? {
          title: str(out.table.title),
          columns: out.table.columns.map(str).slice(0, 6),
          rows: out.table.rows.slice(0, 20).map((r) => (Array.isArray(r) ? r.map(str).slice(0, 6) : [str(r)])),
        }
      : null;
  return {
    answer: str(out?.answer).trim(),
    kpis: (Array.isArray(out?.kpis) ? out.kpis : []).slice(0, 4).map((k) => ({
      label: str(k?.label),
      value: str(k?.value),
      tone: ["good", "bad", "warn", "info"].includes(k?.tone) ? k.tone : "info",
    })),
    table,
    followUps: (Array.isArray(out?.followUps) ? out.followUps : []).map(str).filter(Boolean).slice(0, 3),
  };
}

const NO_ANSWER = { answer: "No answer. Please try again.", kpis: [], table: null, followUps: [] };
const REFUSED = {
  answer: "Sorry, I can't answer that one. Please ask about trips, vehicles, drivers, delays or expenses.",
  kpis: [],
  table: null,
  followUps: [],
};
const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return text ? { ...NO_ANSWER, answer: text } : NO_ANSWER;
  }
};

// A provider error → { status, message } the Director can read; retryable = try the next provider
function describeError(provider, err) {
  const name = provider === "anthropic" ? "ANTHROPIC_API_KEY" : "GEMINI_API_KEY";
  const status = err?.status ?? null;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || [401, 403].includes(status)) {
    return { status: 503, message: `AI key is not valid. Check ${name} in the backend .env.` };
  }
  if (err instanceof Anthropic.RateLimitError || status === 429) {
    return { status: 429, message: "AI is busy right now. Please try again in a minute." };
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { status: 502, message: "Could not reach the AI service. Check the server's internet connection." };
  }
  return { status: 502, message: "AI could not answer right now. Please try again." };
}

async function askClaude(snapshot, history, question) {
  const response = await getClaude().beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: EFFORT, format: FORMAT },
    ...(FAST ? { speed: "fast" } : {}),
    system: [
      { type: "text", text: SYSTEM },
      { type: "text", text: snapshot.text, cache_control: { type: "ephemeral" } },
    ],
    messages: [...history.map((m) => ({ role: m.role, content: m.content })), { role: "user", content: question }],
  });
  if (response.stop_reason === "refusal") return { out: REFUSED, model: response.model };
  const text = response.content.find((b) => b.type === "text")?.text || "";
  return {
    out: parseJson(text),
    model: response.model,
    cachedTokens: response.usage?.cache_read_input_tokens || 0,
  };
}

async function askGemini(snapshot, history, question) {
  const request = {
    contents: [
      ...history.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      { role: "user", parts: [{ text: question }] },
    ],
    config: {
      systemInstruction: `${SYSTEM}\n\n${snapshot.text}`,
      responseMimeType: "application/json",
      responseJsonSchema: FORMAT.schema,
      maxOutputTokens: 8000,
    },
  };
  let lastErr = null;
  for (const model of GEMINI_MODELS) {
    let response;
    try {
      response = await getGemini().models.generateContent({ model, ...request });
    } catch (err) {
      lastErr = err;
      if (GEMINI_RETRY_STATUS.has(err?.status)) {
        console.warn(`Director AI: Gemini ${model} unavailable (${err.status}), trying next model`);
        continue;
      }
      throw err;
    }
    const text = response.text || "";
    if (!text && response.promptFeedback?.blockReason) return { out: REFUSED, model };
    return {
      out: parseJson(text),
      model: response.modelVersion || model,
      cachedTokens: response.usageMetadata?.cachedContentTokenCount || 0,
    };
  }
  throw lastErr;
}

const PROVIDERS = { anthropic: askClaude, gemini: askGemini };

/**
 * @param {string} question
 * @param {{role:'user'|'assistant', content:string}[]} history  earlier turns (oldest first)
 */
export async function askDirectorAi(question, history = [], { fresh = false } = {}) {
  const order = providerOrder();
  if (!order.length) {
    throw new ApiError(503, "AI assistant is not set up yet. Add ANTHROPIC_API_KEY or GEMINI_API_KEY in the backend .env and restart.");
  }
  const t0 = Date.now();
  const snapshot = await getSnapshot({ fresh });
  const tData = Date.now() - t0;
  const turns = history.slice(-6).map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) }));

  let lastError = null;
  for (const provider of order) {
    try {
      const r = await PROVIDERS[provider](snapshot, turns, question);
      return {
        ...tidy(r.out),
        meta: {
          ms: Date.now() - t0,
          dataMs: tData,
          snapshotAt: snapshot.builtAt,
          trips: snapshot.trips,
          provider,
          model: r.model,
          cachedTokens: r.cachedTokens || 0,
          ...(lastError ? { fallbackFrom: lastError.provider } : {}),
        },
      };
    } catch (err) {
      if (!(err instanceof Anthropic.APIError || err instanceof GeminiApiError || err?.status)) {
        console.error(`Director AI (${provider}) failed:`, err?.message);
      } else {
        console.error(`Director AI (${provider}) error:`, err.status, err.message);
      }
      lastError = { provider, ...describeError(provider, err) };
    }
  }
  throw new ApiError(lastError.status, lastError.message);
}

// Build the snapshot ahead of the first question (called when the Director opens the app)
export const warmDirectorAi = () => getSnapshot().then((s) => ({ snapshotAt: s.builtAt, trips: s.trips }));

export const directorAiConfigured = () => providerOrder().length > 0;
export const directorAiProviders = () => providerOrder();

// Debug / support: the exact data text the model sees
export const getDirectorSnapshotText = () => getSnapshot().then((s) => s.text);
