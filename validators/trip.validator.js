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
    // For OUTLOADING, customerId is required
    if (d.movementCategory === "OUTLOADING") return !!d.customerId;
    return true;
  },
  {
    message: "vendorId required for INLOADING, customerId required for OUTLOADING",
    path: ["customerId"],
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
    // For OUTLOADING, customerId is required
    if (d.movementCategory === "OUTLOADING") return !!d.customerId;
    return true;
  },
  {
    message: "vendorId required for INLOADING, customerId required for OUTLOADING",
    path: ["customerId"],
  }
);

// 3. Transport Manager: Acknowledge Delay
export const acknowledgeDelaySchema = z.object({
  tripId:      z.string().uuid(),
  delayReason: z.string().trim().min(5, "Please provide a reason for delay"),
});

// 4. Transport Manager: Assign to Dispatch
export const assignToDispatchSchema = z.object({
  tripId:            z.string().uuid(),
  customerId:        z.string().uuid().optional(),           // already set at gate-in
  deliveryLocation:  z.string().trim().min(2, "Delivery location required"),
  dispatchManagerId: z.string().uuid("Dispatch manager required"),
  materialDescription: z.string().trim().min(1, "Material description required"),
  quantity:          z.number().min(0.01, "Quantity required"),
  unit:              z.string().trim().min(1, "Unit required"),
  assignRemark:      z.string().trim().max(500).optional().nullable(),
});

// 4b. Dispatch Manager: Edit TM details (customer & location are locked)
export const updateDispatchDetailsSchema = z
  .object({
    tripId:              z.string().uuid(),
    materialDescription: z.string().trim().min(1, "Material description required").optional(),
    quantity:            z.number().min(0.01, "Quantity required").optional(),
    unit:                z.string().trim().min(1, "Unit required").optional(),
    remark:              z.string().trim().max(500).optional().nullable(),
  })
  .strict() // customerId / deliveryLocation bheja to reject
  .refine(
    (d) => d.materialDescription !== undefined || d.quantity !== undefined || d.unit !== undefined,
    { message: "Nothing to update." },
  );

// 5a. Dispatch Manager: Start loading (outward) / unloading (inward)
export const startLoadingSchema = z.object({
  tripId: z.string().uuid(),
});

// 5. Dispatch Manager: Loading Complete
export const loadingCompleteSchema = z.object({
  tripId:         z.string().uuid(),
  actualMaterial: z.string().trim().min(1, "Material description required"),
  actualQuantity: z.number().min(0.01, "Quantity required"),
  unit:           z.string().trim().min(1, "Unit required"),
  loadingPhoto:   z.string().url().optional().nullable(), // optional
  loadingRemark:  z.string().trim().max(500).optional().nullable(),
});

// 6. Account: Generate Bill
export const generateBillSchema = z.object({
  tripId:     z.string().uuid(),
  billNumber: z.string().trim().min(1, "Bill number required"),
  billPhoto:  z.string().url("Bill photo / invoice required"),
  billRemark: z.string().trim().max(500).optional().nullable(),
});

// 7. Gate Man: Gate Out
export const gateOutSchema = z.object({
  tripId: z.string().uuid(),
  note:   z.string().trim().max(500).optional().nullable(),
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
    loadingRemark:  z.string().trim().max(500).optional().nullable(),
    // BILL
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
});
