import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import {
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  deleteAllNotifications,
  getUnreadCount,
} from "../services/notification.service.js";
import { updateFCMToken } from "../services/fcm.service.js";
import { FCM_TOKEN_MAX_LENGTH } from "../utils/constants.js";

/**
 * Get user's notifications with pagination
 * GET /api/v1/notifications
 * Query: page, limit, unreadOnly
 */
export const getNotifications = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { page = 1, limit = 20, unreadOnly = false } = req.query;

  const result = await getUserNotifications(userId, {
    page: Number.parseInt(page, 10),
    limit: Number.parseInt(limit, 10),
    unreadOnly: unreadOnly === true || unreadOnly === "true",
  });

  return ApiResponse.success(res, 200, "Notifications retrieved", result);
});

/**
 * Get unread notification count
 * GET /api/v1/notifications/unread-count
 */
export const getUnreadNotificationCount = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const count = await getUnreadCount(userId);

  return ApiResponse.success(res, 200, "Unread count retrieved", { count });
});

/**
 * Mark notification as read
 * PATCH /api/v1/notifications/:id/read
 */
export const markNotificationAsRead = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;

  const notification = await markAsRead(id, userId);

  return ApiResponse.success(res, 200, "Notification marked as read", notification);
});

/**
 * Mark all notifications as read
 * PATCH /api/v1/notifications/mark-all-read
 */
export const markAllNotificationsAsRead = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const count = await markAllAsRead(userId);

  return ApiResponse.success(res, 200, `${count} notifications marked as read`, { count });
});

/**
 * Delete notification
 * DELETE /api/v1/notifications/:id
 */
export const deleteNotificationById = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;

  await deleteNotification(id, userId);

  return ApiResponse.success(res, 200, "Notification deleted", null);
});

/**
 * Delete all of the user's notifications
 * DELETE /api/v1/notifications
 */
export const deleteAllUserNotifications = asyncHandler(async (req, res) => {
  const count = await deleteAllNotifications(req.user.id);
  return ApiResponse.success(res, 200, `${count} notifications deleted`, { count });
});

/**
 * Update FCM token
 * POST /api/v1/notifications/fcm-token
 * Body: { fcmToken }
 */
export const updateUserFCMToken = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { fcmToken } = req.body || {};

  if (typeof fcmToken !== "string" || !fcmToken.trim()) {
    throw new ApiError(400, "FCM token is required");
  }
  if (fcmToken.length > FCM_TOKEN_MAX_LENGTH) {
    throw new ApiError(400, "FCM token is too long.");
  }

  await updateFCMToken(userId, fcmToken);

  return ApiResponse.success(res, 200, "FCM token updated successfully", null);
});

export default {
  getNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotificationById,
  deleteAllUserNotifications,
  updateUserFCMToken,
};
