/**
 * Zod validators for Asset Category endpoints.
 */

import { z } from "zod";

const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createAssetCategorySchema = z.object({
  categoryName: z.string().trim().min(2, "Category name must be at least 2 characters.").max(100),
  assetType: z.string().trim().min(1, "Asset type is required.").max(50),
  maintenance: z.number().int().min(0).max(120).optional().nullable(),
  depreciation: z.number().min(0).max(100).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  status: statusEnum.optional().default("ACTIVE"),
});

export const updateAssetCategorySchema = z
  .object({
    categoryName: z.string().trim().min(2).max(100).optional(),
    assetType: z.string().trim().min(1).max(50).optional(),
    maintenance: z.number().int().min(0).max(120).optional().nullable(),
    depreciation: z.number().min(0).max(100).optional().nullable(),
    description: z.string().trim().max(500).optional().nullable(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const updateStatusSchema = z.object({
  status: statusEnum,
});

export const getAssetCategoriesQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  isPagination: z.enum(["true", "false"]).optional(),
  search: z.string().optional(),
  assetType: z.string().optional(),
  status: statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
