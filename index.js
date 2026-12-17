/**
 * Application entry point.
 * Verifies database connectivity then starts the HTTP server.
 */

import { env } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import app from "./app.js";

// ── Optional integrations (loaded for side effects) ──
import "./config/cloudinary.js";
import "./config/firebase.js";
import { initializeFCM } from "./services/fcm.service.js";

async function bootstrap() {
  try {
    // Verify DB before binding the port
    await connectDatabase();

    // Initialize Firebase Cloud Messaging
    initializeFCM();

    const server = app.listen(env.PORT, () => {
      console.log(
        `Server running in ${env.NODE_ENV} mode on port ${env.PORT}`
      );
      console.log(`Health: http://localhost:${env.PORT}/api/v1/health`);
    });

    // ── Graceful shutdown ──────────────────────
    const shutdown = async (signal) => {
      console.log(`\n${signal} received. Shutting down gracefully...`);
      server.close(async () => {
        await disconnectDatabase();
        console.log("Server closed.");
        process.exit(0);
      });

      // Force exit after 10 seconds if shutdown hangs
      setTimeout(() => {
        console.error("Forced shutdown after timeout.");
        process.exit(1);
      }, 10_000);
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));

    // Unhandled rejection guard
    process.on("unhandledRejection", (reason) => {
      console.error("Unhandled Promise Rejection:", reason);
    });

    process.on("uncaughtException", (err) => {
      console.error("Uncaught Exception:", err.message);
      process.exit(1);
    });
  } catch (err) {
    console.error("Failed to start server:", err.message);
    process.exit(1);
  }
}

bootstrap();
