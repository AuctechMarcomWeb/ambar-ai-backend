import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import {
  getNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotificationById,
  updateUserFCMToken,
} from "../controllers/notification.controller.js";

const router = Router();

// All routes require authentication
router.use(authenticate);

// Get notifications with pagination
router.get("/", getNotifications);

// Get unread count
router.get("/unread-count", getUnreadNotificationCount);

// Mark specific notification as read
router.patch("/:id/read", markNotificationAsRead);

// Mark all as read
router.patch("/mark-all-read", markAllNotificationsAsRead);

// Delete notification
router.delete("/:id", deleteNotificationById);

// Update FCM token
router.post("/fcm-token", updateUserFCMToken);

export default router;
