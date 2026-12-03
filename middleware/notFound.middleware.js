/**
 * 404 Not Found middleware.
 * Registered after all routes to catch unmatched requests.
 */

export function notFound(req, res, next) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    errors: [],
  });
}
