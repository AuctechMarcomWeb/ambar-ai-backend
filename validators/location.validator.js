/**
 * Zod validators for Location endpoints.
 */

import { z } from "zod";

const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createLocationSchema = z.object({
  locationName: z.string().trim().min(2, "Location name must be at least 2 characters.").max(150),
  locationCode: z.string().trim().min(2, "Location code must be at least 2 characters.").max(20).regex(/^[A-Za-z0-9-]+$/, "Location code can only contain letters, numbers and hyphen.").transform((v) => v.toUpperCase()),
  companyId: z.string().uuid("companyId must be a valid company UUID."),
  locationType: z.string().trim().min(2, "Location type is required.").max(50),
  city: z.string().trim().min(2).max(100),
  status: statusEnum.optional().default("ACTIVE"),
});

export const updateLocationSchema = z
  .object({
    locationName: z.string().trim().min(2).max(150).optional(),
    locationCode: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9-]+$/, "Location code can only contain letters, numbers and hyphen.").transform((v) => v.toUpperCase()).optional(),
    companyId: z.string().uuid("companyId must be a valid company UUID.").optional(),
    locationType: z.string().trim().min(2).max(50).optional(),
    city: z.string().trim().min(2).max(100).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const updateStatusSchema = z.object({
  status: statusEnum,
});

export const getLocationsQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  isPagination: z.enum(["true", "false"]).optional(),
  search: z.string().optional(),
  companyId: z.string().optional(), // company UUID filter
  locationType: z.string().optional(),
  city: z.string().optional(),
  status: statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
