/**
 * Root API router.
 * Mounts all feature routers under /api/v1
 */

import { Router } from "express";
import authRoutes from "./auth.routes.js";
import userRoutes from "./user.routes.js";
import assetCategoryRoutes from "./assetCategory.routes.js";
import companyRoutes from "./company.routes.js";
import locationRoutes from "./location.routes.js";
import departmentRoutes from "./department.routes.js";
import designationRoutes from "./designation.routes.js";
import assetRoutes from "./asset.routes.js";
import customerRoutes from "./customer.routes.js";
import vendorRoutes from "./vendor.routes.js";
import transporterRoutes from "./transporter.routes.js";
import vehicleRoutes from "./vehicle.routes.js";
import driverRoutes from "./driver.routes.js";
import employeeRoutes from "./employee.routes.js";
import tripRoutes from "./trip.routes.js";
import uploadRoutes from "./upload.routes.js";
import materialRoutes from "./material.routes.js";
import unitRoutes from "./unit.routes.js";
import reportRoutes from "./report.routes.js";
import gateVisitRoutes from "./gateVisit.routes.js";
import gateRegistrationRoutes from "./gateRegistration.routes.js";
import notificationRoutes from "./notification.routes.js";
import expenseCategoryRoutes from "./expenseCategory.routes.js";
import slaTimeRoutes from "./slaTime.routes.js";
import directorAiRoutes from "./directorAi.routes.js";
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
router.use("/companies", companyRoutes);
router.use("/locations", locationRoutes);
router.use("/departments", departmentRoutes);
router.use("/designations", designationRoutes);
router.use("/assets", assetRoutes);
router.use("/customers", customerRoutes);
router.use("/vendors", vendorRoutes);
router.use("/transporters", transporterRoutes);
router.use("/vehicles", vehicleRoutes);
router.use("/drivers", driverRoutes);
router.use("/employees", employeeRoutes);
router.use("/trips", tripRoutes);
router.use("/upload", uploadRoutes);
router.use("/materials", materialRoutes);
router.use("/units", unitRoutes);
router.use("/reports", reportRoutes);
router.use("/gate-visits", gateVisitRoutes);
router.use("/gate-registration", gateRegistrationRoutes);
router.use("/notifications", notificationRoutes);
router.use("/expense-categories", expenseCategoryRoutes);
router.use("/sla-times", slaTimeRoutes);
router.use("/ai", directorAiRoutes);

export default router;
