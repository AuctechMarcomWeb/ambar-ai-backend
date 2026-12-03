/**
 * Zod validators for authentication endpoints.
 */

import { z } from "zod";
import { PASSWORD_REGEX, FCM_TOKEN_MAX_LENGTH } from "../utils/constants.js";

export const loginSchema = z.object({
  userId: z.string().trim().min(1, "userId is required."),
  password: z.string().min(1, "Password is required."),
  fcmToken: z.string().max(FCM_TOKEN_MAX_LENGTH).optional().nullable(),
});

export const sendLoginOtpSchema = z.object({
  identifier: z.string().trim().min(1, "Identifier (userId, email or phone) is required."),
});

export const resendOtpSchema = z.object({
  challengeId: z.string().uuid("challengeId must be a valid UUID."),
});

export const verifyLoginOtpSchema = z.object({
  challengeId: z.string().uuid("challengeId must be a valid UUID."),
  otp: z.string().length(6, "OTP must be exactly 6 digits.").regex(/^\d{6}$/, "OTP must be numeric."),
  fcmToken: z.string().max(FCM_TOKEN_MAX_LENGTH).optional().nullable(),
});

export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1, "Current password is required."),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .regex(
        PASSWORD_REGEX,
        "Password must contain at least one uppercase letter, one lowercase letter, one number and one special character."
      ),
  })
  .refine((data) => data.oldPassword !== data.newPassword, {
    message: "New password must differ from the current password.",
    path: ["newPassword"],
  });

export const sendForgotPasswordOtpSchema = z.object({
  email: z.string().trim().email("Invalid email address."),
});

export const verifyForgotPasswordOtpSchema = z.object({
  challengeId: z.string().uuid("challengeId must be a valid UUID."),
  otp: z.string().length(6, "OTP must be exactly 6 digits.").regex(/^\d{6}$/, "OTP must be numeric."),
});

export const resetPasswordSchema = z
  .object({
    resetToken: z.string().min(1, "Reset token is required."),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .regex(
        PASSWORD_REGEX,
        "Password must contain at least one uppercase letter, one lowercase letter, one number and one special character."
      ),
    confirmPassword: z.string().min(1, "Confirm password is required."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const updateFcmTokenSchema = z.object({
  fcmToken: z
    .string()
    .max(FCM_TOKEN_MAX_LENGTH, "FCM token is too long.")
    .nullable()
    .optional(),
});
