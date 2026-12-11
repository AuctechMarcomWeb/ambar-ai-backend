/**
 * Employee ke liye sequential empId: "EMP-0001", "EMP-0002"...
 */
import prisma from "../config/db.js";

const MAX_RETRIES = 5;

export async function nextEmpId() {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const last = await prisma.user.findFirst({
      where: { empId: { not: null } },
      orderBy: { empId: "desc" },
      select: { empId: true },
    });
    const lastNum = last?.empId ? parseInt(last.empId.replace("EMP-", ""), 10) : 0;
    const next = "EMP-" + String(lastNum + 1).padStart(4, "0");

    const exists = await prisma.user.findFirst({
      where: { empId: next },
      select: { id: true },
    });
    if (!exists) return next;
  }
  throw new Error("Unable to generate a unique employee ID.");
}
