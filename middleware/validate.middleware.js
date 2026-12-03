/**
 * Zod validation middleware.
 *
 * Usage:
 *   router.post('/path', validate(MyZodSchema), handler)
 *
 * Validates req.body against the provided Zod schema.
 * Returns HTTP 422 with field-level errors on failure.
 */

import { ZodError } from "zod";
import { ApiError } from "../utils/ApiError.js";

/**
 * @param {import('zod').ZodSchema} schema  Zod schema to validate req.body against
 * @param {'body'|'query'|'params'} source  Which request part to validate (default: body)
 */
export function validate(schema, source = "body") {
  return (req, res, next) => {
    try {
      const parsed = schema.parse(req[source]);

      // Body/params par parsed value set karo.
      // NOTE: Express 5 me req.query getter-only hai — wahan sirf validate
      // karte hain, assign nahi karte (controller raw query hi use karta hai).
      if (source === "body") {
        req.body = parsed;
      } else if (source === "params") {
        req.params = parsed;
      }

      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const errors = err.errors.map((e) => ({
          field: e.path.join("."),
          message: e.message,
        }));
        return next(new ApiError(422, "Validation failed.", errors));
      }
      next(err);
    }
  };
}
