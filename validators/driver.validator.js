/**
 * Driver validators.
 * Driver = User with role DRIVER_TRANSPORTER + extra fields.
 */
import { z } from "zod";

const dateOrNull = z.string().optional().nullable().transform((v) => v ? new Date(v) : null);

export const createDriverSchema = z.object({
  // From User model
  name:   z.string().trim().min(2, "Driver name is required").max(150),
  phone:  z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid phone number"),
  email:  z.string().trim().email("Invalid email").optional().nullable(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional().default("ACTIVE"),

  // Driver-specific
  drivingLicenceNumber:  z.string().trim().min(1, "Licence number is required").max(50),
  licenceExpiryDate:     dateOrNull,
  identificationDetails: z.string().trim().max(100).optional().nullable(),
  transporter:           z.string().trim().max(200).optional().nullable(),
  assignedVehicle:       z.string().trim().max(50).optional().nullable(),
  driverDocuments:       z.string().trim().max(500).optional().nullable(),
});

export const updateDriverSchema = z.object({
  // User fields that can be updated
  name:   z.string().trim().min(2).max(150).optional(),
  phone:  z.string().trim().regex(/^\+?\d{7,15}$/).optional(),
  email:  z.string().trim().email().optional().nullable(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),

  // Driver-specific
  drivingLicenceNumber:  z.string().trim().min(1).max(50).optional(),
  licenceExpiryDate:     dateOrNull,
  identificationDetails: z.string().trim().max(100).optional().nullable(),
  transporter:           z.string().trim().max(200).optional().nullable(),
  assignedVehicle:       z.string().trim().max(50).optional().nullable(),
  driverDocuments:       z.string().trim().max(500).optional().nullable(),
}).refine((d) => Object.keys(d).length > 0, { message: "At least one field required." });

export const updateStatusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE"]),
});

export const getDriversQuerySchema = z.object({
  page:           z.string().optional(),
  limit:          z.string().optional(),
  isPagination:   z.enum(["true", "false"]).optional(),
  search:         z.string().optional(),
  status:         z.enum(["ACTIVE", "INACTIVE"]).optional(),
  sortBy:         z.string().optional(),
  sortOrder:      z.enum(["asc", "desc"]).optional(),
});
