import prisma from "../config/db.js";

export async function nextMaterialId() {
  const last = await prisma.material.findFirst({
    orderBy: { materialId: "desc" },
    select: { materialId: true },
  });
  const lastNum = last ? parseInt(last.materialId.replace("MAT-", ""), 10) : 0;
  return "MAT-" + String(lastNum + 1).padStart(4, "0");
}
