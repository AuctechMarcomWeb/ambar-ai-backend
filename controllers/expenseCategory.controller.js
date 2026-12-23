/**
 * Expense Category Controller
 * categoryId auto: "EXP-0001", "EXP-0002"...
 */
import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";

// ============ CREATE EXPENSE CATEGORY ============
export const createExpenseCategory = asyncHandler(async (req, res) => {
  const { categoryName, categoryCode, expenseType, approvalRequired, description, status } = req.body;

  // Check duplicate category name
  const existingName = await prisma.expenseCategory.findFirst({
    where: { categoryName: { equals: categoryName.trim(), mode: "insensitive" }, isDeleted: false },
  });
  if (existingName) {
    throw new ApiError(400, "Category name already exists.");
  }

  // Check duplicate category code
  const existingCode = await prisma.expenseCategory.findFirst({
    where: { categoryCode: { equals: categoryCode.toUpperCase().trim(), mode: "insensitive" }, isDeleted: false },
  });
  if (existingCode) {
    throw new ApiError(400, "Category code already exists.");
  }

  // Generate categoryId (EXP-0001, EXP-0002...)
  const lastCategory = await prisma.expenseCategory.findFirst({
    orderBy: { createdAt: "desc" },
    select: { categoryId: true },
  });

  let nextNumber = 1;
  if (lastCategory?.categoryId) {
    const match = lastCategory.categoryId.match(/^EXP-(\d+)$/);
    if (match) nextNumber = parseInt(match[1], 10) + 1;
  }
  const categoryId = `EXP-${String(nextNumber).padStart(4, "0")}`;

  const expenseCategory = await prisma.expenseCategory.create({
    data: {
      categoryId,
      categoryName:     categoryName.trim(),
      categoryCode:     categoryCode.toUpperCase().trim(),
      expenseType,
      approvalRequired: approvalRequired ?? false,
      description:      description || null,
      status:           status || "ACTIVE",
    },
  });

  return ApiResponse.success(res, 201, "Expense category created successfully.", expenseCategory);
});

// ============ GET ALL EXPENSE CATEGORIES (WITH PAGINATION & FILTERS) ============
export const getExpenseCategories = asyncHandler(async (req, res) => {
  const { search, expenseType, status, includeDeleted = "false", startDate, endDate, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const { isPagination, page, limit, skip } = parsePagination(req.query);

  const where = { isDeleted: includeDeleted === "true" ? undefined : false };

  if (search) {
    const term = search.trim();
    where.OR = [
      { categoryName: { contains: term, mode: "insensitive" } },
      { categoryCode: { contains: term, mode: "insensitive" } },
      { categoryId:   { contains: term } },
    ];
  }

  if (expenseType) where.expenseType = expenseType;
  if (status) where.status = status;

  if (startDate || endDate) {
    where.createdAt = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(new Date(endDate).setHours(23, 59, 59, 999)) }),
    };
  }

  const safeSortBy = ["categoryId", "categoryName", "categoryCode", "expenseType", "status", "createdAt"].includes(sortBy) ? sortBy : "createdAt";

  const [total, categories] = await Promise.all([
    prisma.expenseCategory.count({ where }),
    prisma.expenseCategory.findMany({
      where,
      orderBy: { [safeSortBy]: sortOrder },
      ...(isPagination ? { skip, take: limit } : {}),
    }),
  ]);

  return ApiResponse.success(res, 200, "Expense categories fetched successfully.", categories, {
    pagination: buildPaginationMeta({ isPagination, totalRecords: total, page, limit }),
  });
});

// ============ GET EXPENSE CATEGORY BY ID ============
export const getExpenseCategoryById = asyncHandler(async (req, res) => {
  const expenseCategory = await prisma.expenseCategory.findUnique({ where: { id: req.params.id } });
  if (!expenseCategory || expenseCategory.isDeleted) {
    throw new ApiError(404, "Expense category not found.");
  }

  return ApiResponse.success(res, 200, "Expense category fetched successfully.", expenseCategory);
});

// ============ UPDATE EXPENSE CATEGORY ============
export const updateExpenseCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { categoryName, categoryCode, expenseType, approvalRequired, description } = req.body;

  const existing = await prisma.expenseCategory.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) {
    throw new ApiError(404, "Expense category not found.");
  }

  // Check duplicate category name
  if (categoryName !== undefined) {
    const duplicate = await prisma.expenseCategory.findFirst({
      where: {
        categoryName: { equals: categoryName.trim(), mode: "insensitive" },
        isDeleted: false,
        id: { not: id },
      },
    });
    if (duplicate) {
      throw new ApiError(400, "Category name already exists.");
    }
  }

  // Check duplicate category code
  if (categoryCode !== undefined) {
    const duplicate = await prisma.expenseCategory.findFirst({
      where: {
        categoryCode: { equals: categoryCode.toUpperCase().trim(), mode: "insensitive" },
        isDeleted: false,
        id: { not: id },
      },
    });
    if (duplicate) {
      throw new ApiError(400, "Category code already exists.");
    }
  }

  const data = {};
  if (categoryName     !== undefined) data.categoryName     = categoryName.trim();
  if (categoryCode     !== undefined) data.categoryCode     = categoryCode.toUpperCase().trim();
  if (expenseType      !== undefined) data.expenseType      = expenseType;
  if (approvalRequired !== undefined) data.approvalRequired = approvalRequired;
  if (description      !== undefined) data.description      = description || null;

  if (Object.keys(data).length === 0) {
    throw new ApiError(400, "No fields to update.");
  }

  const updated = await prisma.expenseCategory.update({ where: { id }, data });
  return ApiResponse.success(res, 200, "Expense category updated successfully.", updated);
});

// ============ UPDATE STATUS ============
export const updateExpenseCategoryStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const existing = await prisma.expenseCategory.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) {
    throw new ApiError(404, "Expense category not found.");
  }

  const updated = await prisma.expenseCategory.update({ where: { id }, data: { status } });
  return ApiResponse.success(res, 200, "Status updated successfully.", updated);
});

// ============ SOFT DELETE ============
export const deleteExpenseCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.expenseCategory.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) {
    throw new ApiError(404, "Expense category not found.");
  }

  await prisma.expenseCategory.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });

  return ApiResponse.success(res, 200, "Expense category deleted successfully.", null);
});
