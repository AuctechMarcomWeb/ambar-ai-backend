/**
 * Zod validators for Asset endpoints.
 */

import { z } from "zod";

const statusEnum = z.enum(["ACTIVE", "UNDER_MAINTENANCE", "INACTIVE"]);

const dateOrNull = z.string().optional().nullable().transform((v) =>
  v ? new Date(v) : null
);

export const createAssetSchema = z.object({
  assetName:           z.string().trim().min(2).max(200),
  assetCode:           z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9\s\-_]+$/, "Invalid asset code").transform((v) => v.trim()),
  assetCategoryId:     z.string().uuid("assetCategoryId must be a valid UUID"),
  facilityId:          z.string().uuid("facilityId must be a valid UUID").optional().nullable(),
  departmentId:        z.string().uuid("departmentId must be a valid UUID").optional().nullable(),
  serialNumber:        z.string().trim().max(100).optional().nullable(),
  manufacturer:        z.string().trim().max(100).optional().nullable(),
  modelNumber:         z.string().trim().max(100).optional().nullable(),
  purchaseDate:        dateOrNull,
  purchaseValue:       z.number().min(0).optional().nullable(),
  warrantyExpiry:      dateOrNull,
  location:            z.string().trim().max(200).optional().nullable(),
  lastMaintenanceDate: dateOrNull,
  nextMaintenanceDate: dateOrNull,
  status:              statusEnum.optional().default("ACTIVE"),
});

export const updateAssetSchema = z
  .object({
    assetName:           z.string().trim().min(2).max(200).optional(),
    assetCode:           z.string().trim().min(1).max(50).optional(),
    assetCategoryId:     z.string().uuid().optional(),
    facilityId:          z.string().uuid().optional().nullable(),
    departmentId:        z.string().uuid().optional().nullable(),
    serialNumber:        z.string().trim().max(100).optional().nullable(),
    manufacturer:        z.string().trim().max(100).optional().nullable(),
    modelNumber:         z.string().trim().max(100).optional().nullable(),
    purchaseDate:        dateOrNull,
    purchaseValue:       z.number().min(0).optional().nullable(),
    warrantyExpiry:      dateOrNull,
    location:            z.string().trim().max(200).optional().nullable(),
    lastMaintenanceDate: dateOrNull,
    nextMaintenanceDate: dateOrNull,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const updateStatusSchema = z.object({
  status: statusEnum,
});

export const getAssetsQuerySchema = z.object({
  page:                z.string().optional(),
  limit:               z.string().optional(),
  isPagination:        z.enum(["true", "false"]).optional(),
  search:              z.string().optional(),
  assetCategoryId:     z.string().optional(),
  facilityId:          z.string().optional(),
  departmentId:        z.string().optional(),
  status:              statusEnum.optional(),
  includeDeleted:      z.enum(["true", "false"]).optional(),
  startDate:           z.string().optional(),
  endDate:             z.string().optional(),
  maintenanceDueFrom:  z.string().optional(),
  maintenanceDueTo:    z.string().optional(),
  sortBy:              z.string().optional(),
  sortOrder:           z.enum(["asc", "desc"]).optional(),
});
