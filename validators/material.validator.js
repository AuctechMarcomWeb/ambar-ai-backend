import { z } from "zod";
const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createMaterialSchema = z.object({
  materialCode:          z.string().trim().min(2).max(50),
  materialName:          z.string().trim().min(2).max(200),
  materialCategory:      z.string().trim().max(100).optional().nullable(),
  materialDescription:   z.string().trim().max(500).optional().nullable(),
  materialSpecification: z.string().trim().max(500).optional().nullable(),
  defaultUnit:           z.string().trim().max(20).optional().nullable(),
  hsnCode:               z.string().trim().max(20).optional().nullable(),
  minimumQuantity:       z.number().min(0).optional().nullable(),
  status:                statusEnum.optional().default("ACTIVE"),
});

export const updateMaterialSchema = z
  .object({
    materialCode:          z.string().trim().min(2).max(50).optional(),
    materialName:          z.string().trim().min(2).max(200).optional(),
    materialCategory:      z.string().trim().max(100).optional().nullable(),
    materialDescription:   z.string().trim().max(500).optional().nullable(),
    materialSpecification: z.string().trim().max(500).optional().nullable(),
    defaultUnit:           z.string().trim().max(20).optional().nullable(),
    hsnCode:               z.string().trim().max(20).optional().nullable(),
    minimumQuantity:       z.number().min(0).optional().nullable(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({ status: statusEnum });

export const getMaterialsQuerySchema = z.object({
  page:             z.string().optional(),
  limit:            z.string().optional(),
  isPagination:     z.enum(["true", "false"]).optional(),
  search:           z.string().optional(),
  materialCategory: z.string().optional(),
  status:           statusEnum.optional(),
  includeDeleted:   z.enum(["true", "false"]).optional(),
  sortBy:           z.string().optional(),
  sortOrder:        z.enum(["asc", "desc"]).optional(),
});
