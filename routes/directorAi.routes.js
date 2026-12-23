import express from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { askDirectorAiSchema } from "../validators/directorAi.validator.js";
import { askDirector, directorStatus } from "../controllers/directorAi.controller.js";

// Director only (SuperAdmin kept for testing / support)
const router = express.Router();
router.use(authenticate, authorizeRoles("DIRECTOR", "SUPERADMIN"));

router.get("/director/status", directorStatus);
router.post("/director/ask", validate(askDirectorAiSchema), askDirector);

export default router;
