import { z } from "zod";

export const askDirectorAiSchema = z.object({
  question: z.string().trim().min(2, "Please type or say a question.").max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      }),
    )
    .max(20)
    .optional()
    .default([]),
  fresh: z.boolean().optional().default(false),
});
