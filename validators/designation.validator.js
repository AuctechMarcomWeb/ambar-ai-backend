/**
 * Zod validators for Designation endpoints.
 */

import { z } from "zod";

const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createDesignationSchema = z.object({
  designationName: z.string().trim().min(2, "Designation name must be at least 2 characters.").max(150),
  designationCode: z.string().trim().min(2, "Designation code must be at least 2 characters.").max(20).regex(/^[A-Za-z0-9-]+$/, "Designation code can only contain letters, numbers and hyphen.").transform((v) => v.toUpperCase()),
  departmentId: z.string().uuid("departmentId must be a valid UUID."),
  status: statusEnum.optional().default("ACTIVE"),
});

export const updateDesignationSchema = z
  .object({
    designationName: z.string().trim().min(2).max(150).optional(),
    designationCode: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9-]+$/).transform((v) => v.toUpperCase()).optional(),
    departmentId: z.string().uuid("departmentId must be a valid UUID.").optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const updateStatusSchema = z.object({
  status: statusEnum,
});

export const getDesignationsQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  isPagination: z.enum(["true", "false"]).optional(),
  search: z.string().optional(),
  departmentId: z.string().optional(),   // Department UUID se filter
  status: statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
