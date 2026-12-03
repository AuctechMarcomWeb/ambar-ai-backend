/**
 * Asset Category ke liye sequential ID: "0001", "0002", ...
 * Overall max ID se +1, 4 digits me pad. Collision par retry.
 */

import prisma from "../config/db.js";

const MAX_RETRIES = 5;

export async function nextCategoryId() {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const last = await prisma.assetCategory.findFirst({
      orderBy: { categoryId: "desc" },
      select: { categoryId: true },
    });

    const lastId = last?.categoryId || "0000";
    const next = String(parseInt(lastId, 10) + 1).padStart(4, "0");

    const exists = await prisma.assetCategory.findUnique({
      where: { categoryId: next },
      select: { id: true },
    });

    if (!exists) return next;
  }

  throw new Error("Unable to generate a unique category ID.");
}
