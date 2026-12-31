/**
 * Stage-wise timings of a trip, computed from its timestamps (no extra columns).
 * Every value is whole minutes, or null when either end is not recorded yet.
 * A stage still running (end not reached) is reported in `running` with the
 * minutes so far, so dashboards can show a live timer.
 *
 * Return journey:
 *   returnTotalMins      unloading done  → back at factory   (starts at unloading)
 *   returnStartDelayMins unloading done  → driver tapped "Start Return"
 *   returnTravelMins     "Start Return"  → back at factory
 */

const ms = (v) => {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};

const mins = (from, to) => {
  const a = ms(from);
  const b = ms(to);
  if (a == null || b == null || b < a) return null;
  return Math.round((b - a) / 60000);
};

// [key, start field, end field] in trip order
const STAGES = [
  ["gateWaitMins", "arrivedAtFactoryAt", "gateInAt"],
  ["assignWaitMins", "gateInAt", "assignedAt"],
  ["loadingMins", "assignedAt", "loadingAt"],
  ["billingMins", "loadingAt", "billGeneratedAt"],
  ["gateOutWaitMins", "billGeneratedAt", "gateOutAt"],
  ["transitMins", "gateOutAt", "arrivedAtCustomerAt"],
  ["unloadingMins", "arrivedAtCustomerAt", "unloadingAt"],
  ["returnStartDelayMins", "unloadingAt", "returnToFactoryAt"],
  ["returnTravelMins", "returnToFactoryAt", "tripCompleteAt"],
  ["returnTotalMins", "unloadingAt", "tripCompleteAt"],
  ["insideFactoryMins", "gateInAt", "gateOutAt"],
  ["totalMins", "arrivedAtFactoryAt", "tripCompleteAt"],
];

const CLOSED = ["TRIP_COMPLETE", "CANCELLED"];

export function computeTripTimings(trip, now = new Date()) {
  if (!trip) return null;
  const open = !CLOSED.includes(trip.status);
  const timings = { running: null };

  for (const [key, from, to] of STAGES) {
    timings[key] = mins(trip[from], trip[to]);
  }

  // The stage running right now (only for open trips): first stage whose
  // start is set but end is not. Return counts from unloading.
  if (open) {
    const runningOrder = [
      ["gateWaitMins", "arrivedAtFactoryAt", "gateInAt"],
      ["assignWaitMins", "gateInAt", "assignedAt"],
      ["loadingMins", "assignedAt", "loadingAt"],
      ["billingMins", "loadingAt", "billGeneratedAt"],
      ["gateOutWaitMins", "billGeneratedAt", "gateOutAt"],
      ["transitMins", "gateOutAt", "arrivedAtCustomerAt"],
      ["unloadingMins", "arrivedAtCustomerAt", "unloadingAt"],
      ["returnTotalMins", "unloadingAt", "tripCompleteAt"],
    ];
    for (let i = runningOrder.length - 1; i >= 0; i--) {
      const [key, from, to] = runningOrder[i];
      if (trip[from] && !trip[to]) {
        timings.running = {
          stage: key,
          since: trip[from],
          mins: mins(trip[from], now),
        };
        break;
      }
    }
  }

  return timings;
}

export default computeTripTimings;
