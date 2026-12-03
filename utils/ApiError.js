/**
 * Custom application error class.
 * Carries an HTTP status code and optional field-level errors for validation.
 */

export class ApiError extends Error {
  /**
   * @param {number} statusCode  HTTP status code
   * @param {string} message     Human-readable message
   * @param {Array}  errors      Optional array of field-level error objects
   * @param {string} stack       Optional pre-built stack trace
   */
  constructor(statusCode, message, errors = [], stack = "") {
    super(message);
    this.statusCode = statusCode;
    this.success = false;
    this.errors = errors;

    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}
