import { z } from "zod";
const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createVendorSchema = z.object({
  vendorName:      z.string().trim().min(2).max(200),
  vendorType:      z.string().trim().min(1).max(100),
  serviceCategory: z.string().trim().max(100).optional().nullable(),
  contactPerson:   z.string().trim().max(100).optional().nullable(),
  mobileNumber:    z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid mobile number"),
  email:           z.string().trim().email().optional().nullable(),
  gstNumber:       z.string().trim().max(20).optional().nullable(),
  panNumber:       z.string().trim().max(20).optional().nullable(),
  address:         z.string().trim().max(500).optional().nullable(),
  bankName:        z.string().trim().max(100).optional().nullable(),
  accountNumber:   z.string().trim().max(50).optional().nullable(),
  ifscCode:        z.string().trim().max(20).optional().nullable(),
  branchName:      z.string().trim().max(100).optional().nullable(),
  paymentTerms:    z.string().trim().max(50).optional().nullable(),
  status:          statusEnum.optional().default("ACTIVE"),
});

export const updateVendorSchema = z
  .object({
    vendorName:      z.string().trim().min(2).max(200).optional(),
    vendorType:      z.string().trim().min(1).max(100).optional(),
    serviceCategory: z.string().trim().max(100).optional().nullable(),
    contactPerson:   z.string().trim().max(100).optional().nullable(),
    mobileNumber:    z.string().trim().regex(/^\+?\d{7,15}$/).optional(),
    email:           z.string().trim().email().optional().nullable(),
    gstNumber:       z.string().trim().max(20).optional().nullable(),
    panNumber:       z.string().trim().max(20).optional().nullable(),
    address:         z.string().trim().max(500).optional().nullable(),
    bankName:        z.string().trim().max(100).optional().nullable(),
    accountNumber:   z.string().trim().max(50).optional().nullable(),
    ifscCode:        z.string().trim().max(20).optional().nullable(),
    branchName:      z.string().trim().max(100).optional().nullable(),
    paymentTerms:    z.string().trim().max(50).optional().nullable(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({ status: statusEnum });

export const getVendorsQuerySchema = z.object({
  page:           z.string().optional(),
  limit:          z.string().optional(),
  isPagination:   z.enum(["true", "false"]).optional(),
  search:         z.string().optional(),
  vendorType:     z.string().optional(),
  serviceCategory:z.string().optional(),
  status:         statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate:      z.string().optional(),
  endDate:        z.string().optional(),
  sortBy:         z.string().optional(),
  sortOrder:      z.enum(["asc", "desc"]).optional(),
});

// Gate adds a missing supplier at inward gate-in (same list as the admin master)
export const VENDOR_TYPES = ["Machine Repair", "Maintenance Service", "Spare Parts Supplier", "Civil Contractor",
  "Electrical Service", "IT Service", "Housekeeping", "Logistics", "Other"];
export const quickCreateVendorSchema = z.object({
  vendorName:    z.string().trim().min(2, "Supplier name is required").max(200),
  mobileNumber:  z.string().trim().regex(/^\+?\d{10,15}$/, "Enter a valid mobile number"),
  vendorType:    z.enum(VENDOR_TYPES).optional().default("Other"),
  contactPerson: z.string().trim().max(100).optional().nullable(),
  address:       z.string().trim().max(500).optional().nullable(),
});
