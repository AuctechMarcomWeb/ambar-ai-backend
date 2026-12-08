import prisma from "../config/db.js";

export async function nextVendorCode() {
  const last = await prisma.vendor.findFirst({
    orderBy: { vendorCode: "desc" },
    select: { vendorCode: true },
  });
  const lastNum = last ? parseInt(last.vendorCode.replace("VND-", ""), 10) : 0;
  return "VND-" + String(lastNum + 1).padStart(4, "0");
}
