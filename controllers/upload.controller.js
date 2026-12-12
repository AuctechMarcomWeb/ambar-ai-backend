/**
 * Upload Controller
 * Files Cloudinary par upload karta hai aur secure URL return karta hai.
 *
 * Endpoints:
 *   POST /api/v1/upload/image     — image (jpg/png/webp/gif, max 5MB)
 *   POST /api/v1/upload/document  — PDF/Word/image (max 10MB)
 *   POST /api/v1/upload/video     — MP4/MOV (max 100MB)
 *   POST /api/v1/upload/any       — any file type (multer se nahi, direct buffer)
 *   DELETE /api/v1/upload/:publicId — Cloudinary se delete karo
 */

import { cloudinary, cloudinaryConfigured } from "../config/cloudinary.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

/* ── Upload helper ─────────────────────────── */
function uploadToCloudinary(buffer, options = {}) {
  if (!cloudinaryConfigured) {
    throw new ApiError(503, "File upload service is not configured. Set Cloudinary credentials.");
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) return reject(new ApiError(500, `Upload failed: ${error.message}`));
      resolve(result);
    });
    stream.end(buffer);
  });
}

/* ── POST /upload/image ────────────────────── */
export const uploadImageHandler = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, "No image file provided. Use field name: image");

  const result = await uploadToCloudinary(req.file.buffer, {
    folder:        "amber-ai/images",
    resource_type: "image",
    // Auto quality + format optimization
    transformation: [{ quality: "auto", fetch_format: "auto" }],
  });

  return ApiResponse.success(res, 200, "Image uploaded successfully.", {
    url:          result.secure_url,
    publicId:     result.public_id,
    resourceType: result.resource_type,
    format:       result.format,
    bytes:        result.bytes,
    width:        result.width,
    height:       result.height,
  });
});

/* ── POST /upload/document ─────────────────── */
export const uploadDocumentHandler = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, "No document file provided. Use field name: document");

  const isImage = req.file.mimetype.startsWith("image/");

  const result = await uploadToCloudinary(req.file.buffer, {
    folder:        "amber-ai/documents",
    resource_type: isImage ? "image" : "raw",
    public_id:     `doc_${Date.now()}`,
  });

  return ApiResponse.success(res, 200, "Document uploaded successfully.", {
    url:          result.secure_url,
    publicId:     result.public_id,
    resourceType: result.resource_type,
    format:       result.format || req.file.mimetype.split("/")[1],
    bytes:        result.bytes,
    originalName: req.file.originalname,
  });
});

/* ── POST /upload/video ────────────────────── */
export const uploadVideoHandler = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, "No video file provided. Use field name: video");

  const result = await uploadToCloudinary(req.file.buffer, {
    folder:        "amber-ai/videos",
    resource_type: "video",
  });

  return ApiResponse.success(res, 200, "Video uploaded successfully.", {
    url:          result.secure_url,
    publicId:     result.public_id,
    resourceType: result.resource_type,
    format:       result.format,
    bytes:        result.bytes,
    duration:     result.duration,
  });
});

/* ── POST /upload/photo ────────────────────── */
// Trip photos, driver photos etc ke liye — any image
export const uploadPhotoHandler = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, "No photo provided. Use field name: photo");

  // folder param se subfolder set karo (optional): ?folder=trips
  const folderParam = req.query.folder || "misc";
  const allowedFolders = ["trips", "drivers", "vehicles", "employees", "misc", "bills", "documents"];
  const folder = allowedFolders.includes(folderParam) ? folderParam : "misc";

  const result = await uploadToCloudinary(req.file.buffer, {
    folder:        `amber-ai/${folder}`,
    resource_type: "image",
    transformation: [{ quality: "auto:good", fetch_format: "auto", width: 1920, crop: "limit" }],
  });

  return ApiResponse.success(res, 200, "Photo uploaded successfully.", {
    url:      result.secure_url,
    publicId: result.public_id,
    folder,
    bytes:    result.bytes,
    width:    result.width,
    height:   result.height,
  });
});

/* ── DELETE /upload/:publicId ──────────────── */
export const deleteFileHandler = asyncHandler(async (req, res) => {
  if (!cloudinaryConfigured) {
    throw new ApiError(503, "File upload service is not configured.");
  }

  // publicId me slash hota hai — URL decode
  const publicId = decodeURIComponent(req.params.publicId);
  const resourceType = req.query.type || "image"; // image | raw | video

  const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });

  if (result.result === "not found") {
    throw new ApiError(404, "File not found on Cloudinary.");
  }

  return ApiResponse.success(res, 200, "File deleted successfully.", { publicId, result: result.result });
});
