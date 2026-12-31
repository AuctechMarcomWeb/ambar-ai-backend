import { z } from "zod";

const EMPLOYEE_ROLES = ["ADMIN","HOD","DIRECTOR","TRANSPORT_MANAGER","DISPATCH","GATE","LOADING","ACCOUNT","EMPLOYEE","FLEET_CONTROLLER"];
const dateOrNull = z.string().optional().nullable().transform((v) => v ? new Date(v) : null);

export const createEmployeeSchema = z.object({
  // User fields
  name:   z.string().trim().min(2, "Name is required").max(150),
  phone:  z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid phone number"),
  email:  z.string().trim().email("Invalid email").optional().nullable(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]),
  roles:  z.array(z.enum(EMPLOYEE_ROLES)).min(1, "At least one role required"),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional().default("ACTIVE"),

  // Employee-specific
  departmentId:              z.string().uuid("Invalid department ID").optional().nullable(),
  designationId:             z.string().uuid("Invalid designation ID").optional().nullable(),
  reportingSeniorId:         z.string().uuid("Invalid reporting senior ID").optional().nullable(),
  facilityId:                z.string().uuid("Invalid facility ID").optional().nullable(),
  dateOfJoining:             dateOrNull,
  address:                   z.string().trim().max(500).optional().nullable(),
  operationalResponsibilities: z.string().trim().max(1000).optional().nullable(),
  profilePhoto:              z.string().trim().max(500).optional().nullable(),
});

export const updateEmployeeSchema = z.object({
  name:   z.string().trim().min(2).max(150).optional(),
  phone:  z.string().trim().regex(/^\+?\d{7,15}$/).optional(),
  email:  z.string().trim().email().optional().nullable(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  roles:  z.array(z.enum(EMPLOYEE_ROLES)).min(1).optional(),
  departmentId:              z.string().uuid().optional().nullable(),
  designationId:             z.string().uuid().optional().nullable(),
  reportingSeniorId:         z.string().uuid().optional().nullable(),
  facilityId:                z.string().uuid().optional().nullable(),
  dateOfJoining:             dateOrNull,
  address:                   z.string().trim().max(500).optional().nullable(),
  operationalResponsibilities: z.string().trim().max(1000).optional().nullable(),
  profilePhoto:              z.string().trim().max(500).optional().nullable(),
}).refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE"]),
});

export const getEmployeesQuerySchema = z.object({
  page:           z.string().optional(),
  limit:          z.string().optional(),
  isPagination:   z.enum(["true", "false"]).optional(),
  search:         z.string().optional(),
  role:           z.string().optional(),
  departmentId:   z.string().optional(),
  designationId:  z.string().optional(),
  facilityId:     z.string().optional(),
  status:         z.enum(["ACTIVE", "INACTIVE"]).optional(),
  sortBy:         z.string().optional(),
  sortOrder:      z.enum(["asc", "desc"]).optional(),
});
