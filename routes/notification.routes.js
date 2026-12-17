import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import {
  getNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotificationById,
  deleteAllUserNotifications,
  updateUserFCMToken,
} from "../controllers/notification.controller.js";

const router = Router();

// All routes require authentication
router.use(authenticate);

// Get notifications with pagination
router.get("/", getNotifications);

// Get unread count
router.get("/unread-count", getUnreadNotificationCount);

// Mark all as read (static path registered before the :id routes)
router.patch("/mark-all-read", markAllNotificationsAsRead);

// Mark specific notification as read
router.patch("/:id/read", markNotificationAsRead);

// Delete all notifications
router.delete("/", deleteAllUserNotifications);

// Delete notification
router.delete("/:id", deleteNotificationById);

// Update FCM token
router.post("/fcm-token", updateUserFCMToken);

export default router;
