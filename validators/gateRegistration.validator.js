/**
 * Gate: register a vehicle + its driver in one go (same required fields as the
 * admin Vehicle and Driver masters, so admin never has to fill them again).
 */
import { z } from "zod";
import { TRANSPORTER_TYPES } from "./transporter.validator.js";

// Same lists as the admin Vehicle master form
export const VEHICLE_TYPES = ["Truck", "Trailer", "Tempo", "Pickup", "Container", "Tanker", "Bus", "Van", "Other"];
export const AVAILABILITY = ["AVAILABLE", "ON_TRIP", "LOADING", "UNLOADING", "UNDER_MAINTENANCE", "NOT_AVAILABLE"];
export const OP_STATUS = ["ACTIVE", "UNDER_MAINTENANCE", "INACTIVE"];

const typeEnum = z
  .string()
  .trim()
  .transform((v) => TRANSPORTER_TYPES.find((t) => t.toLowerCase() === v.toLowerCase()) ?? v)
  .pipe(z.enum(TRANSPORTER_TYPES, { message: "Transporter type must be Own, Rental or Private" }));

export const gateTransportersQuerySchema = z.object({
  type: typeEnum.optional(),
  search: z.string().trim().max(100).optional(),
});

export const gateCreateTransporterSchema = z.object({
  transporterName: z.string().trim().min(2, "Transporter name is required").max(200),
  transporterType: typeEnum,
  mobileNumber:    z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid mobile number"),
  contactPerson:   z.string().trim().max(100).optional().nullable(),
});

const newDriver = z.object({
  mode:                 z.literal("new"),
  name:                 z.string().trim().min(2, "Driver name is required").max(150),
  phone:                z.string().trim().regex(/^\+?\d{7,15}$/, "Invalid driver mobile number"),
  gender:               z.enum(["MALE", "FEMALE", "OTHER"], { message: "Gender is required" }),
  drivingLicenceNumber: z.string().trim().min(1, "Licence number is required").max(50),
  licenceExpiryDate:    z.string().trim().min(1, "Licence expiry date is required")
    .refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid licence expiry date")
    .transform((v) => new Date(v)),
});
const existingDriver = z.object({
  mode:     z.literal("existing"),
  driverId: z.string().uuid("Select a driver"),
});

export const gateRegistrationSchema = z.object({
  vehicle: z.object({
    registrationNumber:  z.string().trim().min(4, "Registration number is required").max(20),
    vehicleType:         z.enum(VEHICLE_TYPES, { message: "Vehicle type is required" }),
    model:               z.string().trim().max(60, "Vehicle model too long").optional().nullable(),
    currentAvailability: z.enum(AVAILABILITY).optional().default("AVAILABLE"),
    operationalStatus:   z.enum(OP_STATUS).optional().default("ACTIVE"),
  }),
  transporterId: z.string().uuid("Select a transporter"),
  // Private vehicle: its customer and/or supplier (one is required for Private – checked in the controller)
  customerId: z.string().uuid("Select a customer").optional().nullable(),
  vendorId:   z.string().uuid("Select a supplier").optional().nullable(),
  driver: z.discriminatedUnion("mode", [newDriver, existingDriver]),
});
