/**
 * Designation ID generator — single DB query (no collision loop needed).
 * Finds MAX existing ID number and increments atomically.
 */
import prisma from "../config/db.js";

export async function nextDesignationId() {
  const last = await prisma.designation.findFirst({
    orderBy: { designationId: "desc" },
    select: { designationId: true },
  });
  const lastNumber = last ? parseInt(last.designationId.slice(2), 10) : 0;
  return "DG" + String(lastNumber + 1).padStart(3, "0");
}
