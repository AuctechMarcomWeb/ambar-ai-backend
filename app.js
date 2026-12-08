/**
 * Express application configuration.
 * Does not start the server – that is index.js's responsibility.
 */

import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import compression from "compression";

import { env } from "./config/env.js";
import { generalRateLimit } from "./middleware/rateLimit.middleware.js";
import { notFound } from "./middleware/notFound.middleware.js";
import { errorHandler } from "./middleware/error.middleware.js";
import apiRouter from "./routes/index.js";

const app = express();

// ── Security headers ───────────────────────────
app.use(helmet());

// ── Gzip compression ──────────────────────────
app.use(compression());

// ── CORS ───────────────────────────────────────
app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// ── Request logging ────────────────────────────
app.use(morgan(env.IS_DEVELOPMENT ? "dev" : "combined"));

// ── Body parsing ───────────────────────────────
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// ── General rate limit ─────────────────────────
app.use(generalRateLimit);

// ── API routes ─────────────────────────────────
app.use("/api/v1", apiRouter);

// ── 404 handler ────────────────────────────────
app.use(notFound);

// ── Global error handler (must be last) ────────
app.use(errorHandler);

export default app;
