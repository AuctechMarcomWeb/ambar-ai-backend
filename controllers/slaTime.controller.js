/**
 * Acknowledgement Time master — minutes each role gets for its stage.
 * GET /sla-times   any logged-in user (the app needs it to show timers)
 * PUT /sla-times   { items: [{ key, minutes }] }   Admin / SuperAdmin / HOD / Director
 */
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getSlaTimes, saveSlaTimes } from "../services/slaTime.service.js";

export const listSlaTimes = asyncHandler(async (req, res) => {
  const data = await getSlaTimes();
  return ApiResponse.success(res, 200, "Acknowledgement times fetched.", data);
});

export const updateSlaTimes = asyncHandler(async (req, res) => {
  const data = await saveSlaTimes(req.body.items, req.user?.id);
  return ApiResponse.success(res, 200, "Acknowledgement times saved.", data);
});
