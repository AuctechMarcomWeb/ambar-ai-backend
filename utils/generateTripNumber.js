import prisma from "../config/db.js";

export async function nextTripNumber() {
  const last = await prisma.trip.findFirst({
    orderBy: { tripNumber: "desc" },
    select: { tripNumber: true },
  });
  const lastNum = last ? parseInt(last.tripNumber.replace("TRP-", ""), 10) : 0;
  return "TRP-" + String(lastNum + 1).padStart(4, "0");
}
