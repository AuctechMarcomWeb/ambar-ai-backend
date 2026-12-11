/**
 * Stored Procedure & Function call helpers.
 *
 * PostgreSQL:
 *   CALL sp_xxx(p1, p2, ...)   — procedures (write operations)
 *   SELECT * FROM fn_xxx(...)  — functions  (read / returns rows)
 *
 * We use prisma.$queryRawUnsafe / $executeRawUnsafe with
 * parameterised placeholders ($1, $2 …) so values are always
 * passed as bind parameters — never string-interpolated.
 */

import prisma from "../config/db.js";

/**
 * Call a stored PROCEDURE (INSERT / UPDATE / DELETE — no rows returned).
 *
 * @param {string}   procName  e.g. "sp_company_insert"
 * @param {Array}    params    positional values [$1, $2 …]
 */
export async function callProc(procName, params = []) {
  const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
  const sql = `CALL ${procName}(${placeholders})`;
  return prisma.$executeRawUnsafe(sql, ...params);
}

/**
 * Call a stored FUNCTION (SELECT — returns rows).
 *
 * @param {string}   funcName  e.g. "fn_company_get_all"
 * @param {Array}    params    positional values [$1, $2 …]
 * @returns {Promise<Array>}
 */
export async function callFunc(funcName, params = []) {
  const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
  const sql = `SELECT * FROM ${funcName}(${placeholders})`;
  return prisma.$queryRawUnsafe(sql, ...params);
}
