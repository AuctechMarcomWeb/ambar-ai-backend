import { z } from "zod";
const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createUnitSchema = z.object({
  unitSymbol:  z.string().trim().min(1).max(20),
  unitName:    z.string().trim().min(1).max(100),
  unitCategory: z.string().trim().max(50).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  status:      statusEnum.optional().default("ACTIVE"),
});

export const updateUnitSchema = z
  .object({
    unitSymbol:  z.string().trim().min(1).max(20).optional(),
    unitName:    z.string().trim().min(1).max(100).optional(),
    unitCategory: z.string().trim().max(50).optional().nullable(),
    description: z.string().trim().max(500).optional().nullable(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateUnitStatusSchema = z.object({ status: statusEnum });

export const getUnitsQuerySchema = z.object({
  page:           z.string().optional(),
  limit:          z.string().optional(),
  isPagination:   z.enum(["true", "false"]).optional(),
  search:         z.string().optional(),
  status:         statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  sortBy:         z.string().optional(),
  sortOrder:      z.enum(["asc", "desc"]).optional(),
});
