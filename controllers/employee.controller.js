/**
 * Employee Controller
 * Employee = User with any role EXCEPT DRIVER_TRANSPORTER.
 * empId auto: "EMP-0001", "EMP-0002"...
 * userId = AMBxxxxx (same auto-generate as users)
 *
 * Extra fields: empId, departmentId, designationId,
 *   reportingSeniorId, facilityId, dateOfJoining,
 *   address, operationalResponsibilities, profilePhoto
 */
import prisma from "../config/db.js";
import { withAuthors, withAuthor } from "../utils/authors.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { generateUserId } from "../utils/generateUserId.js";
import { generateInitialPassword, hashPassword } from "../utils/generatePassword.js";
import { nextEmpId } from "../utils/generateEmpId.js";

const DRIVER_ROLE = "DRIVER_TRANSPORTER";

// Fields to return — no password, no tokens
const EMP_SELECT = {
  id: true, userId: true, empId: true, name: true, phone: true,
  email: true, gender: true, roles: true, status: true,
  mustChangePassword: true, lastLoginAt: true,
  createdAt: true, updatedAt: true, createdBy: true, updatedBy: true,
  // Employee-specific
  departmentId: true, designationId: true, reportingSeniorId: true,
  facilityId: true, dateOfJoining: true, address: true,
  operationalResponsibilities: true, profilePhoto: true,
};

// Populate relations for response
const EMP_INCLUDE = {
  select: {
    ...EMP_SELECT,
    // Not real Prisma relations — fetch separately
  },
};

/* ── Helpers ──────────────────────────────── */
async function populateEmployee(user) {
  if (!user) return null;

  const [dept, desig, senior, facility] = await Promise.all([
    user.departmentId
      ? prisma.department.findUnique({ where: { id: user.departmentId }, select: { id: true, departmentId: true, departmentName: true, departmentCode: true } })
      : null,
    user.designationId
      ? prisma.designation.findUnique({ where: { id: user.designationId }, select: { id: true, designationId: true, designationName: true, designationCode: true } })
      : null,
    user.reportingSeniorId
      ? prisma.user.findUnique({ where: { id: user.reportingSeniorId }, select: { id: true, userId: true, empId: true, name: true } })
      : null,
    user.facilityId
      ? prisma.location.findUnique({ where: { id: user.facilityId }, select: { id: true, locationId: true, locationName: true, locationCode: true } })
      : null,
  ]);

  return {
    ...user,
    department:      dept     || null,
    designation:     desig    || null,
    reportingSenior: senior   || null,
    facility:        facility || null,
  };
}

/* ── Create Employee ──────────────────────── */
export const createEmployee = asyncHandler(async (req, res) => {
  const {
    name, phone, email, gender, roles, status,
    departmentId, designationId, reportingSeniorId, facilityId,
    dateOfJoining, address, operationalResponsibilities, profilePhoto,
  } = req.body;

  // No DRIVER_TRANSPORTER role allowed here
  if (roles.includes(DRIVER_ROLE)) {
    throw new ApiError(400, "Use Driver Master to create drivers.");
  }

  // Duplicate phone/email check
  const [byPhone, byEmail] = await Promise.all([
    prisma.user.findUnique({ where: { phone: phone.trim() }, select: { id: true } }),
    email ? prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true } }) : null,
  ]);
  if (byPhone) throw new ApiError(409, "Phone number already registered.");
  if (byEmail) throw new ApiError(409, "Email already registered.");

  // Auto-generate IDs + password
  const [userId, empId] = await Promise.all([
    generateUserId(prisma),
    nextEmpId(),
  ]);
  const plainPassword = generateInitialPassword(name.trim());
  const hashedPass    = await hashPassword(plainPassword);

  const employee = await prisma.user.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      userId,
      empId,
      name:                       name.trim(),
      phone:                      phone.trim(),
      email:                      email?.toLowerCase().trim() || `${userId.toLowerCase()}@employee.local`,
      gender,
      password:                   hashedPass,
      roles,
      status:                     status || "ACTIVE",
      mustChangePassword:         true,
      departmentId:               departmentId   || null,
      designationId:              designationId  || null,
      reportingSeniorId:          reportingSeniorId || null,
      facilityId:                 facilityId     || null,
      dateOfJoining:              dateOfJoining  || null,
      address:                    address        || null,
      operationalResponsibilities: operationalResponsibilities || null,
      profilePhoto:               profilePhoto   || null,
    },
    select: EMP_SELECT,
  });

  const populated = await populateEmployee(employee);
  return ApiResponse.success(res, 201, "Employee created successfully.", populated);
});

/* ── Get All Employees ────────────────────── */
export const getAllEmployees = asyncHandler(async (req, res) => {
  const {
    search, role, departmentId, designationId, facilityId,
    status, sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const ALLOWED_SORT = ["createdAt", "updatedAt", "name", "userId", "empId", "status"];
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : "createdAt";

  // Exclude DRIVER_TRANSPORTER from employee list
  const where = {
    NOT: { roles: { has: DRIVER_ROLE } },
    roles: { isEmpty: false },
  };

  if (status)       where.status       = status;
  if (departmentId) where.departmentId = departmentId;
  if (designationId)where.designationId= designationId;
  if (facilityId)   where.facilityId   = facilityId;

  if (role) {
    // Filter by specific role
    where.roles = { has: role };
  } else {
    where.NOT = { roles: { has: DRIVER_ROLE } };
  }

  if (search) {
    const term = search.trim();
    where.OR = [
      { name:   { contains: term, mode: "insensitive" } },
      { userId: { contains: term } },
      { empId:  { contains: term } },
      { phone:  { contains: term } },
      { email:  { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, employees] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: EMP_SELECT,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  // Populate relations for all employees
  const populated = await Promise.all(employees.map(populateEmployee));

  return ApiResponse.success(res, 200, "Employees fetched successfully.", await withAuthors(populated), {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ── Get By ID / EmpId ────────────────────── */
export const getEmployeeById = asyncHandler(async (req, res) => {
  const employee = await prisma.user.findFirst({
    where: { id: req.params.id, NOT: { roles: { has: DRIVER_ROLE } } },
    select: EMP_SELECT,
  });
  if (!employee) throw new ApiError(404, "Employee not found.");
  return ApiResponse.success(res, 200, "Employee fetched successfully.", await withAuthor(await populateEmployee(employee)));
});

export const getEmployeeByEmpId = asyncHandler(async (req, res) => {
  const employee = await prisma.user.findFirst({
    where: { empId: req.params.empId.toUpperCase(), NOT: { roles: { has: DRIVER_ROLE } } },
    select: EMP_SELECT,
  });
  if (!employee) throw new ApiError(404, "Employee not found.");
  return ApiResponse.success(res, 200, "Employee fetched successfully.", await withAuthor(await populateEmployee(employee)));
});

/* ── Update Employee ──────────────────────── */
export const updateEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.user.findFirst({
    where: { id, NOT: { roles: { has: DRIVER_ROLE } } },
    select: { id: true, phone: true, email: true },
  });
  if (!existing) throw new ApiError(404, "Employee not found.");

  const {
    name, phone, email, gender, roles,
    departmentId, designationId, reportingSeniorId, facilityId,
    dateOfJoining, address, operationalResponsibilities, profilePhoto,
  } = req.body;

  if (roles?.includes(DRIVER_ROLE)) {
    throw new ApiError(400, "Cannot assign DRIVER_TRANSPORTER role to employees.");
  }

  const data = {};
  if (name  !== undefined) data.name   = name.trim();
  if (gender !== undefined) data.gender = gender;
  if (roles  !== undefined) data.roles  = roles;

  if (phone !== undefined) {
    const conflict = await prisma.user.findUnique({ where: { phone: phone.trim() } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Phone already in use.");
    data.phone = phone.trim();
  }

  if (email !== undefined) {
    const norm = email?.toLowerCase().trim() || null;
    if (norm) {
      const conflict = await prisma.user.findUnique({ where: { email: norm } });
      if (conflict && conflict.id !== id) throw new ApiError(409, "Email already in use.");
    }
    data.email = norm;
  }

  // Employee-specific fields
  if (departmentId              !== undefined) data.departmentId              = departmentId || null;
  if (designationId             !== undefined) data.designationId             = designationId || null;
  if (reportingSeniorId         !== undefined) data.reportingSeniorId         = reportingSeniorId || null;
  if (facilityId                !== undefined) data.facilityId                = facilityId || null;
  if (dateOfJoining             !== undefined) data.dateOfJoining             = dateOfJoining || null;
  if (address                   !== undefined) data.address                   = address || null;
  if (operationalResponsibilities !== undefined) data.operationalResponsibilities = operationalResponsibilities || null;
  if (profilePhoto              !== undefined) data.profilePhoto              = profilePhoto || null;

  const updated = await prisma.user.update({ where: { id }, data: { ...data, updatedBy: req.user.id }, select: EMP_SELECT });
  return ApiResponse.success(res, 200, "Employee updated successfully.", await populateEmployee(updated));
});

/* ── Update Status ────────────────────────── */
export const updateEmployeeStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.user.findFirst({
    where: { id, NOT: { roles: { has: DRIVER_ROLE } } },
    select: { id: true },
  });
  if (!existing) throw new ApiError(404, "Employee not found.");

  const updated = await prisma.user.update({
    where: { id },
    data: { updatedBy: req.user.id,
      status,
      ...(status === "INACTIVE" ? { passwordChangedAt: new Date() } : {}),
    },
    select: EMP_SELECT,
  });

  return ApiResponse.success(res, 200, "Employee status updated.", await populateEmployee(updated));
});

/* ── Delete Employee ──────────────────────── */
export const deleteEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.user.findFirst({
    where: { id, NOT: { roles: { has: DRIVER_ROLE } } },
    select: { id: true, userId: true },
  });
  if (!existing) throw new ApiError(404, "Employee not found.");

  // Soft delete — INACTIVE + token invalidate
  await prisma.user.update({
    where: { id },
    data: { updatedBy: req.user.id, status: "INACTIVE", passwordChangedAt: new Date() },
  });
  await prisma.otp.deleteMany({ where: { userId: id } });

  return ApiResponse.success(res, 200, "Employee deleted successfully.", null);
});
