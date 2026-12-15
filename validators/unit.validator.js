import { z } from "zod";
const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createUnitSchema = z.object({
  unitName:     z.string().trim().min(2).max(100),
  unitSymbol:   z.string().trim().min(1).max(20).transform(v => v.toUpperCase()),
  unitCategory: z.string().trim().max(50).optional().nullable(),
  description:  z.string().trim().max(500).optional().nullable(),
  status:       statusEnum.optional().default("ACTIVE"),
});

export const updateUnitSchema = z.object({
  unitName:     z.string().trim().min(2).max(100).optional(),
  unitSymbol:   z.string().trim().min(1).max(20).transform(v => v?.toUpperCase()).optional(),
  unitCategory: z.string().trim().max(50).optional().nullable(),
  description:  z.string().trim().max(500).optional().nullable(),
}).refine(d => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({ status: statusEnum });

export const getUnitsQuerySchema = z.object({
  page:         z.string().optional(),
  limit:        z.string().optional(),
  isPagination: z.enum(["true","false"]).optional(),
  search:       z.string().optional(),
  unitCategory: z.string().optional(),
  status:       statusEnum.optional(),
  sortBy:       z.string().optional(),
  sortOrder:    z.enum(["asc","desc"]).optional(),
});
