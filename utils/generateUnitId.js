import prisma from "../config/db.js";

export async function nextUnitId() {
  const last = await prisma.unit.findFirst({
    orderBy: { unitId: "desc" },
    select: { unitId: true },
  });
  const lastNum = last ? parseInt(last.unitId.replace("UNT-", ""), 10) : 0;
  return "UNT-" + String(lastNum + 1).padStart(4, "0");
}
