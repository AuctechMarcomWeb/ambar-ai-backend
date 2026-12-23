import { z } from "zod";
import { SLA_KEYS } from "../services/slaTime.service.js";

export const updateSlaTimesSchema = z.object({
  items: z
    .array(
      z.object({
        key: z.enum(SLA_KEYS),
        minutes: z.coerce.number().int().min(1, "Minimum 1 minute").max(1440, "Maximum 24 hours (1440 minutes)"),
      }),
    )
    .min(1),
});
