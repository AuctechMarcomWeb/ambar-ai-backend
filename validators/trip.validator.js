import { z } from "zod";

const dateOrNull = z.string().optional().nullable().transform((v) => v ? new Date(v) : null);

// 1. Driver: Arrived at Factory
export const arrivedAtFactorySchema = z.object({
  vehicleId:            z.string().uuid("vehicleId required"),
  arrivedAtFactoryPhoto: z.string().url("Photo URL required"),
  note:                 z.string().trim().max(500).optional().nullable(),
});

// 2. Gate Man: Gate In
export const gateInSchema = z.object({
  tripId:           z.string().uuid(),
  companyId:        z.string().uuid("Company required"),
  customerId:       z.string().uuid().optional(),             // For OUTLOADING
  vendorId:         z.string().uuid().optional(),             // For INLOADING
  movementCategory: z.enum(["INLOADING", "OUTLOADING"]),
  gateInPhoto:      z.string().url("Invalid photo URL").optional().nullable(), // optional
  note:             z.string().trim().max(500).optional().nullable(),
}).refine(
  (d) => {
    // For INLOADING, vendorId is required
    if (d.movementCategory === "INLOADING") return !!d.vendorId;
    // OUTLOADING: the customer is chosen later by the Dispatch Manager
    return true;
  },
  {
    message: "vendorId (supplier) required for INLOADING",
    path: ["vendorId"],
  }
);

// 2b. Gate Man: direct entry for a registered vehicle (no driver "arrived" step)
export const gateEntrySchema = z.object({
  vehicleId:        z.string().uuid("Vehicle required"),
  driverId:         z.string().uuid("Driver required"),
  companyId:        z.string().uuid("Company required"),
  customerId:       z.string().uuid().optional(),             // For OUTLOADING
  vendorId:         z.string().uuid().optional(),             // For INLOADING
  movementCategory: z.enum(["INLOADING", "OUTLOADING"]),
  gateInPhoto:      z.string().url("Invalid photo URL").optional().nullable(), // optional
  note:             z.string().trim().max(500).optional().nullable(),
}).refine(
  (d) => {
    // For INLOADING, vendorId is required
    if (d.movementCategory === "INLOADING") return !!d.vendorId;
    // OUTLOADING: the customer is chosen later by the Dispatch Manager
    return true;
  },
  {
    message: "vendorId (supplier) required for INLOADING",
    path: ["vendorId"],
  }
);

// 3. Transport Manager: Acknowledge Delay
export const acknowledgeDelaySchema = z.object({
  tripId:      z.string().uuid(),
  delayReason: z.string().trim().min(5, "Please provide a reason for delay"),
  // Dispatch Manager: by when loading will be done (date + time)
  expectedBy:  z.coerce.date({ invalid_type_error: "Invalid date / time" }).optional().nullable(),
});

// 4. Transport Manager: Assign to Dispatch
export const assignToDispatchSchema = z.object({
  tripId:            z.string().uuid(),
  customerId:        z.string().uuid().optional(),           // Dispatch Manager chooses it now
  deliveryLocation:  z.string().trim().max(500).optional().nullable(),
  dispatchManagerId: z.string().uuid("Dispatch manager required"),
  // Material is no longer asked from the Transport Manager (kept optional for old clients)
  materialDescription: z.string().trim().max(500).optional().nullable(),
  quantity:          z.number().min(0).optional().nullable(),
  unit:              z.string().trim().max(50).optional().nullable(),
  assignRemark:      z.string().trim().max(500).optional().nullable(),
});

// 4b. Dispatch Manager: choose / change the customer (outward) + material details
//   Private vehicle: changing an already chosen customer needs a remark (why).
export const updateDispatchDetailsSchema = z
  .object({
    tripId:              z.string().uuid(),
    customerId:          z.string().uuid("Select a customer").optional(),
    materialDescription: z.string().trim().min(1, "Material description required").optional(),
    quantity:            z.number().min(0.01, "Quantity required").optional(),
    unit:                z.string().trim().min(1, "Unit required").optional(),
    remark:              z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine(
    (d) => d.customerId !== undefined || d.materialDescription !== undefined || d.quantity !== undefined || d.unit !== undefined,
    { message: "Nothing to update." },
  );

// 5a. Dispatch Manager: Start loading (outward) / unloading (inward)
export const startLoadingSchema = z.object({
  tripId: z.string().uuid(),
});

// 4b. Dispatch Manager: undo a Start Loading tapped by mistake (reason required)
export const revertStartLoadingSchema = z.object({
  tripId: z.string().uuid(),
  reason: z.string().trim().min(5, "Enter a reason (min 5 characters)").max(500),
});

// 5. Dispatch Manager: Loading Complete
export const loadingCompleteSchema = z.object({
  tripId:         z.string().uuid(),
  // Material section removed from the app: loading photo(s) are the proof now
  actualMaterial: z.string().trim().max(500).optional().nullable(),
  actualQuantity: z.number().min(0).optional().nullable(),
  unit:           z.string().trim().max(50).optional().nullable(),
  loadingPhoto:   z.string().url("Loading photo required").optional().nullable(),
  // 1–5 loading photos (new app); `loadingPhoto` alone is still accepted from older apps
  loadingPhotos:  z.array(z.string().url("Invalid photo")).max(5, "Up to 5 loading photos").optional(),
  loadingRemark:  z.string().trim().max(500).optional().nullable(),
});

// 6. Account: Generate Bill
// One trip can carry several invoices. Invoice photo is no longer needed.
const INVOICE_NO = z.string().trim().min(1, "Invoice number required").max(60, "Invoice number too long");
export const generateBillSchema = z
  .object({
    tripId:      z.string().uuid(),
    billNumbers: z.array(INVOICE_NO).max(20, "Up to 20 invoices").optional(),
    billNumber:  INVOICE_NO.optional(), // older apps (single invoice)
    billPhoto:   z.string().url().optional().nullable(),
    billRemark:  z.string().trim().max(500).optional().nullable(),
  })
  .refine((b) => (b.billNumbers && b.billNumbers.length) || b.billNumber, {
    message: "Enter at least one invoice number",
    path: ["billNumbers"],
  });

// 7. Gate Man: Gate Out
export const gateOutSchema = z.object({
  tripId: z.string().uuid(),
  note:   z.string().trim().max(500).optional().nullable(),
  // Outward: every invoice number from the driver's papers (checked on the server)
  invoiceNumbers: z.array(z.string().trim().max(60)).max(20).optional(),
});

// 7a. Gate Man: check one typed invoice number (the real ones are never sent to the gate)
export const verifyInvoiceSchema = z.object({
  tripId:        z.string().uuid(),
  invoiceNumber: z.string().trim().min(1, "Invoice number required").max(60),
});

// 7b. Edit / cancel your own step while the next role has not acted (trip corrections)
const CORRECTION_STEP = z.enum(["GATE_IN", "ASSIGN", "LOADING", "BILL", "GATE_OUT"]);

export const editTripStepSchema = z
  .object({
    tripId: z.string().uuid(),
    step:   CORRECTION_STEP,
    reason: z.string().trim().max(500).optional().nullable(),
    // GATE_IN
    companyId:        z.string().uuid().optional(),
    customerId:       z.string().uuid().optional(),
    vendorId:         z.string().uuid().optional(),
    movementCategory: z.enum(["INLOADING", "OUTLOADING"]).optional(),
    gateInPhoto:      z.string().url().optional().nullable(),
    // ASSIGN
    deliveryLocation:    z.string().trim().min(2, "Delivery location required").optional(),
    dispatchManagerId:   z.string().uuid().optional(),
    materialDescription: z.string().trim().min(1, "Material description required").optional(),
    quantity:            z.number().min(0.01, "Quantity required").optional(),
    unit:                z.string().trim().min(1, "Unit required").optional(),
    assignRemark:        z.string().trim().max(500).optional().nullable(),
    // LOADING
    actualMaterial: z.string().trim().min(1, "Material description required").optional(),
    actualQuantity: z.number().min(0.01, "Quantity required").optional(),
    loadingPhoto:   z.string().url().optional().nullable(),
    loadingPhotos:  z.array(z.string().url()).min(1, "At least one loading photo").max(5, "Up to 5 loading photos").optional(),
    loadingRemark:  z.string().trim().max(500).optional().nullable(),
    // BILL
    billNumbers: z.array(z.string().trim().min(1).max(60)).min(1, "At least one invoice number").max(20).optional(),
    billNumber: z.string().trim().min(1, "Bill number required").optional(),
    billPhoto:  z.string().url().optional(),
    billRemark: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const undoTripStepSchema = z.object({
  tripId: z.string().uuid(),
  step:   CORRECTION_STEP,
  reason: z.string().trim().min(3, "Please give a reason for cancelling").max(500),
});

// 8. Driver: Status updates (In Transit / Arrived at Customer / Unloading / Return / Trip Complete)
export const driverStatusSchema = z.object({
  tripId:  z.string().uuid(),
  action:  z.enum(["IN_TRANSIT", "ARRIVED_AT_CUSTOMER", "UNLOADING_COMPLETE", "RETURN_TO_FACTORY", "ARRIVED_AT_FACTORY_FINAL"]),
  photo:   z.string().url().optional().nullable(),
  note:    z.string().trim().max(500).optional().nullable(),
  // ARRIVED_AT_FACTORY_FINAL only: also start the next trip (= "Arrived at factory")
  startNextTrip: z.boolean().optional(),
});

// 9. Driver: Add Expense
export const addExpenseSchema = z.object({
  tripId:       z.string().uuid(),
  amount:       z.number().min(0.01, "Amount required"),
  expenseCategoryId: z.string().uuid("Select expense type").optional().nullable(),
  description:  z.string().trim().min(1, "Description required"),
  expenseDate:  z.string().transform((v) => new Date(v)),
  receiptPhoto: z.string().url().optional().nullable(),
});

// 10. Query
export const getTripQuerySchema = z.object({
  page:             z.string().optional(),
  limit:            z.string().optional(),
  isPagination:     z.enum(["true", "false"]).optional(),
  status:           z.string().optional(),
  movementCategory: z.enum(["INLOADING", "OUTLOADING"]).optional(),
  driverId:         z.string().optional(),
  dispatchManagerId:z.string().optional(),
  companyId:        z.string().optional(),
  customerId:       z.string().optional(),
  vendorId:         z.string().optional(),
  startDate:        z.string().optional(),
  endDate:          z.string().optional(),
  // Which timestamp startDate/endDate filter on (default createdAt)
  dateField:        z.enum(["createdAt", "arrivedAtFactoryAt", "gateInAt", "assignedAt", "loadingAt", "billGeneratedAt", "gateOutAt", "tripCompleteAt"]).optional(),
  sortBy:           z.string().optional(),
  sortOrder:        z.enum(["asc", "desc"]).optional(),
  // Trip no. / vehicle no. / invoice no. (invoice not for Gate users)
  search:           z.string().trim().max(60).optional(),
});
