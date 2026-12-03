/**
 * Pagination helpers.
 */

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;

/**
 * Parse and validate pagination query parameters.
 * @param {object} query  Express req.query
 * @returns {{ page, limit, skip, isPagination }}
 */
export function parsePagination(query) {
  const isPagination = query.isPagination !== "false";

  let page = parseInt(query.page, 10) || DEFAULT_PAGE;
  let limit = parseInt(query.limit, 10) || DEFAULT_LIMIT;

  if (page < 1) page = DEFAULT_PAGE;
  if (limit < 1) limit = DEFAULT_LIMIT;
  if (limit > MAX_PAGE_SIZE) limit = MAX_PAGE_SIZE;

  const skip = (page - 1) * limit;

  return { page, limit, skip, isPagination };
}

/**
 * Build a standard pagination metadata object for paginated responses.
 * @param {object} opts
 * @returns {object}
 */
export function buildPaginationMeta({ isPagination, totalRecords, page, limit }) {
  if (!isPagination) {
    return {
      isPagination: false,
      totalRecords,
    };
  }

  const totalPages = Math.ceil(totalRecords / limit);
  return {
    isPagination: true,
    totalRecords,
    totalPages,
    currentPage: page,
    limit,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}
