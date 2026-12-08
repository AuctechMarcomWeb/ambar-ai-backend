import prisma from "../config/db.js";

export async function nextCategoryId() {
  const last = await prisma.assetCategory.findFirst({
    orderBy: { categoryId: "desc" },
    select: { categoryId: true },
  });
  const lastId = last?.categoryId || "0000";
  return String(parseInt(lastId, 10) + 1).padStart(4, "0");
}
