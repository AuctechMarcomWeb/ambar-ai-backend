/**
 * Acknowledgement (SLA) time per workflow stage, in minutes.
 * Admin sets them in Masters → Acknowledgement Time; the app, the dashboard
 * and the trip reports all read them from here. When a stage is late, its
 * owner must record a delay reason (acknowledge-delay).
 *
 * Values are cached for 60 s and the cache is cleared on every save.
 * If the table cannot be read, the defaults below are used.
 */
import prisma from "../config/db.js";

export const SLA_STAGES = [
  { key: "gate",    status: "ARRIVED_AT_FACTORY", role: "GATE",              roleLabel: "Gate",              stage: "Waiting at gate",           defaultMinutes: 30,  sortOrder: 1 },
  { key: "assign",  status: "GATE_IN_COMPLETE",   role: "TRANSPORT_MANAGER", roleLabel: "Transport Manager", stage: "Vehicle allocation",        defaultMinutes: 30,  sortOrder: 2 },
  { key: "loading", status: "TRIP_ASSIGNED",      role: "DISPATCH",          roleLabel: "Dispatch",          stage: "Loading / Unloading",       defaultMinutes: 180, sortOrder: 3 },
  { key: "billing", status: "LOADING_COMPLETE",   role: "ACCOUNT",           roleLabel: "Accounts",          stage: "Bill & documents",          defaultMinutes: 30,  sortOrder: 4 },
  { key: "exit",    status: "BILL_GENERATED",     role: "GATE",              roleLabel: "Gate",              stage: "Final gate exit",           defaultMinutes: 30,  sortOrder: 5 },
];

export const SLA_KEYS = SLA_STAGES.map((s) => s.key);

const TTL = 60 * 1000;
let cache = null;
let cacheAt = 0;

/** Full list: stage info + current minutes (DB value or default). */
export async function getSlaTimes() {
  if (cache && Date.now() - cacheAt < TTL) return cache;
  let rows = [];
  try {
    rows = await prisma.slaTime.findMany();
  } catch (err) {
    console.error("SlaTime read failed, using defaults:", err.message);
  }
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  cache = SLA_STAGES.map((s) => ({
    ...s,
    minutes: byKey[s.key]?.minutes ?? s.defaultMinutes,
    updatedAt: byKey[s.key]?.updatedAt ?? null,
    updatedBy: byKey[s.key]?.updatedBy ?? null,
  }));
  cacheAt = Date.now();
  return cache;
}

/** { gate: 30, assign: 30, loading: 180, billing: 30, exit: 30 } */
export async function getSlaMinutes() {
  const list = await getSlaTimes();
  return Object.fromEntries(list.map((s) => [s.key, s.minutes]));
}

/** Copy current minutes onto an array of stage rules that have `key` + `limit`. */
export async function applySlaLimits(rules) {
  const m = await getSlaMinutes();
  for (const r of rules) if (m[r.key] != null) r.limit = m[r.key];
  return rules;
}

/** Save [{ key, minutes }] and clear the cache. */
export async function saveSlaTimes(items, userId) {
  await prisma.$transaction(
    items.map(({ key, minutes }) =>
      prisma.slaTime.upsert({
        where: { key },
        update: { minutes, updatedBy: userId || null },
        create: { key, minutes, updatedBy: userId || null },
      }),
    ),
  );
  cache = null;
  return getSlaTimes();
}
