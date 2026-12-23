import { z } from "zod";

const expenseTypeEnum = z.enum(["TRANSPORT", "MAINTENANCE", "ADMINISTRATIVE", "OPERATIONAL"]);
const statusEnum = z.enum(["ACTIVE", "INACTIVE"]);

export const createExpenseCategorySchema = z.object({
  categoryName:     z.string().trim().min(2).max(200),
  categoryCode:     z.string().trim().min(2).max(20).toUpperCase(),
  expenseType:      expenseTypeEnum,
  approvalRequired: z.boolean().optional().default(false),
  description:      z.string().trim().max(500).optional().nullable(),
  status:           statusEnum.optional().default("ACTIVE"),
});

export const updateExpenseCategorySchema = z
  .object({
    categoryName:     z.string().trim().min(2).max(200).optional(),
    categoryCode:     z.string().trim().min(2).max(20).toUpperCase().optional(),
    expenseType:      expenseTypeEnum.optional(),
    approvalRequired: z.boolean().optional(),
    description:      z.string().trim().max(500).optional().nullable(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({ status: statusEnum });

export const getExpenseCategoriesQuerySchema = z.object({
  page:           z.string().optional(),
  limit:          z.string().optional(),
  isPagination:   z.enum(["true", "false"]).optional(),
  search:         z.string().optional(),
  expenseType:    expenseTypeEnum.optional(),
  status:         statusEnum.optional(),
  includeDeleted: z.enum(["true", "false"]).optional(),
  startDate:      z.string().optional(),
  endDate:        z.string().optional(),
  sortBy:         z.string().optional(),
  sortOrder:      z.enum(["asc", "desc"]).optional(),
});
