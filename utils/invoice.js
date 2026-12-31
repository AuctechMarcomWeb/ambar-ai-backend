// Invoice helpers: one stored format, gate-side matching and hiding invoices
// from Gate users (the gate types the numbers from the driver's papers; the
// server checks them, the gate never sees the real ones).

/** "inv / 2026 - 01 " → "INV/2026-01" (spaces dropped, upper case) */
export const normalizeInvoice = (value) =>
  String(value ?? "").replace(/\s+/g, "").toUpperCase();

/** Clean list: normalized, empty values dropped, duplicates removed (order kept) */
export const cleanInvoiceList = (list) => {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : [list]) {
    const n = normalizeInvoice(raw);
    if (n && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
};

/** Invoices recorded on a trip (new list column, or the old single column) */
export const tripInvoices = (trip) => {
  if (Array.isArray(trip?.billNumbers) && trip.billNumbers.length) {
    return cleanInvoiceList(trip.billNumbers);
  }
  return cleanInvoiceList(String(trip?.billNumber || "").split(","));
};

/** Text kept in the old `billNumber` column so older screens / reports still show every invoice */
export const joinInvoices = (list) => (list.length ? list.join(", ") : null);

// Roles that may see invoices even if they also have GATE
const INVOICE_ROLES = ["SUPERADMIN", "ADMIN", "ACCOUNT", "HOD", "DIRECTOR", "TRANSPORT_MANAGER", "DISPATCH", "FLEET_CONTROLLER"];

export const hidesInvoices = (roles = []) =>
  roles.includes("GATE") && !roles.some((r) => INVOICE_ROLES.includes(r));

const INVOICE_KEYS = ["billNumber", "billNumbers", "billPhoto"];
const dropKeys = (obj) => {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return obj;
  const copy = { ...obj };
  for (const k of INVOICE_KEYS) delete copy[k];
  if (copy.before) copy.before = dropKeys(copy.before);
  if (copy.after) copy.after = dropKeys(copy.after);
  return copy;
};

// TripLog.metadata is JSON text
const dropMetaText = (meta) => {
  if (!meta) return meta;
  if (typeof meta !== "string") return dropKeys(meta);
  try {
    return JSON.stringify(dropKeys(JSON.parse(meta)));
  } catch {
    return meta;
  }
};

/** Trip without invoice numbers / invoice photo (also in its logs) */
export const stripInvoices = (trip) => {
  if (!trip) return trip;
  const copy = dropKeys(trip);
  copy.billCount = tripInvoices(trip).length;
  if (Array.isArray(trip.logs)) {
    copy.logs = trip.logs.map((log) => {
      const l = { ...log, metadata: dropMetaText(log.metadata) };
      if (log.action === "BILL_GENERATED") l.photoUrl = null;
      if (log.action === "GATE_OUT" && /^Gate-Out: Bill /.test(log.note || "")) l.note = "Gate-Out";
      return l;
    });
  }
  return copy;
};

/** Apply to one trip or a list, only for Gate users */
export const invoiceSafe = (data, roles) => {
  if (!hidesInvoices(roles)) return data;
  return Array.isArray(data) ? data.map(stripInvoices) : stripInvoices(data);
};
