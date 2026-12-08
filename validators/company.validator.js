/**
 * Zod validators for Company / Facility endpoints.
 */

import { z } from "zod";

const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createCompanySchema = z.object({
  companyName: z.string().trim().min(2, "Company name must be at least 2 characters.").max(150),
  companyCode: z.string().trim().min(2, "Company code must be at least 2 characters.").max(20).regex(/^[A-Za-z0-9-]+$/, "Company code can only contain letters, numbers and hyphen.").transform((v) => v.toUpperCase()),
  contactNumber: z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid contact number."),
  state: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  status: statusEnum.optional().default("ACTIVE"),
});

export const updateCompanySchema = z
  .object({
    companyName: z.string().trim().min(2).max(150).optional(),
    companyCode: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9-]+$/, "Company code can only contain letters, numbers and hyphen.").transform((v) => v.toUpperCase()).optional(),
    contactNumber: z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid contact number.").optional(),
    state: z.string().trim().min(2).max(100).optional(),
    city: z.string().trim().min(2).max(100).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const updateStatusSchema = z.object({
  status: statusEnum,
});

export const getCompaniesQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  isPagination: z.enum(["true", "false"]).optional(),
  search: z.string().optional(),
  state: z.string().optional(),
  city: z.string().optional(),
  status: statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
