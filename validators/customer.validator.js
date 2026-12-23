import { z } from "zod";
const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createCustomerSchema = z.object({
  partyName:       z.string().trim().min(2).max(200),
  contactPerson:   z.string().trim().max(100).optional().nullable(),
  mobileNumber:    z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid mobile number"),
  email:           z.string().trim().email("Invalid email").optional().nullable(),
  gstNumber:       z.string().trim().max(20).optional().nullable(),
  panNumber:       z.string().trim().max(20).optional().nullable(),
  distance:        z.string().trim().max(50).optional().nullable(),
  travelTime:      z.string().trim().max(50).optional().nullable(), // e.g. "4" (hours) or "4 hr 30 min"
  billingAddress:  z.string().trim().max(500).optional().nullable(),
  shippingAddress: z.string().trim().max(500).optional().nullable(),
  state:           z.string().trim().max(100).optional().nullable(),
  city:            z.string().trim().max(100).optional().nullable(),
  pincode:         z.string().trim().max(10).optional().nullable(),
  status:          statusEnum.optional().default("ACTIVE"),
});

export const updateCustomerSchema = z
  .object({
    partyName:       z.string().trim().min(2).max(200).optional(),
    contactPerson:   z.string().trim().max(100).optional().nullable(),
    mobileNumber:    z.string().trim().regex(/^\+?\d{7,15}$/).optional(),
    email:           z.string().trim().email().optional().nullable(),
    gstNumber:       z.string().trim().max(20).optional().nullable(),
    panNumber:       z.string().trim().max(20).optional().nullable(),
    distance:        z.string().trim().max(50).optional().nullable(),
    travelTime:      z.string().trim().max(50).optional().nullable(), // e.g. "4" (hours) or "4 hr 30 min"
    billingAddress:  z.string().trim().max(500).optional().nullable(),
    shippingAddress: z.string().trim().max(500).optional().nullable(),
    state:           z.string().trim().max(100).optional().nullable(),
    city:            z.string().trim().max(100).optional().nullable(),
    pincode:         z.string().trim().max(10).optional().nullable(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({ status: statusEnum });

export const getCustomersQuerySchema = z.object({
  page:           z.string().optional(),
  limit:          z.string().optional(),
  isPagination:   z.enum(["true", "false"]).optional(),
  search:         z.string().optional(),
  state:          z.string().optional(),
  city:           z.string().optional(),
  status:         statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate:      z.string().optional(),
  endDate:        z.string().optional(),
  sortBy:         z.string().optional(),
  sortOrder:      z.enum(["asc", "desc"]).optional(),
});
