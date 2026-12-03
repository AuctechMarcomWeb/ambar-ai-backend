/**
 * Zod validators for user management endpoints.
 */

import { z } from "zod";
import { ALL_ROLES, GENDER, USER_STATUS } from "../utils/constants.js";

const roleEnum = z.enum(ALL_ROLES);
const genderEnum = z.enum(Object.values(GENDER));
const statusEnum = z.enum(Object.values(USER_STATUS));

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
  phone: z
    .string()
    .trim()
    .min(7, "Phone number must be at least 7 digits.")
    .max(15, "Phone number must not exceed 15 digits.")
    .regex(/^\+?\d{7,15}$/, "Invalid phone number format."),
  email: z.string().trim().email("Invalid email address."),
  gender: genderEnum,
  roles: z
    .array(roleEnum)
    .min(1, "At least one role is required.")
    .refine((r) => new Set(r).size === r.length, "Duplicate roles are not allowed."),
  status: statusEnum.optional().default("ACTIVE"),
});

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?\d{7,15}$/, "Invalid phone number format.")
      .optional(),
    email: z.string().trim().email("Invalid email address.").optional(),
    gender: genderEnum.optional(),
    roles: z
      .array(roleEnum)
      .min(1, "At least one role is required.")
      .refine((r) => !r || new Set(r).size === r.length, "Duplicate roles are not allowed.")
      .optional(),
    status: statusEnum.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update.",
  });

export const updateStatusSchema = z.object({
  status: statusEnum,
});

export const getUsersQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  isPagination: z.enum(["true", "false"]).optional(),
  search: z.string().optional(),
  role: z.string().optional(),
  status: statusEnum.optional(),
  gender: genderEnum.optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  lastLoginStartDate: z.string().optional(),
  lastLoginEndDate: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
