import prisma from "../config/db.js";

export async function nextCompanyId() {
  const last = await prisma.company.findFirst({
    orderBy: { companyId: "desc" },
    select: { companyId: true },
  });
  const lastNumber = last ? parseInt(last.companyId.slice(1), 10) : 0;
  return "C" + String(lastNumber + 1).padStart(3, "0");
}
