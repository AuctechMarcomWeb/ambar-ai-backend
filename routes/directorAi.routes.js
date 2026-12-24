import express from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { askDirectorAiSchema } from "../validators/directorAi.validator.js";
import { askDirector, directorStatus } from "../controllers/directorAi.controller.js";
import { chatIdParamSchema, importAiChatsSchema, saveAiChatSchema } from "../validators/aiChat.validator.js";
import {
  clearAiChats,
  deleteAiChat,
  getAiChat,
  importAiChats,
  listAiChats,
  saveAiChat,
} from "../controllers/aiChat.controller.js";

// Director only (SuperAdmin kept for testing / support)
const router = express.Router();
router.use(authenticate, authorizeRoles("DIRECTOR", "SUPERADMIN"));

router.get("/director/status", directorStatus);
router.post("/director/ask", validate(askDirectorAiSchema), askDirector);

// Chat history (same in the app and the admin panel)
router.get("/director/chats", listAiChats);
router.delete("/director/chats", clearAiChats);
router.post("/director/chats/import", validate(importAiChatsSchema), importAiChats);
router.get("/director/chats/:id", validate(chatIdParamSchema, "params"), getAiChat);
router.put("/director/chats/:id", validate(chatIdParamSchema, "params"), validate(saveAiChatSchema), saveAiChat);
router.delete("/director/chats/:id", validate(chatIdParamSchema, "params"), deleteAiChat);

export default router;
