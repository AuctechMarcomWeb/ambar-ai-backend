import prisma from "../config/db.js";

export async function nextAssetId() {
  const last = await prisma.asset.findFirst({
    orderBy: { assetId: "desc" },
    select: { assetId: true },
  });
  const lastNumber = last ? parseInt(last.assetId.replace("AST-", ""), 10) : 0;
  return "AST-" + String(lastNumber + 1).padStart(4, "0");
}
