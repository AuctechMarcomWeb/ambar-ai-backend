import { PrismaClient } from "../generated/prisma/index.js";
import { sendPushNotification, sendBulkPushNotifications } from "./fcm.service.js";

const prisma = new PrismaClient();

/**
 * Create notification and send push
 * @param {object} params - { userId, type, title, message, priority, tripId, actionUrl, metadata }
 * @returns {Promise<object>} - Created notification
 */
export const createNotification = async ({
  userId,
  type,
  title,
  message,
  priority = "MEDIUM",
  tripId = null,
  actionUrl = null,
  metadata = null,
}) => {
  try {
    // Create in-app notification
    const notification = await prisma.notification.create({
      data: {
        userId,
        type,
        title,
        message,
        priority,
        tripId,
        actionUrl,
        metadata: metadata ? JSON.stringify(metadata) : null,
      },
    });

    // Send FCM push notification
    let pushSent = false;
    let pushError = null;

    try {
      pushSent = await sendPushNotification(userId, {
        title,
        body: message,
        data: {
          notificationId: notification.id,
          type,
          tripId: tripId || "",
          actionUrl: actionUrl || "",
        },
      });
    } catch (error) {
      pushError = error.message;
      console.error("Push notification failed:", error);
    }

    // Update notification with push status
    await prisma.notification.update({
      where: { id: notification.id },
      data: {
        isPushSent: pushSent,
        pushSentAt: pushSent ? new Date() : null,
        pushError: pushError,
      },
    });

    return notification;
  } catch (error) {
    console.error("❌ Create notification error:", error);
    throw error;
  }
};

/**
 * Create notifications for multiple users
 * @param {string[]} userIds - Array of user IDs
 * @param {object} notificationData - { type, title, message, priority, tripId, actionUrl, metadata }
 * @returns {Promise<number>} - Count of created notifications
 */
export const createBulkNotifications = async (userIds, notificationData) => {
  try {
    const { type, title, message, priority = "MEDIUM", tripId = null, actionUrl = null, metadata = null } = notificationData;

    // Create in-app notifications for all users
    const notifications = await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type,
        title,
        message,
        priority,
        tripId,
        actionUrl,
        metadata: metadata ? JSON.stringify(metadata) : null,
      })),
    });

    // Send bulk FCM push notifications
    try {
      await sendBulkPushNotifications(userIds, {
        title,
        body: message,
        data: {
          type,
          tripId: tripId || "",
          actionUrl: actionUrl || "",
        },
      });
    } catch (error) {
      console.error("Bulk push notification failed:", error);
    }

    return notifications.count;
  } catch (error) {
    console.error("❌ Create bulk notifications error:", error);
    throw error;
  }
};

/**
 * Get user's notifications with pagination
 * @param {string} userId
 * @param {object} options - { page, limit, unreadOnly }
 * @returns {Promise<object>} - { notifications, total, unreadCount }
 */
export const getUserNotifications = async (userId, { page = 1, limit = 20, unreadOnly = false } = {}) => {
  const skip = (page - 1) * limit;

  const where = {
    userId,
    ...(unreadOnly && { isRead: false }),
  };

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  return {
    notifications,
    total,
    unreadCount,
    page,
    totalPages: Math.ceil(total / limit),
  };
};

/**
 * Mark notification as read
 * @param {string} notificationId
 * @param {string} userId - For security check
 * @returns {Promise<object>}
 */
export const markAsRead = async (notificationId, userId) => {
  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });

  if (!notification) {
    throw new Error("Notification not found");
  }

  if (notification.isRead) {
    return notification;
  }

  return await prisma.notification.update({
    where: { id: notificationId },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
};

/**
 * Mark all notifications as read for a user
 * @param {string} userId
 * @returns {Promise<number>} - Count updated
 */
export const markAllAsRead = async (userId) => {
  const result = await prisma.notification.updateMany({
    where: {
      userId,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });

  return result.count;
};

/**
 * Delete notification
 * @param {string} notificationId
 * @param {string} userId - For security check
 */
export const deleteNotification = async (notificationId, userId) => {
  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });

  if (!notification) {
    throw new Error("Notification not found");
  }

  await prisma.notification.delete({
    where: { id: notificationId },
  });
};

/**
 * Get unread notification count
 * @param {string} userId
 * @returns {Promise<number>}
 */
export const getUnreadCount = async (userId) => {
  return await prisma.notification.count({
    where: { userId, isRead: false },
  });
};

export default {
  createNotification,
  createBulkNotifications,
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  getUnreadCount,
};
