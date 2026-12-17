/**
 * In-app notifications (stored in DB) + FCM push for each one.
 * The DB row is the source of truth; the push is best-effort and its
 * delivery status is written back to the row (isPushSent / pushError).
 */

import prisma from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";
import { sendPushToUsers } from "./fcm.service.js";

const MAX_PAGE_SIZE = 100;

const parseMetadata = (value) => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** Shape sent to clients: metadata is returned as an object. */
const serialize = (n) => (n ? { ...n, metadata: parseMetadata(n.metadata) } : n);

const pushDataFor = (n) => ({
  notificationId: n.id,
  type: n.type,
  tripId: n.tripId || "",
  actionUrl: n.actionUrl || "",
  priority: n.priority,
});

/**
 * Push the given notification rows and record the result on each row.
 * Never throws.
 */
const pushAndRecord = async (rows) => {
  if (!rows.length) return;

  let results;
  try {
    results = await sendPushToUsers(
      rows.map((n) => ({
        userId: n.userId,
        title: n.title,
        body: n.message,
        priority: n.priority,
        data: pushDataFor(n),
      }))
    );
  } catch (err) {
    console.error("Push send failed:", err.message);
    return;
  }

  const sentIds = [];
  const failed = [];
  for (const n of rows) {
    const r = results.get(n.userId);
    if (r?.sent) sentIds.push(n.id);
    else if (r?.error) failed.push({ id: n.id, error: r.error });
  }

  try {
    const ops = [];
    if (sentIds.length) {
      ops.push(
        prisma.notification.updateMany({
          where: { id: { in: sentIds } },
          data: { isPushSent: true, pushSentAt: new Date(), pushError: null },
        })
      );
    }
    for (const f of failed) {
      ops.push(prisma.notification.update({ where: { id: f.id }, data: { pushError: f.error } }));
    }
    if (ops.length) await prisma.$transaction(ops);
  } catch (err) {
    console.error("Failed to record push status:", err.message);
  }
};

/**
 * Create one notification and push it.
 * @param {object} params - { userId, type, title, message, priority, tripId, actionUrl, metadata }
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
  if (!userId) return null;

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

  await pushAndRecord([notification]);
  return serialize(notification);
};

/**
 * Create the same notification for many users and push to each.
 * Every user gets their own row id inside the push, so tapping it can mark it read.
 * @returns {Promise<number>} count created
 */
export const createBulkNotifications = async (userIds, notificationData) => {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return 0;

  const {
    type,
    title,
    message,
    priority = "MEDIUM",
    tripId = null,
    actionUrl = null,
    metadata = null,
  } = notificationData;
  const metadataStr = metadata ? JSON.stringify(metadata) : null;

  const rows = await prisma.notification.createManyAndReturn({
    data: ids.map((userId) => ({
      userId,
      type,
      title,
      message,
      priority,
      tripId,
      actionUrl,
      metadata: metadataStr,
    })),
  });

  await pushAndRecord(rows);
  return rows.length;
};

/**
 * Paginated notifications for a user.
 * @returns {Promise<{ notifications, total, unreadCount, page, limit, totalPages }>}
 */
export const getUserNotifications = async (userId, { page = 1, limit = 20, unreadOnly = false } = {}) => {
  const safePage = Number.isInteger(page) && page > 0 ? page : 1;
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_PAGE_SIZE) : 20;

  const where = { userId, ...(unreadOnly ? { isRead: false } : {}) };

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  return {
    notifications: notifications.map(serialize),
    total,
    unreadCount,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.ceil(total / safeLimit),
  };
};

/** Mark one notification read (only the owner can). */
export const markAsRead = async (notificationId, userId) => {
  const notification = await prisma.notification.findFirst({ where: { id: notificationId, userId } });
  if (!notification) throw new ApiError(404, "Notification not found.");
  if (notification.isRead) return serialize(notification);

  const updated = await prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true, readAt: new Date() },
  });
  return serialize(updated);
};

/** @returns {Promise<number>} count updated */
export const markAllAsRead = async (userId) => {
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return result.count;
};

/** Delete one notification (only the owner can). */
export const deleteNotification = async (notificationId, userId) => {
  const result = await prisma.notification.deleteMany({ where: { id: notificationId, userId } });
  if (!result.count) throw new ApiError(404, "Notification not found.");
};

/** Delete all of a user's notifications. @returns {Promise<number>} */
export const deleteAllNotifications = async (userId) => {
  const result = await prisma.notification.deleteMany({ where: { userId } });
  return result.count;
};

export const getUnreadCount = (userId) =>
  prisma.notification.count({ where: { userId, isRead: false } });

export default {
  createNotification,
  createBulkNotifications,
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  deleteAllNotifications,
  getUnreadCount,
};
