/**
 * Auth Controller
 * All authentication logic lives here: login, OTP, password change/reset, profile, FCM, logout.
 */

import crypto from "crypto";
import prisma from "../config/db.js";
import { transporter } from "../config/mailer.js";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { verifyPassword, hashPassword } from "../utils/generatePassword.js";
import { updateFCMToken } from "../services/fcm.service.js";
import { generateOTP, hashOTP, verifyOTP } from "../utils/generateOTP.js";
import { signAccessToken, signResetToken, verifyToken } from "../utils/generateToken.js";
import { loginOtpTemplate } from "../templates/loginOtp.template.js";
import { resetPasswordOtpTemplate } from "../templates/resetPasswordOtp.template.js";

/* ────────────────────────────────────────────────
 * Helpers
 * ──────────────────────────────────────────────── */

// Password jaise sensitive fields hata do
export function sanitizeUser(user) {
  const { password, resetToken, resetTokenExpiry, passwordChangedAt, ...safe } = user;
  return safe;
}

// Find user by UUID, 404 if not found
async function findUser(id) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new ApiError(404, "User not found.");
  return user;
}

// Resolve user from any of userId / email / phone
async function findByIdentifier(identifier) {
  const value = identifier.trim();
  return prisma.user.findFirst({
    where: {
      OR: [
        { userId: value.toUpperCase() },
        { email: value.toLowerCase() },
        { phone: value },
      ],
    },
  });
}

// Block access for inactive users
function assertActive(user) {
  if (user.status !== "ACTIVE") {
    throw new ApiError(403, "Your account is inactive. Please contact your administrator.");
  }
}

// Login ke baad lastLoginAt + fcmToken update
async function markLogin(userId, fcmToken) {
  // Token saved through the helper so the same device is unlinked from other accounts
  if (fcmToken !== undefined) await updateFCMToken(userId, fcmToken);
  return prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });
}

// Email bhejo (SMTP configured na ho to 503)
async function sendEmail(to, subject, html) {
  if (!transporter) throw new ApiError(503, "Email service is not configured.");
  const info = await transporter.sendMail({ from: env.SMTP_FROM, to, subject, html });
  console.log(`Email sent: messageId=${info.messageId}`);
}

/* ────────────────────────────────────────────────
 * OTP Core
 * ──────────────────────────────────────────────── */

// Create a new OTP and invalidate the old one
async function createOtp(userId, purpose) {
  const otp = generateOTP();
  const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60 * 1000);

  // Purane active OTPs invalidate
  await prisma.otp.updateMany({
    where: { userId, purpose, isUsed: false },
    data: { isUsed: true, usedAt: new Date() },
  });

  const record = await prisma.otp.create({
    data: {
      userId,
      otpHash: hashOTP(otp),
      purpose,
      expiresAt,
      lastSentAt: new Date(),
    },
  });

  return { otp, challengeId: record.challengeId };
}

// Cooldown check karke naya OTP bhejo
async function resendOtp(challengeId, purpose) {
  const record = await prisma.otp.findUnique({ where: { challengeId } });
  if (!record) throw new ApiError(400, "Invalid challenge ID.");
  if (record.isUsed) throw new ApiError(400, "This OTP challenge has already been used.");
  if (record.purpose !== purpose) throw new ApiError(400, "OTP purpose mismatch.");

  // 60s cooldown
  const secondsSince = (Date.now() - record.lastSentAt.getTime()) / 1000;
  if (secondsSince < env.OTP_RESEND_COOLDOWN_SECONDS) {
    throw new ApiError(429, `Please wait ${Math.ceil(env.OTP_RESEND_COOLDOWN_SECONDS - secondsSince)} seconds.`);
  }

  const otp = generateOTP();
  await prisma.otp.update({
    where: { challengeId },
    data: {
      otpHash: hashOTP(otp),
      expiresAt: new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60 * 1000),
      attempts: 0,
      resendCount: { increment: 1 },
      lastSentAt: new Date(),
    },
  });

  return { otp, challengeId };
}

// Verify OTP and consume it if valid
async function verifyOtp(challengeId, candidateOtp, purpose) {
  const record = await prisma.otp.findUnique({ where: { challengeId } });
  if (!record) throw new ApiError(400, "Invalid challenge ID.");
  if (record.isUsed) throw new ApiError(400, "This OTP has already been used.");
  if (record.purpose !== purpose) throw new ApiError(400, "OTP purpose mismatch.");
  if (new Date() > record.expiresAt) throw new ApiError(400, "OTP has expired. Please request a new one.");
  if (record.attempts >= env.OTP_MAX_ATTEMPTS) {
    throw new ApiError(429, "Maximum attempts exceeded. Please request a new OTP.");
  }

  // Increment attempt count first (brute-force protection)
  await prisma.otp.update({
    where: { challengeId },
    data: { attempts: { increment: 1 } },
  });

  if (!verifyOTP(candidateOtp, record.otpHash)) {
    const remaining = env.OTP_MAX_ATTEMPTS - record.attempts - 1;
    throw new ApiError(400, remaining > 0 ? `Invalid OTP. ${remaining} attempt(s) remaining.` : "Invalid OTP. Please request a new one.");
  }

  // Atomically consume
  await prisma.otp.update({
    where: { challengeId },
    data: { isUsed: true, usedAt: new Date() },
  });

  return record.userId;
}

/* ────────────────────────────────────────────────
 * 1. Password Login
 * ──────────────────────────────────────────────── */

export const login = asyncHandler(async (req, res) => {
  const { userId, password, fcmToken } = req.body;

  const identifier = userId.trim();

  // userId (AMBxxxxx), email, ya phone — teeno se login allow
  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { userId: identifier.toUpperCase() },
        { email:  identifier.toLowerCase() },
        { phone:  identifier },
      ],
    },
  });
  if (!user) throw new ApiError(401, "Invalid credentials.");

  assertActive(user);

  const ok = await verifyPassword(password, user.password);
  if (!ok) throw new ApiError(401, "Invalid credentials.");

  const token = signAccessToken({ sub: user.id, userId: user.userId, roles: user.roles });
  const updated = await markLogin(user.id, fcmToken);

  return ApiResponse.success(res, 200, "Login successful.", {
    token,
    user: sanitizeUser(updated),
  });
});

/* ────────────────────────────────────────────────
 * 2. OTP Login (send / resend / verify)
 * ──────────────────────────────────────────────── */

export const sendLoginOtp = asyncHandler(async (req, res) => {
  const user = await findByIdentifier(req.body.identifier);

  if (!user || user.status !== "ACTIVE") {
    return ApiResponse.success(res, 200, "If the account exists, an OTP has been sent.", {
      challengeId: crypto.randomUUID(),
    });
  }

  const { otp, challengeId } = await createOtp(user.id, "LOGIN");

  console.log("otp",otp)

  // Response turant bhejo — email background me
  res.status(200).json({ success: true, message: "If the account exists, an OTP has been sent.", data: { challengeId,otp } });

  // Email is async — not awaited — response already sent
  const { subject, html } = loginOtpTemplate({ name: user.name, otp, expiryMinutes: env.OTP_EXPIRY_MINUTES });
  sendEmail(user.email, subject, html).catch((err) =>
    console.error(`OTP email failed for ${user.email}:`, err.message)
  );
});

export const resendLoginOtp = asyncHandler(async (req, res) => {
  const { otp, challengeId } = await resendOtp(req.body.challengeId, "LOGIN");

  const record = await prisma.otp.findUnique({
    where: { challengeId },
    include: { user: { select: { email: true, name: true } } },
  });

  const { subject, html } = loginOtpTemplate({ name: record.user.name, otp, expiryMinutes: env.OTP_EXPIRY_MINUTES });

  res.status(200).json({ success: true, message: "OTP resent successfully.", data: { challengeId } });

  sendEmail(record.user.email, subject, html).catch((err) =>
    console.error(`Resend OTP email failed:`, err.message)
  );
});

export const verifyLoginOtp = asyncHandler(async (req, res) => {
  const { challengeId, otp, fcmToken } = req.body;

  const userId = await verifyOtp(challengeId, otp, "LOGIN");
  const user = await findUser(userId);
  assertActive(user);

  const token = signAccessToken({ sub: user.id, userId: user.userId, roles: user.roles });
  const updated = await markLogin(user.id, fcmToken);

  return ApiResponse.success(res, 200, "Login successful.", {
    token,
    user: sanitizeUser(updated),
  });
});

/* ────────────────────────────────────────────────
 * 3. Change Password
 * ──────────────────────────────────────────────── */

export const changePassword = asyncHandler(async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  const user = await findUser(req.user.id);

  const ok = await verifyPassword(oldPassword, user.password);
  if (!ok) throw new ApiError(400, "Current password is incorrect.");
  if (oldPassword === newPassword) {
    throw new ApiError(400, "New password must differ from the current password.");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: await hashPassword(newPassword),
      mustChangePassword: false,
      // Purane tokens invalidate
      passwordChangedAt: new Date(),
    },
  });

  return ApiResponse.success(res, 200, "Password changed successfully.", null);
});

/* ────────────────────────────────────────────────
 * 4. Forgot Password (send / resend / verify / reset)
 * ──────────────────────────────────────────────── */

export const sendForgotPasswordOtp = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { email: req.body.email.trim().toLowerCase() },
  });

  // Same response for registered and unregistered users
  if (!user || user.status !== "ACTIVE") {
    return ApiResponse.success(res, 200, "If the email is registered, an OTP has been sent.", {
      challengeId: crypto.randomUUID(),
    });
  }

  const { otp, challengeId } = await createOtp(user.id, "RESET_PASSWORD");
  const { subject, html } = resetPasswordOtpTemplate({ name: user.name, otp, expiryMinutes: env.OTP_EXPIRY_MINUTES });

  res.status(200).json({ success: true, message: "If the email is registered, an OTP has been sent.", data: { challengeId } });

  sendEmail(user.email, subject, html).catch((err) =>
    console.error(`Reset OTP email failed for ${user.email}:`, err.message)
  );
});

export const resendForgotPasswordOtp = asyncHandler(async (req, res) => {
  const { otp, challengeId } = await resendOtp(req.body.challengeId, "RESET_PASSWORD");

  const record = await prisma.otp.findUnique({
    where: { challengeId },
    include: { user: { select: { email: true, name: true } } },
  });

  const { subject, html } = resetPasswordOtpTemplate({ name: record.user.name, otp, expiryMinutes: env.OTP_EXPIRY_MINUTES });

  res.status(200).json({ success: true, message: "OTP resent successfully.", data: { challengeId } });

  sendEmail(record.user.email, subject, html).catch((err) =>
    console.error(`Resend forgot-password OTP email failed:`, err.message)
  );

  return ApiResponse.success(res, 200, "OTP resent successfully.", { challengeId });
});

export const verifyForgotPasswordOtp = asyncHandler(async (req, res) => {
  const { challengeId, otp } = req.body;

  const userId = await verifyOtp(challengeId, otp, "RESET_PASSWORD");

  // Create a short-lived single-use reset token
  const resetToken = signResetToken(userId);
  const resetTokenHash = crypto.createHash("sha256").update(resetToken).digest("hex");

  await prisma.user.update({
    where: { id: userId },
    data: {
      resetToken: resetTokenHash,
      resetTokenExpiry: new Date(Date.now() + env.RESET_TOKEN_EXPIRY_MINUTES * 60 * 1000),
    },
  });

  return ApiResponse.success(res, 200, "OTP verified successfully.", {
    resetToken,
    expiresIn: env.RESET_TOKEN_EXPIRY_MINUTES * 60,
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { resetToken, newPassword } = req.body;

  // JWT verify
  let payload;
  try {
    payload = verifyToken(resetToken);
  } catch {
    throw new ApiError(400, "Invalid or expired reset token.");
  }
  if (payload.type !== "RESET") throw new ApiError(400, "Invalid reset token type.");

  const user = await findUser(payload.sub);

  // Match against the stored hash (single-use check)
  const incomingHash = crypto.createHash("sha256").update(resetToken).digest("hex");
  if (!user.resetToken || user.resetToken !== incomingHash) {
    throw new ApiError(400, "Reset token has already been used or is invalid.");
  }
  if (!user.resetTokenExpiry || new Date() > user.resetTokenExpiry) {
    throw new ApiError(400, "Reset token has expired.");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: await hashPassword(newPassword),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
      resetToken: null,
      resetTokenExpiry: null,
    },
  });

  // Also invalidate pending reset OTPs
  await prisma.otp.updateMany({
    where: { userId: user.id, purpose: "RESET_PASSWORD", isUsed: false },
    data: { isUsed: true, usedAt: new Date() },
  });

  return ApiResponse.success(res, 200, "Password reset successfully.", null);
});

/* ────────────────────────────────────────────────
 * 5. Profile
 * ──────────────────────────────────────────────── */

export const getProfile = asyncHandler(async (req, res) => {
  const user = await findUser(req.user.id);
  const safe = sanitizeUser(user);


  // Populate assignedVehicle for drivers
  if (safe.assignedVehicle && user.roles?.includes("DRIVER_TRANSPORTER")) {
    const vehicle = await prisma.vehicle.findFirst({
      where: {
        registrationNumber: { equals: safe.assignedVehicle, mode: "insensitive" },
        isDeleted: false,
      },
      select: {
        id: true, vehicleId: true, registrationNumber: true,
        vehicleType: true, make: true, model: true,
        currentAvailability: true, operationalStatus: true,
      },
    });
    safe.assignedVehicleDetails = vehicle || null;
  }

  // Populate department, designation, reportingSenior, facility for employees
  const isEmployee = user.roles?.some((r) => r !== "DRIVER_TRANSPORTER" && r !== "SUPERADMIN");
  if (isEmployee) {
    const [dept, desig, senior, facility] = await Promise.all([
      user.departmentId
        ? prisma.department.findUnique({ where: { id: user.departmentId }, select: { id: true, departmentId: true, departmentName: true, departmentCode: true } })
        : null,
      user.designationId
        ? prisma.designation.findUnique({ where: { id: user.designationId }, select: { id: true, designationId: true, designationName: true, designationCode: true } })
        : null,
      user.reportingSeniorId
        ? prisma.user.findUnique({ where: { id: user.reportingSeniorId }, select: { id: true, userId: true, empId: true, name: true } })
        : null,
      user.facilityId
        ? prisma.location.findUnique({ where: { id: user.facilityId }, select: { id: true, locationId: true, locationName: true, locationCode: true } })
        : null,
    ]);
    safe.department      = dept     || null;
    safe.designation     = desig    || null;
    safe.reportingSenior = senior   || null;
    safe.facility        = facility || null;
  }

  return ApiResponse.success(res, 200, "Profile fetched successfully.", safe);
});

/* ────────────────────────────────────────────────
 * 6. FCM Token
 * ──────────────────────────────────────────────── */

export const updateFcmToken = asyncHandler(async (req, res) => {
  await updateFCMToken(req.user.id, req.body.fcmToken);
  return ApiResponse.success(res, 200, "FCM token updated successfully.", null);
});

/* ────────────────────────────────────────────────
 * 7. Logout
 * ──────────────────────────────────────────────── */

export const logout = asyncHandler(async (req, res) => {
  await prisma.user.update({
    where: { id: req.user.id },
    data: {
      // Sab tokens invalidate + FCM clear
      passwordChangedAt: new Date(),
      fcmToken: null,
    },
  });
  return ApiResponse.success(res, 200, "Logged out successfully.", null);
});
