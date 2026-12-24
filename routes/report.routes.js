/**
 * Report Routes — /api/v1/reports
 * Admin / Director level only (SUPERADMIN, ADMIN, DIRECTOR, HOD).
 *
 * GET /dashboard?range=today|7d|30d  (or startDate & endDate)
 * GET /director?range=today|7d|30d   (DIRECTOR, SUPERADMIN)
 *
 * Trip reports (startDate & endDate = YYYY-MM-DD, default current month).
 * Optional filters on all four: driverId, vehicleId, companyId, expenseType (name) / categoryId
 * GET /filters             lists for the filter dropdowns (drivers, vehicles, expense types, companies)
 * GET /expenses            driver expenses (date, driver, vehicle, type, distance, time)
 * GET /expenses/monthly    ?month=YYYY-MM  day × expense type
 * GET /delayed-trips       late trips (stage SLA / road time / delay reason)
 * GET /trip-performance    stage times, on-time %, driver-wise
 */
import { Router } from "express";
import * as reportController from "../controllers/report.controller.js";
import * as tripReport from "../controllers/tripReport.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";

const router = Router();
router.use(authenticate);
router.use(authorizeRoles("SUPERADMIN", "ADMIN", "DIRECTOR", "HOD"));

router.get("/dashboard", reportController.getDashboardReport);

// Director dashboard (oversight). Director + SuperAdmin only.
router.get("/director", authorizeRoles("DIRECTOR", "SUPERADMIN"), reportController.getDirectorReport);

// Trip reports (Director / Admin)
router.get("/filters", tripReport.getReportFilters);
router.get("/expenses", tripReport.getExpenseReport);
router.get("/expenses/monthly", tripReport.getMonthlyExpenseReport);
router.get("/delayed-trips", tripReport.getDelayedTripsReport);
router.get("/trip-performance", tripReport.getTripPerformanceReport);

export default router;
