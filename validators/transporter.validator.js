import { z } from "zod";
const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);
export const TRANSPORTER_TYPES = ["Own", "Rental", "Private"];
// Accepts any case ("own", "RENTAL") and stores the canonical label
const typeEnum = z
  .string()
  .trim()
  .transform((v) => TRANSPORTER_TYPES.find((t) => t.toLowerCase() === v.toLowerCase()) ?? v)
  .pipe(z.enum(TRANSPORTER_TYPES, { message: "Transporter type must be Own, Rental or Private" }));

export const createTransporterSchema = z.object({
  transporterName:  z.string().trim().min(2).max(200),
  contactPerson:    z.string().trim().max(100).optional().nullable(),
  mobileNumber:     z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid mobile number"),
  email:            z.string().trim().email().optional().nullable(),
  gstNumber:        z.string().trim().max(20).optional().nullable(),
  panNumber:        z.string().trim().max(20).optional().nullable(),
  address:          z.string().trim().max(500).optional().nullable(),
  serviceArea:      z.string().trim().max(200).optional().nullable(),
  transporterType:  typeEnum.optional().nullable(),
  bankName:         z.string().trim().max(100).optional().nullable(),
  accountNumber:    z.string().trim().max(50).optional().nullable(),
  ifscCode:         z.string().trim().max(20).optional().nullable(),
  branchName:       z.string().trim().max(100).optional().nullable(),
  paymentTerms:    z.string().trim().max(50).optional().nullable(),
  status:          statusEnum.optional().default("ACTIVE"),
});

export const updateTransporterSchema = z
  .object({
    transporterName:  z.string().trim().min(2).max(200).optional(),
    contactPerson:    z.string().trim().max(100).optional().nullable(),
    mobileNumber:     z.string().trim().regex(/^\+?\d{7,15}$/).optional(),
    email:            z.string().trim().email().optional().nullable(),
    gstNumber:        z.string().trim().max(20).optional().nullable(),
    panNumber:        z.string().trim().max(20).optional().nullable(),
    address:          z.string().trim().max(500).optional().nullable(),
    serviceArea:      z.string().trim().max(200).optional().nullable(),
    transporterType:  typeEnum.optional().nullable(),
    bankName:         z.string().trim().max(100).optional().nullable(),
    accountNumber:    z.string().trim().max(50).optional().nullable(),
    ifscCode:         z.string().trim().max(20).optional().nullable(),
    branchName:       z.string().trim().max(100).optional().nullable(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({ status: statusEnum });

export const getTransportersQuerySchema = z.object({
  page:           z.string().optional(),
  limit:          z.string().optional(),
  isPagination:   z.enum(["true", "false"]).optional(),
  search:         z.string().optional(),
  serviceArea:    z.string().optional(),
  transporterType: z.string().optional(),
  status:         statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate:      z.string().optional(),
  endDate:        z.string().optional(),
  sortBy:         z.string().optional(),
  sortOrder:      z.enum(["asc", "desc"]).optional(),
});
