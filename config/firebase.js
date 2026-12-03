/**
 * Firebase Admin SDK configuration + push notification helper.
 * Credentials optional hain — missing hone par baaki APIs normal chalti rahengi.
 *
 * NOTE: Abhi ek user ke paas ek hi FCM token hai.
 * Multi-device support ke liye future me alag DeviceToken model banega.
 */

import admin from "firebase-admin";
import { env } from "./env.js";

let firebaseApp = null;
let configured = false;

if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
  try {
    // Env string me literal \n hota hai, use real newline banao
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
 * @returns {Promise<string|null>} Message ID, ya null agar skip hua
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
