import { z } from "zod";

// One saved turn: the question and either the answer object the AI returned or an error text
const turn = z.object({
  id: z.union([z.string().max(64), z.number()]),
  question: z.string().trim().min(1).max(1000),
  answer: z.record(z.string(), z.any()).optional().nullable(),
  error: z.string().max(500).optional().nullable(),
});

export const chatIdParamSchema = z.object({
  id: z.string().trim().regex(/^[A-Za-z0-9_-]{4,64}$/, "Invalid chat id"),
});

export const saveAiChatSchema = z.object({
  turns: z.array(turn).min(1).max(20),
});

// Upload of history kept on a device before it moved to the server
export const importAiChatsSchema = z.object({
  chats: z
    .array(
      z.object({
        id: chatIdParamSchema.shape.id,
        updatedAt: z.coerce.number().int().positive().optional(),
        turns: z.array(turn).min(1).max(20),
      }),
    )
    .max(30),
});
