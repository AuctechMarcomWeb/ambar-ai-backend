import prisma from "../config/db.js";

export async function nextVehicleId() {
  const last = await prisma.vehicle.findFirst({
    orderBy: { vehicleId: "desc" },
    select: { vehicleId: true },
  });
  const lastNum = last ? parseInt(last.vehicleId.replace("VEH-", ""), 10) : 0;
  return "VEH-" + String(lastNum + 1).padStart(4, "0");
}
