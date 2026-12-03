/**
 * Generates a unique public userId in the format: AMB54565
 *
 * Rules:
 *  - Prefix from env USER_ID_PREFIX (default AMB)
 *  - Random 5-digit number between 10000 and 99999
 *  - Uses Node.js crypto for secure random generation
 *  - Retries up to MAX_RETRIES times on collision
 *  - Throws if the ID space appears exhausted
 */

import crypto from "crypto";
import { env } from "../config/env.js";

const MAX_RETRIES = 20;

/**
 * Generate a cryptographically random integer in [min, max] (inclusive).
 */
function randomInt(min, max) {
  const range = max - min + 1;
  // Use crypto.randomInt if available (Node 15+); Node 22 has it.
  return crypto.randomInt(min, max + 1);
}

/**
 * Generate a unique userId, checking the database for collisions.
 * @param {import('../generated/prisma').PrismaClient} prismaClient
 * @returns {Promise<string>}
 */
export async function generateUserId(prismaClient) {
  const prefix = env.USER_ID_PREFIX || "AMB";

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const number = randomInt(10000, 99999);
    const candidate = `${prefix}${number}`;

    const existing = await prismaClient.user.findUnique({
      where: { userId: candidate },
      select: { id: true },
    });

    if (!existing) {
      return candidate;
    }
  }

  throw new Error(
    `Unable to generate a unique userId after ${MAX_RETRIES} attempts. The ID space may be exhausted for prefix "${env.USER_ID_PREFIX}".`
  );
}
