/**
 * Zod validators for Department endpoints.
 */

import { z } from "zod";

const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createDepartmentSchema = z.object({
  departmentName: z.string().trim().min(2, "Department name must be at least 2 characters.").max(150),
  departmentCode: z.string().trim().min(2, "Department code must be at least 2 characters.").max(20).regex(/^[A-Za-z0-9-]+$/, "Department code can only contain letters, numbers and hyphen.").transform((v) => v.toUpperCase()),
  status: statusEnum.optional().default("ACTIVE"),
});

export const updateDepartmentSchema = z
  .object({
    departmentName: z.string().trim().min(2).max(150).optional(),
    departmentCode: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9-]+$/, "Department code can only contain letters, numbers and hyphen.").transform((v) => v.toUpperCase()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const updateStatusSchema = z.object({
  status: statusEnum,
});

export const getDepartmentsQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  isPagination: z.enum(["true", "false"]).optional(),
  search: z.string().optional(),
  status: statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
