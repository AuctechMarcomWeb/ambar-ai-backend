import express from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { updateSlaTimesSchema } from "../validators/slaTime.validator.js";
import { listSlaTimes, updateSlaTimes } from "../controllers/slaTime.controller.js";

const router = express.Router();
router.use(authenticate);

router.get("/", listSlaTimes);
router.put(
  "/",
  authorizeRoles("SUPERADMIN", "ADMIN", "HOD", "DIRECTOR"),
  validate(updateSlaTimesSchema),
  updateSlaTimes,
);

export default router;
