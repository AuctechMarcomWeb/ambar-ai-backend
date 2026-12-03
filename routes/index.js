/**
 * Root API router.
 * Mounts all feature routers under /api/v1
 */

import { Router } from "express";
import authRoutes from "./auth.routes.js";
import userRoutes from "./user.routes.js";
import assetCategoryRoutes from "./assetCategory.routes.js";
import prisma from "../config/db.js";

const router = Router();

// ── Health check ───────────────────────────────
router.get("/health", async (req, res) => {
  let dbStatus = "CONNECTED";
  let httpStatus = 200;

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbStatus = "DISCONNECTED";
    httpStatus = 503;
  }

  return res.status(httpStatus).json({
    success: httpStatus === 200,
    message: httpStatus === 200 ? "Server is running." : "Database connection unavailable.",
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

// ── Feature routers ────────────────────────────
router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/asset-categories", assetCategoryRoutes);

export default router;
