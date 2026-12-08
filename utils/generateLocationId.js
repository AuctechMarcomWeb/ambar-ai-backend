import prisma from "../config/db.js";

export async function nextLocationId() {
  const last = await prisma.location.findFirst({
    orderBy: { locationId: "desc" },
    select: { locationId: true },
  });
  const lastNumber = last ? parseInt(last.locationId.slice(1), 10) : 0;
  return "L" + String(lastNumber + 1).padStart(3, "0");
}
