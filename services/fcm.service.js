import admin from "firebase-admin";
import { PrismaClient } from "../generated/prisma/index.js";

const prisma = new PrismaClient();

// Initialize Firebase Admin (should be done once in app.js or index.js)
// This is a reference implementation
let fcmInitialized = false;

export const initializeFCM = () => {
  if (fcmInitialized) return;

  try {
    // Check if already initialized
    if (admin.apps.length === 0) {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
      
      if (!serviceAccount.project_id) {
        console.warn("⚠️  Firebase credentials not configured. Push notifications disabled.");
        return;
      }

      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      
      fcmInitialized = true;
      console.log("✅ Firebase Admin SDK initialized");
    }
  } catch (error) {
    console.error("❌ Firebase initialization error:", error.message);
  }
};

/**
 * Send FCM push notification to a single user
 * @param {string} userId - User ID
 * @param {object} notification - { title, body, data }
 * @returns {Promise<boolean>}
 */
export const sendPushNotification = async (userId, notification) => {
  try {
    // Get user's FCM token
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { fcmToken: true, name: true },
    });

    if (!user?.fcmToken) {
      console.log(`📵 No FCM token for user ${userId}`);
      return false;
    }

    if (!fcmInitialized || admin.apps.length === 0) {
      console.warn("⚠️  FCM not initialized. Skipping push notification.");
      return false;
    }

    const message = {
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data: notification.data || {},
      token: user.fcmToken,
      android: {
        priority: "high",
        notification: {
          sound: "default",
          channelId: "default",
        },
      },
      apns: {
        payload: {
          aps: {
            sound: "default",
            badge: 1,
          },
        },
      },
    };

    const response = await admin.messaging().send(message);
    console.log(`✅ Push notification sent to ${user.name}:`, response);
    return true;
  } catch (error) {
    console.error("❌ FCM send error:", error.message);
    
    // Handle invalid token errors
    if (error.code === "messaging/invalid-registration-token" ||
        error.code === "messaging/registration-token-not-registered") {
      // Clear invalid FCM token
      await prisma.user.update({
        where: { id: userId },
        data: { fcmToken: null },
      });
      console.log(`🗑️  Cleared invalid FCM token for user ${userId}`);
    }
    
    throw error;
  }
};

/**
 * Send push notifications to multiple users
 * @param {string[]} userIds - Array of user IDs
 * @param {object} notification - { title, body, data }
 * @returns {Promise<number>} - Number of successful sends
 */
export const sendBulkPushNotifications = async (userIds, notification) => {
  if (!fcmInitialized || admin.apps.length === 0) {
    console.warn("⚠️  FCM not initialized. Skipping bulk push notifications.");
    return 0;
  }

  const users = await prisma.user.findMany({
    where: {
      id: { in: userIds },
      fcmToken: { not: null },
    },
    select: { id: true, fcmToken: true, name: true },
  });

  if (users.length === 0) {
    console.log("📵 No users with FCM tokens found");
    return 0;
  }

  const tokens = users.map((u) => u.fcmToken);

  try {
    const message = {
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data: notification.data || {},
      tokens,
      android: {
        priority: "high",
        notification: {
          sound: "default",
          channelId: "default",
        },
      },
    };

    const response = await admin.messaging().sendEachForMulticast(message);
    console.log(`✅ Bulk push: ${response.successCount}/${tokens.length} sent`);
    
    // Handle failed tokens
    if (response.failureCount > 0) {
      const failedTokens = [];
      response.responses.forEach((resp, idx) => {
        if (!resp.success) {
          failedTokens.push({ userId: users[idx].id, error: resp.error.code });
        }
      });
      
      // Clear invalid tokens
      for (const failed of failedTokens) {
        if (failed.error === "messaging/invalid-registration-token" ||
            failed.error === "messaging/registration-token-not-registered") {
          await prisma.user.update({
            where: { id: failed.userId },
            data: { fcmToken: null },
          });
        }
      }
    }
    
    return response.successCount;
  } catch (error) {
    console.error("❌ Bulk FCM error:", error.message);
    return 0;
  }
};

/**
 * Update user's FCM token
 * @param {string} userId - User ID
 * @param {string} fcmToken - New FCM token
 */
export const updateFCMToken = async (userId, fcmToken) => {
  await prisma.user.update({
    where: { id: userId },
    data: { fcmToken },
  });
  console.log(`📲 FCM token updated for user ${userId}`);
};

export default {
  initializeFCM,
  sendPushNotification,
  sendBulkPushNotifications,
  updateFCMToken,
};
