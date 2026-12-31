import prisma from "../config/db.js";

/**
 * Next trip number: TRP-0001, TRP-0002 … (TRP-10000 after TRP-9999).
 *
 * Pass the transaction client (`tx`) when creating a trip: a transaction-scoped
 * advisory lock makes concurrent creations take numbers one after another, so
 * two trips can never get the same number. The lock is released at commit.
 * The highest number is read numerically (a text sort would put TRP-9999
 * after TRP-10000).
 */
export async function nextTripNumber(tx = prisma) {
  if (tx !== prisma) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('trip:number'))`;
  }
  const rows = await tx.$queryRaw`
    SELECT COALESCE(MAX(CAST(SUBSTRING("tripNumber" FROM 5) AS INTEGER)), 0) AS last
    FROM "Trip"
    WHERE "tripNumber" ~ '^TRP-[0-9]+$'`;
  const lastNum = Number(rows?.[0]?.last ?? 0);
  return "TRP-" + String(lastNum + 1).padStart(4, "0");
}
