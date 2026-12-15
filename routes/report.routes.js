/**
 * Report Routes — /api/v1/reports
 * Sirf Admin / Director level (SUPERADMIN, ADMIN, DIRECTOR, HOD).
 *
 * GET /dashboard?range=today|7d|30d  (ya startDate & endDate)
 */
import { Router } from "express";
import * as reportController from "../controllers/report.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";

const router = Router();
router.use(authenticate);
router.use(authorizeRoles("SUPERADMIN", "ADMIN", "DIRECTOR", "HOD"));

router.get("/dashboard", reportController.getDashboardReport);

export default router;
