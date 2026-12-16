/**
 * Upload Routes
 * Base: /api/v1/upload
 *
 * POST /api/v1/upload/image              — image upload (field: image)
 * POST /api/v1/upload/document           — PDF/Word upload (field: document)
 * POST /api/v1/upload/video              — video upload (field: video)
 * POST /api/v1/upload/photo?folder=trips — photo upload (field: photo) — trip photos, driver etc
 * DELETE /api/v1/upload/:publicId        — Cloudinary se delete
 *
 * All routes are authenticated.
 * Photo upload is also used by the mobile app (driver trip photos etc).
 */

import multer from "multer";
import { Router } from "express";
import * as uploadController from "../controllers/upload.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { uploadImage, uploadDocument, uploadVideo } from "../middleware/upload.middleware.js";

const router = Router();
router.use(authenticate);

// ── Photo upload (image types — for trips, drivers, etc.)
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only images allowed (jpg, png, webp, gif)"));
    }
  },
}).single("photo");

// ── Routes
router.post("/uploadImage",    uploadImage,    uploadController.uploadImageHandler);
router.post("/uploadDocument", uploadDocument, uploadController.uploadDocumentHandler);
router.post("/uploadVideo",    uploadVideo,    uploadController.uploadVideoHandler);
router.post("/uploadPhoto",    photoUpload,    uploadController.uploadPhotoHandler);

router.delete("/*publicId", uploadController.deleteFileHandler);

export default router;
