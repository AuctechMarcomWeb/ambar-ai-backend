/**
 * Director AI chat history (same history in the app and the admin panel)
 * GET    /ai/director/chats          → [{ id, title, updatedAt, count, questions }]   newest first
 * GET    /ai/director/chats/:id      → { id, title, updatedAt, turns }
 * PUT    /ai/director/chats/:id      { turns }  → saves (creates or replaces) one chat
 * POST   /ai/director/chats/import   { chats }  → one-time upload of history kept on a device
 * DELETE /ai/director/chats/:id
 * DELETE /ai/director/chats          → deletes all of the user's chats
 */
import prisma from "../config/db.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const MAX_CHATS = 50; // per user; older ones are removed
const MAX_BYTES = 400 * 1024; // one chat

const titleOf = (turns) => String(turns[0]?.question || "Chat").slice(0, 120);
const clean = (turns) =>
  turns.map((t) => ({
    id: t.id,
    question: t.question,
    ...(t.answer ? { answer: t.answer } : {}),
    ...(!t.answer && t.error ? { error: t.error } : {}),
  }));

const trimOld = async (userId) => {
  const old = await prisma.aiChat.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    skip: MAX_CHATS,
    select: { id: true },
  });
  if (old.length) await prisma.aiChat.deleteMany({ where: { id: { in: old.map((c) => c.id) } } });
};

// The chat must belong to this user (ids come from the client)
const ownChat = async (id, userId) => {
  const chat = await prisma.aiChat.findUnique({ where: { id }, select: { userId: true } });
  if (chat && chat.userId !== userId) throw new ApiError(404, "Chat not found.");
  return chat;
};

export const listAiChats = asyncHandler(async (req, res) => {
  const rows = await prisma.aiChat.findMany({
    where: { userId: req.user.id },
    orderBy: { updatedAt: "desc" },
    take: MAX_CHATS,
    select: { id: true, title: true, updatedAt: true, turns: true },
  });
  const data = rows.map((c) => {
    const turns = Array.isArray(c.turns) ? c.turns : [];
    return {
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt.getTime(),
      count: turns.length,
      questions: turns.map((t) => t.question).filter(Boolean), // for search in the history panel
    };
  });
  return ApiResponse.success(res, 200, "Chats.", data);
});

export const getAiChat = asyncHandler(async (req, res) => {
  const c = await prisma.aiChat.findFirst({ where: { id: req.params.id, userId: req.user.id } });
  if (!c) throw new ApiError(404, "Chat not found.");
  return ApiResponse.success(res, 200, "Chat.", { id: c.id, title: c.title, updatedAt: c.updatedAt.getTime(), turns: c.turns });
});

export const saveAiChat = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  const turns = clean(req.body.turns);
  if (Buffer.byteLength(JSON.stringify(turns)) > MAX_BYTES) throw new ApiError(413, "Chat is too long to save.");
  const existing = await ownChat(id, userId);
  const title = titleOf(turns);
  const c = existing
    ? await prisma.aiChat.update({ where: { id }, data: { title, turns } })
    : await prisma.aiChat.create({ data: { id, userId, title, turns } });
  if (!existing) await trimOld(userId);
  return ApiResponse.success(res, 200, "Chat saved.", { id: c.id, title: c.title, updatedAt: c.updatedAt.getTime(), count: turns.length });
});

export const importAiChats = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const ids = req.body.chats.map((c) => c.id);
  const taken = await prisma.aiChat.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const skip = new Set(taken.map((c) => c.id)); // already on the server (or someone else's id)
  const rows = req.body.chats
    .filter((c) => !skip.has(c.id))
    .map((c) => {
      const turns = clean(c.turns);
      const at = c.updatedAt ? new Date(Math.min(c.updatedAt, Date.now())) : new Date();
      return { id: c.id, userId, title: titleOf(turns), turns, createdAt: at, updatedAt: at };
    })
    .filter((r) => Buffer.byteLength(JSON.stringify(r.turns)) <= MAX_BYTES);
  if (rows.length) {
    await prisma.aiChat.createMany({ data: rows, skipDuplicates: true });
    await trimOld(userId);
  }
  return ApiResponse.success(res, 200, "History imported.", { imported: rows.length });
});

export const deleteAiChat = asyncHandler(async (req, res) => {
  const { count } = await prisma.aiChat.deleteMany({ where: { id: req.params.id, userId: req.user.id } });
  if (!count) throw new ApiError(404, "Chat not found.");
  return ApiResponse.success(res, 200, "Chat deleted.", { id: req.params.id });
});

export const clearAiChats = asyncHandler(async (req, res) => {
  const { count } = await prisma.aiChat.deleteMany({ where: { userId: req.user.id } });
  return ApiResponse.success(res, 200, "History cleared.", { deleted: count });
});
