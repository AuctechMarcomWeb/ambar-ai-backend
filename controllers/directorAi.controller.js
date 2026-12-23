/**
 * Director AI assistant
 * POST /ai/director/ask    { question, history?: [{ role, content }], fresh? }
 * GET  /ai/director/status → { configured, providers, snapshotAt } (also warms the data snapshot)
 */
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { askDirectorAi, warmDirectorAi, directorAiConfigured, directorAiProviders } from "../services/directorAi.service.js";

// One question at a time per user (double taps / repeated voice input)
const busy = new Set();

export const askDirector = asyncHandler(async (req, res) => {
  const key = req.user?.id || "anon";
  if (busy.has(key)) {
    throw new ApiError(429, "Please wait for the current answer.");
  }
  busy.add(key);
  try {
    const { question, history, fresh } = req.body;
    const data = await askDirectorAi(question, history, { fresh });
    return ApiResponse.success(res, 200, "Answer ready.", data);
  } finally {
    busy.delete(key);
  }
});

export const directorStatus = asyncHandler(async (req, res) => {
  const configured = directorAiConfigured();
  const warm = configured ? await warmDirectorAi().catch(() => null) : null;
  return ApiResponse.success(res, 200, "AI status.", { configured, providers: directorAiProviders(), ...(warm || {}) });
});
