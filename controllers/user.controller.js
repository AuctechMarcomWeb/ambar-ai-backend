/**
 * User Controller
 * All user-management logic lives here: create, list, get, update, status, delete.
 */

import prisma from "../config/db.js";
import { withAuthors, withAuthor } from "../utils/authors.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { generateUserId } from "../utils/generateUserId.js";
import { generateInitialPassword, hashPassword } from "../utils/generatePassword.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";
import { ALLOWED_SORT_FIELDS, ROLES } from "../utils/constants.js";
import { sanitizeUser } from "./auth.controller.js";

// Strip sensitive fields and return only safe fields
const SAFE_FIELDS = { password: true, resetToken: true, resetTokenExpiry: true, passwordChangedAt: true };

/* ────────────────────────────────────────────────
 * 1. Create User
 * ──────────────────────────────────────────────── */

export const createUser = asyncHandler(async (req, res) => {
  const { name, phone, email, gender, roles, status } = req.body;

  // Only a SuperAdmin can assign the SUPERADMIN role
  if (roles.includes(ROLES.SUPERADMIN) && !req.user.roles.includes(ROLES.SUPERADMIN)) {
    throw new ApiError(403, "Only a Super Admin can assign the SUPERADMIN role.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();

  // Duplicate check
  const [byEmail, byPhone] = await Promise.all([
    prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } }),
    prisma.user.findUnique({ where: { phone: normalizedPhone }, select: { id: true } }),
  ]);
  if (byEmail) throw new ApiError(409, "Email address is already registered.");
  if (byPhone) throw new ApiError(409, "Phone number is already registered.");

  // Auto-generated: unique userId + initial password (FirstName@123)
  const userId = await generateUserId(prisma);
  const password = await hashPassword(generateInitialPassword(name.trim()));

  const user = await prisma.user.create({
    data: { createdBy: req.user.id, updatedBy: req.user.id,
      userId,
      name: name.trim(),
      phone: normalizedPhone,
      email: normalizedEmail,
      gender,
      password,
      roles: [...new Set(roles)], // duplicate roles hata do
      status: status || "ACTIVE",
      mustChangePassword: true,
    },
  });

  return ApiResponse.success(res, 201, "User created successfully.", sanitizeUser(user));
});

/* ────────────────────────────────────────────────
 * 2. Get All Users (pagination + filters + search)
 * ──────────────────────────────────────────────── */

export const getAllUsers = asyncHandler(async (req, res) => {
  const {
    search, role, status, gender,
    startDate, endDate, lastLoginStartDate, lastLoginEndDate,
    sortBy = "createdAt", sortOrder = "desc",
  } = req.query;

  const { page, limit, skip, isPagination } = parsePagination(req.query);
  const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : "createdAt";

  // Build filters
  const where = {};

  if (search) {
    const term = search.trim();
    where.OR = [
      { name: { contains: term, mode: "insensitive" } },
      { email: { contains: term, mode: "insensitive" } },
      { phone: { contains: term, mode: "insensitive" } },
      { userId: { contains: term, mode: "insensitive" } },
    ];
  }

  if (role) where.roles = { hasSome: role.split(",").map((r) => r.trim().toUpperCase()) };
  if (status) where.status = status;
  if (gender) where.gender = gender;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(endDate) }),
    };
  }

  if (lastLoginStartDate || lastLoginEndDate) {
    where.lastLoginAt = {
      ...(lastLoginStartDate && { gte: new Date(lastLoginStartDate) }),
      ...(lastLoginEndDate && { lte: new Date(lastLoginEndDate) }),
    };
  }

  const findOptions = {
    where,
    orderBy: { [safeSortBy]: sortOrder },
    omit: SAFE_FIELDS,
    ...(isPagination ? { skip, take: limit } : {}),
  };

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany(findOptions),
  ]);

  // Collect all relation IDs
  const deptIds    = [...new Set(users.map((u) => u.departmentId).filter(Boolean))];
  const desigIds   = [...new Set(users.map((u) => u.designationId).filter(Boolean))];
  const seniorIds  = [...new Set(users.map((u) => u.reportingSeniorId).filter(Boolean))];
  const facIds     = [...new Set(users.map((u) => u.facilityId).filter(Boolean))];

  // Fetch all in parallel (4 queries total regardless of user count)
  const [depts, desigs, seniors, facilities] = await Promise.all([
    deptIds.length
      ? prisma.department.findMany({
          where: { id: { in: deptIds } },
          select: { id: true, departmentId: true, departmentName: true, departmentCode: true },
        })
      : [],
    desigIds.length
      ? prisma.designation.findMany({
          where: { id: { in: desigIds } },
          select: { id: true, designationId: true, designationName: true, designationCode: true },
        })
      : [],
    seniorIds.length
      ? prisma.user.findMany({
          where: { id: { in: seniorIds } },
          select: { id: true, userId: true, empId: true, name: true },
        })
      : [],
    facIds.length
      ? prisma.location.findMany({
          where: { id: { in: facIds } },
          select: { id: true, locationId: true, locationName: true, locationCode: true },
        })
      : [],
  ]);

  // Build lookup maps
  const deptMap    = Object.fromEntries(depts.map((d) => [d.id, d]));
  const desigMap   = Object.fromEntries(desigs.map((d) => [d.id, d]));
  const seniorMap  = Object.fromEntries(seniors.map((s) => [s.id, s]));
  const facMap     = Object.fromEntries(facilities.map((f) => [f.id, f]));

  // Attach relations to each user
  const populated = users.map((user) => ({
    ...user,
    department:      deptMap[user.departmentId]      || null,
    designation:     desigMap[user.designationId]    || null,
    reportingSenior: seniorMap[user.reportingSeniorId] || null,
    facility:        facMap[user.facilityId]          || null,
  }));

  return ApiResponse.success(res, 200, "Users fetched successfully.", await withAuthors(populated), {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

/* ────────────────────────────────────────────────
 * 2b. Dispatch Managers list (for the Transport Manager assign flow)
 * ──────────────────────────────────────────────── */
// ?companyId=… → only managers whose facility (Location) belongs to that company.
// Managers with no facility set are listed too (so nobody is hidden by missing data),
// flagged sameCompany:false; the company's own managers come first.
export const getDispatchManagers = asyncHandler(async (req, res) => {
  const companyId = typeof req.query.companyId === "string" ? req.query.companyId.trim() : "";
  const users = await prisma.user.findMany({
    where: {
      roles: { has: "DISPATCH" },
      status: "ACTIVE",
      ...(companyId ? { OR: [{ Location: { companyId } }, { facilityId: null }] } : {}),
    },
    select: {
      id: true, userId: true, name: true, email: true, phone: true, roles: true,
      Location: { select: { locationName: true, companyId: true } },
    },
    orderBy: { name: "asc" },
  });

  const data = users
    .map(({ Location, ...u }) => ({
      ...u,
      facilityName: Location?.locationName || null,
      sameCompany: companyId ? Location?.companyId === companyId : null,
    }))
    .sort((a, b) => (b.sameCompany === true) - (a.sameCompany === true));

  return ApiResponse.success(res, 200, "Dispatch managers fetched successfully.", data);
});

/* ────────────────────────────────────────────────
 * 3. Get User (UUID se / public userId se)
 * ──────────────────────────────────────────────── */

export const getUserById = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    omit: SAFE_FIELDS,
  });
  if (!user) throw new ApiError(404, "User not found.");
  return ApiResponse.success(res, 200, "User fetched successfully.", await withAuthor(user));
});

export const getUserByUserId = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { userId: req.params.userId.trim().toUpperCase() },
    omit: SAFE_FIELDS,
  });
  if (!user) throw new ApiError(404, "User not found.");
  return ApiResponse.success(res, 200, "User fetched successfully.", await withAuthor(user));
});

/* ────────────────────────────────────────────────
 * 4. Update User
 * id / userId / password / lastLoginAt are never updated
 * ──────────────────────────────────────────────── */

export const updateUser = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, phone, email, gender, roles, status } = req.body;

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "User not found.");

  // Only a SuperAdmin can modify a SuperAdmin account
  if (existing.roles.includes("SUPERADMIN") && !req.user.roles.includes("SUPERADMIN")) {
    throw new ApiError(403, "Only a Super Admin can modify another Super Admin's account.");
  }

  // Check for assigning the SUPERADMIN role
  if (roles?.includes(ROLES.SUPERADMIN) && !req.user.roles.includes(ROLES.SUPERADMIN)) {
    throw new ApiError(403, "Only a Super Admin can assign the SUPERADMIN role.");
  }

  const data = {};
  if (name !== undefined) data.name = name.trim();
  if (gender !== undefined) data.gender = gender;
  if (status !== undefined) data.status = status;
  if (roles !== undefined) data.roles = [...new Set(roles)];

  if (email !== undefined) {
    const normalized = email.trim().toLowerCase();
    const conflict = await prisma.user.findUnique({ where: { email: normalized } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Email address is already in use.");
    data.email = normalized;
  }

  if (phone !== undefined) {
    const normalized = phone.trim();
    const conflict = await prisma.user.findUnique({ where: { phone: normalized } });
    if (conflict && conflict.id !== id) throw new ApiError(409, "Phone number is already in use.");
    data.phone = normalized;
  }

  const updated = await prisma.user.update({ where: { id }, data: { ...data, updatedBy: req.user.id } });
  return ApiResponse.success(res, 200, "User updated successfully.", sanitizeUser(updated));
});

/* ────────────────────────────────────────────────
 * 5. Update Status (ACTIVE / INACTIVE)
 * ──────────────────────────────────────────────── */

export const updateUserStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "User not found.");

  // The last active SuperAdmin cannot be deactivated
  if (status === "INACTIVE" && existing.roles.includes("SUPERADMIN")) {
    const count = await prisma.user.count({
      where: { roles: { has: "SUPERADMIN" }, status: "ACTIVE" },
    });
    if (count <= 1) throw new ApiError(409, "Cannot deactivate the last active Super Admin.");
  }

  const updated = await prisma.user.update({
    where: { id },
    data: { updatedBy: req.user.id,
      status,
      // Inactive hote hi saare tokens invalidate
      ...(status === "INACTIVE" ? { passwordChangedAt: new Date() } : {}),
    },
  });

  return ApiResponse.success(res, 200, "User status updated successfully.", sanitizeUser(updated));
});

/* ────────────────────────────────────────────────
 * 6. Delete User
 * ──────────────────────────────────────────────── */

export const deleteUser = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "User not found.");

  // Cannot delete yourself
  if (existing.id === req.user.id) {
    throw new ApiError(409, "You cannot delete your own account.");
  }

  // The last active SuperAdmin cannot be deleted
  if (existing.roles.includes("SUPERADMIN")) {
    const count = await prisma.user.count({
      where: { roles: { has: "SUPERADMIN" }, status: "ACTIVE" },
    });
    if (count <= 1) throw new ApiError(409, "Cannot delete the last active Super Admin.");
  }

  // Clean up associated OTPs, then delete the user
  await prisma.otp.deleteMany({ where: { userId: id } });
  await prisma.user.delete({ where: { id } });

  return ApiResponse.success(res, 200, "User deleted successfully.", null);
});

/* ────────────────────────────────────────────────
 * Admin: Reset any user's password
 * Only SUPERADMIN / ADMIN can call this
 * ──────────────────────────────────────────────── */

export const adminResetPassword = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { newPassword } = req.body;

  if (!newPassword || newPassword.length < 8) {
    throw new ApiError(422, "Password must be at least 8 characters.");
  }

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "User not found.");

  const { hashPassword } = await import("../utils/generatePassword.js");
  const hashed = await hashPassword(newPassword);

  await prisma.user.update({
    where: { id },
    data: {
      password:          hashed,
      mustChangePassword: true,       // force change on next login
      passwordChangedAt: new Date(),  // invalidate old tokens
    },
  });

  return ApiResponse.success(res, 200, "Password reset successfully. User must change password on next login.", null);
});
