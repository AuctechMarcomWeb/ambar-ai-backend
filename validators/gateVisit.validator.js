import { z } from "zod";

// Private vehicle entry at the gate
export const createGateVisitSchema = z.object({
  vehicleRegNo: z.string().trim().min(4, "Vehicle number required").max(20),
  vehicleType:  z.string().trim().min(1, "Vehicle type required").max(50),
  driverName:   z.string().trim().min(1, "Driver / visitor name required").max(100),
  driverMobile: z.string().trim().regex(/^\d{10}$/, "Mobile must be 10 digits").optional().nullable().or(z.literal("")),
  businessName: z.string().trim().min(1, "Company / business required").max(200),
  purpose:      z.string().trim().max(300).optional().nullable(),
});

export const exitGateVisitSchema = z.object({
  note: z.string().trim().max(300).optional().nullable(),
});

export const getGateVisitsQuerySchema = z.object({
  status:    z.enum(["INSIDE", "EXITED"]).optional(),
  dateField: z.enum(["entryAt", "exitAt"]).optional(),
  startDate: z.string().optional(),
  endDate:   z.string().optional(),
  search:    z.string().trim().optional(),
});
