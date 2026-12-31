/**
 * Gate registration — the Gate Man adds a new vehicle + driver at the gate.
 * Creates the same Vehicle / Driver (User) / Transporter rows the admin masters
 * create, so they show in admin with nothing left to fill.
 *
 *   GET  /gate-registration/options        lists for the form
 *   GET  /gate-registration/transporters   ?type=Own|Rental|Private
 *   POST /gate-registration/transporters   add a transporter that is not in the list
 *   POST /gate-registration                vehicle + driver (new or existing), assigned to each other
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { generateUserId } from "../utils/generateUserId.js";
import { assertDriverFree } from "../utils/driverBusy.js";
import { generateInitialPassword, hashPassword } from "../utils/generatePassword.js";
import { TRANSPORTER_TYPES } from "../validators/transporter.validator.js";
import { VEHICLE_TYPES, AVAILABILITY, OP_STATUS } from "../validators/gateRegistration.validator.js";

const DRIVER_ROLE = "DRIVER_TRANSPORTER";
const normRegNo = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const TRANSPORTER_SELECT = { id: true, transporterCode: true, transporterName: true, transporterType: true, mobileNumber: true };

const nextCode = async (tx, model, field, prefix) => {
  const last = await tx[model].findFirst({ where: { [field]: { startsWith: prefix } }, orderBy: { [field]: "desc" }, select: { [field]: true } });
  const n = last ? parseInt(String(last[field]).replace(prefix, ""), 10) || 0 : 0;
  return prefix + String(n + 1).padStart(4, "0");
};

export const getOptions = asyncHandler(async (_req, res) =>
  ApiResponse.success(res, 200, "Options fetched.", {
    transporterTypes: TRANSPORTER_TYPES,
    vehicleTypes: VEHICLE_TYPES,
    availability: AVAILABILITY,
    operationalStatus: OP_STATUS,
    genders: ["MALE", "FEMALE", "OTHER"],
  }),
);

export const getTransporters = asyncHandler(async (req, res) => {
  const { type, search } = req.query;
  const data = await prisma.transporter.findMany({
    where: {
      isDeleted: false,
      status: "ACTIVE",
      ...(type ? { transporterType: { equals: type, mode: "insensitive" } } : {}),
      ...(search ? { transporterName: { contains: search, mode: "insensitive" } } : {}),
    },
    select: TRANSPORTER_SELECT,
    orderBy: { transporterName: "asc" },
  });
  return ApiResponse.success(res, 200, "Transporters fetched.", data);
});

export const createTransporter = asyncHandler(async (req, res) => {
  const { transporterName, transporterType, mobileNumber, contactPerson } = req.body;
  const name = transporterName.trim();
  const existing = await prisma.transporter.findFirst({
    where: { transporterName: { equals: name, mode: "insensitive" } },
    select: { ...TRANSPORTER_SELECT, isDeleted: true },
  });
  if (existing && !existing.isDeleted) {
    throw new ApiError(409, `Transporter "${existing.transporterName}" already exists${existing.transporterType ? ` (${existing.transporterType})` : ""}. Select it from the list.`);
  }
  if (existing) throw new ApiError(409, "A deleted transporter has this name. Ask admin to restore it.");

  const transporter = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('code:transporter'))`;
    return tx.transporter.create({
      data: { createdBy: req.user.id, updatedBy: req.user.id,
        transporterCode: await nextCode(tx, "transporter", "transporterCode", "TRP-"),
        transporterName: name,
        transporterType,
        mobileNumber: mobileNumber.trim(),
        contactPerson: contactPerson?.trim() || null,
        status: "ACTIVE",
      },
      select: TRANSPORTER_SELECT,
    });
  });
  return ApiResponse.success(res, 201, "Transporter added.", transporter);
});

export const registerVehicleAndDriver = asyncHandler(async (req, res) => {
  const { vehicle: v, transporterId, customerId, vendorId, driver: d } = req.body;
  const regNo = v.registrationNumber.trim().toUpperCase();

  const [transporter, vehicles] = await Promise.all([
    prisma.transporter.findUnique({ where: { id: transporterId }, select: { ...TRANSPORTER_SELECT, isDeleted: true, status: true } }),
    // Registration numbers are compared without spaces / dashes ("UP 32 AB 1234" = "UP32AB1234")
    prisma.vehicle.findMany({ select: { id: true, registrationNumber: true, isDeleted: true } }),
  ]);
  if (!transporter || transporter.isDeleted || transporter.status !== "ACTIVE") throw new ApiError(404, "Transporter not found.");
  // Private vehicle → its customer is saved on the vehicle (pre-selected at gate entry)
  const isPrivate = String(transporter.transporterType || "").toLowerCase() === "private";
  let customer = null;
  let supplier = null;
  if (isPrivate) {
    if (!customerId && !vendorId) throw new ApiError(422, "Private vehicle: select the customer or the supplier.");
    if (customerId) {
      customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, partyName: true, isDeleted: true, status: true } });
      if (!customer || customer.isDeleted || customer.status !== "ACTIVE") throw new ApiError(404, "Customer not found.");
    }
    if (vendorId) {
      supplier = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true, vendorName: true, isDeleted: true, status: true } });
      if (!supplier || supplier.isDeleted || supplier.status !== "ACTIVE") throw new ApiError(404, "Supplier not found.");
    }
  }
  const dup = vehicles.find((x) => normRegNo(x.registrationNumber) === normRegNo(regNo));
  if (dup) {
    throw new ApiError(409, dup.isDeleted
      ? `${dup.registrationNumber} was deleted in admin. Ask admin to restore it.`
      : `${dup.registrationNumber} is already registered. Use the Registered tab.`);
  }

  let existingDriver = null;
  if (d.mode === "existing") {
    existingDriver = await prisma.user.findUnique({ where: { id: d.driverId }, select: { id: true, name: true, roles: true, status: true, assignedVehicle: true } });
    if (!existingDriver || !existingDriver.roles?.includes(DRIVER_ROLE)) throw new ApiError(404, "Driver not found.");
    if (existingDriver.status !== "ACTIVE") throw new ApiError(400, "Driver is not active.");
    // A driver on a trip cannot be assigned to this new vehicle
    await assertDriverFree({ driverId: existingDriver.id, name: existingDriver.name });
  } else {
    const byPhone = await prisma.user.findUnique({ where: { phone: d.phone.trim() }, select: { id: true } });
    if (byPhone) throw new ApiError(409, "This mobile number is already registered. Choose 'Existing driver'.");
  }

  const hashed = d.mode === "new" ? await hashPassword(generateInitialPassword(d.name.trim())) : null;

  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('code:vehicle'))`;
    let driver;
    if (d.mode === "new") {
      const userId = await generateUserId(tx);
      driver = await tx.user.create({
        data: { createdBy: req.user.id, updatedBy: req.user.id,
          userId,
          name: d.name.trim(),
          phone: d.phone.trim(),
          email: `${userId.toLowerCase()}@driver.local`,
          gender: d.gender,
          password: hashed,
          roles: [DRIVER_ROLE],
          status: "ACTIVE",
          mustChangePassword: true,
          drivingLicenceNumber: d.drivingLicenceNumber.trim(),
          licenceExpiryDate: d.licenceExpiryDate,
          transporter: transporter.transporterName,
          assignedVehicle: regNo,
        },
        select: { id: true, userId: true, name: true, phone: true },
      });
    } else {
      // The driver moves to this vehicle: free the vehicle he was assigned to before
      const prevKey = normRegNo(existingDriver.assignedVehicle);
      if (prevKey) {
        const prev = vehicles.find((x) => normRegNo(x.registrationNumber) === prevKey);
        if (prev) {
          await tx.vehicle.updateMany({
            where: { id: prev.id, assignedDriver: existingDriver.name },
            data: { assignedDriver: null },
          });
        }
      }
      driver = await tx.user.update({
        where: { id: existingDriver.id },
        data: { updatedBy: req.user.id, assignedVehicle: regNo, transporter: transporter.transporterName },
        select: { id: true, userId: true, name: true, phone: true },
      });
    }

    const vehicle = await tx.vehicle.create({
      data: { createdBy: req.user.id, updatedBy: req.user.id,
        vehicleId: await nextCode(tx, "vehicle", "vehicleId", "VEH-"),
        registrationNumber: regNo,
        vehicleType: v.vehicleType,
        model: v.model || null,
        customerId: customer?.id || null,
        vendorId: supplier?.id || null,
        ownershipType: transporter.transporterType || "Own",
        ownerTransporter: transporter.transporterName,
        assignedDriver: driver.name,
        currentAvailability: v.currentAvailability,
        operationalStatus: v.operationalStatus,
        remarks: `Registered at gate by ${req.user.name || "Gate"}`,
      },
      select: { id: true, vehicleId: true, registrationNumber: true, vehicleType: true, ownershipType: true, ownerTransporter: true, customerId: true, vendorId: true },
    });
    return { vehicle, driver };
  });

  return ApiResponse.success(res, 201, `${result.vehicle.registrationNumber} registered with driver ${result.driver.name}.`, {
    ...result,
    transporter: { id: transporter.id, transporterName: transporter.transporterName, transporterType: transporter.transporterType },
    customer: customer ? { id: customer.id, partyName: customer.partyName } : null,
    // Saved on the vehicle too: pre-selected at every inward gate entry
    supplier: supplier ? { id: supplier.id, vendorName: supplier.vendorName } : null,
  });
});
