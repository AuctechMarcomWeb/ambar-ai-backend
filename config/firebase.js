/**
 * Firebase Admin SDK — single initialisation point for the whole app.
 *
 * Credentials (either form works, first match wins):
 *   1. FIREBASE_SERVICE_ACCOUNT  — full service-account JSON (one line)
 *   2. FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
 *
 * Credentials are optional — if missing, every other API keeps working and
 * push sending is skipped (in-app notifications are still stored).
 */

import admin from "firebase-admin";
import { env } from "./env.js";

function loadCredentials() {
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    let raw = env.FIREBASE_SERVICE_ACCOUNT;
    // Tolerate values wrapped in single quotes inside .env
    if (raw.startsWith("'") && raw.endsWith("'")) raw = raw.slice(1, -1);
    const json = JSON.parse(raw);
    return {
      projectId: json.project_id,
      clientEmail: json.client_email,
      privateKey: String(json.private_key || "").replace(/\\n/g, "\n"),
    };
  }

  if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      // Env string contains a literal \n; turn it into a real newline
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    };
  }

  return null;
}

let firebaseApp = null;
let configured = false;

try {
  const credentials = loadCredentials();

  if (!credentials?.projectId || !credentials.clientEmail || !credentials.privateKey) {
    console.warn("Firebase credentials not configured. Push notifications will be unavailable.");
  } else {
    firebaseApp = admin.apps.length
      ? admin.app()
      : admin.initializeApp({ credential: admin.credential.cert(credentials) });
    configured = true;
    console.log(`Firebase Admin SDK initialized (project: ${credentials.projectId}).`);
  }
} catch (err) {
  console.warn("Firebase initialization failed:", err.message);
}

/** @returns {boolean} true when push messages can be sent */
export const isFirebaseConfigured = () => configured;

/** @returns {import("firebase-admin").messaging.Messaging | null} */
export const getMessaging = () => (configured ? admin.messaging(firebaseApp) : null);

export { admin, firebaseApp };
