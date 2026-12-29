/**
 * FCM push sender. Firebase itself is initialised once in config/firebase.js.
 *
 * Every function here is safe to call when Firebase is not configured:
 * it returns "not sent" and never throws, so a push failure can never
 * break the API request that triggered it.
 */

import prisma from "../config/db.js";
import { getMessaging, isFirebaseConfigured } from "../config/firebase.js";

// Must match the channel created by the mobile app (MainApplication.kt / firebase.json)
export const ANDROID_CHANNEL_ID = "amber_alerts";

// FCM accepts at most 500 messages per sendEach() call
const FCM_BATCH_SIZE = 500;

// Errors meaning the token is dead and should be removed from the user
const INVALID_TOKEN_CODES = new Set([
  "messaging/invalid-registration-token",
  "messaging/registration-token-not-registered",
]);

/** FCM `data` values must all be strings. */
const toStringData = (data = {}) =>
  Object.fromEntries(
    Object.entries(data)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])
  );

/**
 * Build one FCM message.
 * @param {string} token
 * @param {{ title: string, body: string, data?: object, priority?: string }} payload
 */
const buildMessage = (token, { title, body, data, priority }) => {
  const urgent = priority === "HIGH" || priority === "URGENT";
  return {
    token,
    notification: { title, body },
    data: toStringData(data),
    android: {
      priority: urgent ? "high" : "normal",
      notification: {
        channelId: ANDROID_CHANNEL_ID,
        sound: "default",
      },
    },
    apns: {
      headers: { "apns-priority": "10" }, // visible alert → deliver right away on iPhone
      payload: { aps: { sound: "default" } },
    },
  };
};

const clearDeadTokens = async (tokens) => {
  if (!tokens.length) return;
  try {
    const { count } = await prisma.user.updateMany({
      where: { fcmToken: { in: tokens } },
      data: { fcmToken: null },
    });
    if (count) console.log(`FCM: cleared ${count} invalid token(s).`);
  } catch (err) {
    console.error("FCM: failed to clear invalid tokens:", err.message);
  }
};

/**
 * Send pushes to many users, each with their own payload.
 *
 * @param {Array<{ userId: string, title: string, body: string, data?: object, priority?: string }>} items
 * @returns {Promise<Map<string, { sent: boolean, error: string|null }>>} result keyed by userId
 */
export const sendPushToUsers = async (items) => {
  const results = new Map();
  const list = (items || []).filter((i) => i?.userId);
  for (const item of list) results.set(item.userId, { sent: false, error: null });
  if (!list.length) return results;

  const messaging = getMessaging();
  if (!messaging) {
    for (const r of results.values()) r.error = "FCM not configured";
    return results;
  }

  const users = await prisma.user.findMany({
    where: { id: { in: list.map((i) => i.userId) }, fcmToken: { not: null }, status: "ACTIVE" },
    select: { id: true, fcmToken: true },
  });
  const tokenByUser = new Map(users.map((u) => [u.id, u.fcmToken]));

  // One message per user that has a token; same device token is only pushed once
  const seenTokens = new Set();
  const outgoing = [];
  for (const item of list) {
    const token = tokenByUser.get(item.userId);
    if (!token) {
      results.get(item.userId).error = "No FCM token";
      continue;
    }
    if (seenTokens.has(token)) {
      results.get(item.userId).error = "Duplicate device token";
      continue;
    }
    seenTokens.add(token);
    outgoing.push({ userId: item.userId, token, message: buildMessage(token, item) });
  }

  const deadTokens = [];
  for (let i = 0; i < outgoing.length; i += FCM_BATCH_SIZE) {
    const batch = outgoing.slice(i, i + FCM_BATCH_SIZE);
    try {
      const response = await messaging.sendEach(batch.map((b) => b.message));
      response.responses.forEach((resp, idx) => {
        const { userId, token } = batch[idx];
        if (resp.success) {
          results.set(userId, { sent: true, error: null });
        } else {
          const code = resp.error?.code || "unknown";
          results.set(userId, { sent: false, error: `${code}: ${resp.error?.message || ""}`.slice(0, 500) });
          if (INVALID_TOKEN_CODES.has(code)) deadTokens.push(token);
        }
      });
    } catch (err) {
      console.error("FCM sendEach error:", err.message);
      for (const { userId } of batch) {
        results.set(userId, { sent: false, error: String(err.message).slice(0, 500) });
      }
    }
  }

  await clearDeadTokens(deadTokens);

  const sentCount = [...results.values()].filter((r) => r.sent).length;
  if (outgoing.length) console.log(`FCM: ${sentCount}/${outgoing.length} push(es) delivered to FCM.`);

  return results;
};

/**
 * Send a push to one user.
 * @returns {Promise<{ sent: boolean, error: string|null }>}
 */
export const sendPushNotification = async (userId, payload) => {
  const results = await sendPushToUsers([{ userId, ...payload }]);
  return results.get(userId) || { sent: false, error: "No user" };
};

/**
 * Save a device token for a user.
 * A physical device belongs to one logged-in user at a time, so the same token
 * is removed from any other account first (prevents user B getting user A's pushes).
 *
 * @param {string} userId
 * @param {string|null} fcmToken  null/empty clears the token
 */
export const updateFCMToken = async (userId, fcmToken) => {
  const token = typeof fcmToken === "string" && fcmToken.trim() ? fcmToken.trim() : null;

  if (!token) {
    await prisma.user.update({ where: { id: userId }, data: { fcmToken: null } });
    return;
  }

  await prisma.$transaction([
    prisma.user.updateMany({
      where: { fcmToken: token, id: { not: userId } },
      data: { fcmToken: null },
    }),
    prisma.user.update({ where: { id: userId }, data: { fcmToken: token } }),
  ]);
};

export { isFirebaseConfigured };

export default {
  sendPushToUsers,
  sendPushNotification,
  updateFCMToken,
  isFirebaseConfigured,
};
