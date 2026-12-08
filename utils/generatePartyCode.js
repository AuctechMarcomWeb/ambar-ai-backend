import prisma from "../config/db.js";

export async function nextPartyCode() {
  const last = await prisma.customer.findFirst({
    orderBy: { partyCode: "desc" },
    select: { partyCode: true },
  });
  const lastNum = last ? parseInt(last.partyCode.replace("PTY-", ""), 10) : 0;
  return "PTY-" + String(lastNum + 1).padStart(4, "0");
}
