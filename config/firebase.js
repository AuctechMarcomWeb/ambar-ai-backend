/**
 * Firebase Admin SDK configuration + push notification helper.
 * Credentials are optional — if missing, other APIs keep working normally.
 *
 * NOTE: Currently each user has a single FCM token.
 * A separate DeviceToken model will be added later for multi-device support.
 */

import admin from "firebase-admin";
import { env } from "./env.js";

let firebaseApp = null;
let configured = false;

if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
  try {
    // Env string contains a literal \n; turn it into a real newline
    const privateKey = env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n");

    firebaseApp = admin.initializeApp({
      credential: admin.credential.cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey,
      }),
    });
    configured = true;
    console.log("Firebase Admin SDK initialized.");
  } catch (err) {
    console.warn("Firebase initialization failed:", err.message);
  }
} else {
  console.warn("Firebase credentials not configured. Push notifications will be unavailable.");
}

/**
 * Ek FCM token par push notification bhejo.
 * @returns {Promise<string|null>} Message ID, or null if skipped
 */
export async function sendPushNotification({ token, title, body, data = {} }) {
  if (!configured || !token) return null;

  const message = {
    token,
    notification: { title, body },
    data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
  };

  try {
    return await admin.messaging().send(message);
  } catch (err) {
    console.warn(`Push notification failed: ${err.message}`);
    return null;
  }
}

export { admin, firebaseApp, configured as firebaseConfigured };
