/**
 * Report Routes — /api/v1/reports
 * Admin / Director level only (SUPERADMIN, ADMIN, DIRECTOR, HOD).
 *
 * GET /dashboard?range=today|7d|30d  (or startDate & endDate)
 * GET /director?range=today|7d|30d   (DIRECTOR, SUPERADMIN)
 */
import { Router } from "express";
import * as reportController from "../controllers/report.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";

const router = Router();
router.use(authenticate);
router.use(authorizeRoles("SUPERADMIN", "ADMIN", "DIRECTOR", "HOD"));

router.get("/dashboard", reportController.getDashboardReport);

// Director dashboard (oversight). Director + SuperAdmin only.
router.get("/director", authorizeRoles("DIRECTOR", "SUPERADMIN"), reportController.getDirectorReport);

export default router;
