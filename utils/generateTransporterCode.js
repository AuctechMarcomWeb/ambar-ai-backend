import prisma from "../config/db.js";

export async function nextTransporterCode() {
  const last = await prisma.transporter.findFirst({
    orderBy: { transporterCode: "desc" },
    select: { transporterCode: true },
  });
  const lastNum = last ? parseInt(last.transporterCode.replace("TRP-", ""), 10) : 0;
  return "TRP-" + String(lastNum + 1).padStart(4, "0");
}
