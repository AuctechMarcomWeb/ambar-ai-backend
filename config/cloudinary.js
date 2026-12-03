/**
 * Cloudinary configuration + upload/delete helpers.
 * Credentials optional hain — jab tak file upload feature use na ho.
 */

import { v2 as cloudinary } from "cloudinary";
import { env } from "./env.js";
import { ApiError } from "../utils/ApiError.js";

let configured = false;

if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
} else {
  console.warn("Cloudinary credentials not configured. File upload features will be unavailable.");
}

function assertConfigured() {
  if (!configured) throw new ApiError(503, "File upload service is not configured.");
}

/**
 * File buffer Cloudinary par upload karo.
 * @returns {{ secureUrl, publicId, resourceType, format, bytes }}
 */
export async function uploadFile(buffer, options = {}) {
  assertConfigured();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) return reject(new ApiError(500, `Cloudinary upload failed: ${error.message}`));
      resolve({
        secureUrl: result.secure_url,
        publicId: result.public_id,
        resourceType: result.resource_type,
        format: result.format,
        deliveryType: result.type,
        bytes: result.bytes,
      });
    });
    stream.end(buffer);
  });
}

export const uploadImage = (buffer, folder = "images") => uploadFile(buffer, { folder, resource_type: "image" });
export const uploadPdf = (buffer, folder = "documents") => uploadFile(buffer, { folder, resource_type: "raw", format: "pdf" });
export const uploadDocument = (buffer, folder = "documents") => uploadFile(buffer, { folder, resource_type: "raw" });
export const uploadVideo = (buffer, folder = "videos") => uploadFile(buffer, { folder, resource_type: "video" });

/** Public ID se file delete karo */
export async function deleteFile(publicId, resourceType = "image") {
  assertConfigured();
  const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
  if (result.result !== "ok" && result.result !== "not found") {
    throw new ApiError(500, `Cloudinary delete failed: ${result.result}`);
  }
  return result;
}

/** Purani file delete karke nayi upload karo */
export async function replaceFile(oldPublicId, buffer, options = {}) {
  const uploaded = await uploadFile(buffer, options);
  if (oldPublicId) {
    await deleteFile(oldPublicId, options.resource_type || "image").catch(() =>
      console.warn(`Could not delete old file ${oldPublicId} from Cloudinary.`)
    );
  }
  return uploaded;
}

export { cloudinary, configured as cloudinaryConfigured };
