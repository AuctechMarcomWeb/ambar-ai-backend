/**
 * Adds who added / last changed a master record:
 *   createdByUser / updatedByUser = { id, name, roles, isFleetController }
 * One query for the whole list. Rows from before tracking started have null.
 */
import prisma from "../config/db.js";

export async function withAuthors(list) {
  const rows = (list || []).filter(Boolean);
  const ids = [...new Set(rows.flatMap((r) => [r.createdBy, r.updatedBy]).filter(Boolean))];
  if (!ids.length) return rows.map((r) => ({ ...r, createdByUser: null, updatedByUser: null }));
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, roles: true } });
  const map = Object.fromEntries(
    users.map((u) => [u.id, { ...u, isFleetController: (u.roles || []).includes("FLEET_CONTROLLER") }]),
  );
  return rows.map((r) => ({
    ...r,
    createdByUser: (r.createdBy && map[r.createdBy]) || null,
    updatedByUser: (r.updatedBy && map[r.updatedBy]) || null,
  }));
}

export const withAuthor = async (row) => (row ? (await withAuthors([row]))[0] : row);
