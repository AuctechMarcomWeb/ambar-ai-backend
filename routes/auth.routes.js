/**
 * Authentication routes.
 * Base: /api/v1/auth
 */

import { Router } from "express";
import * as authController from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { loginRateLimit, otpRateLimit } from "../middleware/rateLimit.middleware.js";
import {
  loginSchema,
  sendLoginOtpSchema,
  resendOtpSchema,
  verifyLoginOtpSchema,
  changePasswordSchema,
  sendForgotPasswordOtpSchema,
  verifyForgotPasswordOtpSchema,
  resetPasswordSchema,
  updateFcmTokenSchema,
} from "../validators/auth.validator.js";

const router = Router();

// ── Password login ─────────────────────────────
router.post("/login", loginRateLimit, validate(loginSchema), authController.login);

// ── OTP login ──────────────────────────────────
router.post(
  "/login/otp/send",
  // otpRateLimit,
  validate(sendLoginOtpSchema),
  authController.sendLoginOtp
);
router.post(
  "/login/otp/resend",
  // otpRateLimit,
  validate(resendOtpSchema),
  authController.resendLoginOtp
);
router.post(
  "/login/otp/verify",
  // loginRateLimit,
  validate(verifyLoginOtpSchema),
  authController.verifyLoginOtp
);

// ── Forgot / reset password ────────────────────
router.post(
  "/forgot-password/send-otp",
  // otpRateLimit,
  validate(sendForgotPasswordOtpSchema),
  authController.sendForgotPasswordOtp
);
router.post(
  "/forgot-password/resend-otp",
  otpRateLimit,
  validate(resendOtpSchema),
  authController.resendForgotPasswordOtp
);
router.post(
  "/forgot-password/verify-otp",
  otpRateLimit,
  validate(verifyForgotPasswordOtpSchema),
  authController.verifyForgotPasswordOtp
);
router.post("/reset-password", validate(resetPasswordSchema), authController.resetPassword);

// ── Authenticated routes ───────────────────────
router.get("/profile", authenticate, authController.getProfile);
router.patch(
  "/change-password",
  authenticate,
  validate(changePasswordSchema),
  authController.changePassword
);
router.patch(
  "/fcm-token",
  authenticate,
  validate(updateFcmTokenSchema),
  authController.updateFcmToken
);
router.post("/logout", authenticate, authController.logout);

export default router;
