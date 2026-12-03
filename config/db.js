/**
 * Singleton Prisma Client.
 * Import `prisma` from this module everywhere in the application.
 */

import { PrismaClient } from "../generated/prisma/index.js";
import { env } from "./env.js";

const prisma = new PrismaClient({
  log:
    env.NODE_ENV === "development"
      ? ["query", "warn", "error"]
      : ["warn", "error"],
});

/**
 * Verify database connectivity.
 * Called once at application startup before the HTTP server binds.
 */
export async function connectDatabase() {
  await prisma.$connect();
  // Fire a lightweight query to confirm Neon/PostgreSQL is reachable
  await prisma.$queryRaw`SELECT 1`;
  console.log("Database connected successfully.");
}

/**
 * Gracefully disconnect Prisma.
 * Called on process termination signals.
 */
export async function disconnectDatabase() {
  await prisma.$disconnect();
  console.log("Database disconnected.");
}

export default prisma;
