import prisma from "../config/db.js";

export async function nextDepartmentId() {
  const last = await prisma.department.findFirst({
    orderBy: { departmentId: "desc" },
    select: { departmentId: true },
  });
  const lastNumber = last ? parseInt(last.departmentId.slice(1), 10) : 0;
  return "D" + String(lastNumber + 1).padStart(3, "0");
}
