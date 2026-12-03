/**
 * Standard API response helper.
 * Wraps Express `res` to send consistent JSON envelopes.
 */

export class ApiResponse {
  /**
   * Send a successful response.
   * @param {import('express').Response} res
   * @param {number} statusCode
   * @param {string} message
   * @param {*}      data
   * @param {object} [extra]  Additional top-level fields (e.g. pagination)
   */
  static success(res, statusCode, message, data = null, extra = {}) {
    return res.status(statusCode).json({
      success: true,
      message,
      data,
      ...extra,
    });
  }

  /**
   * Send an error response.
   * @param {import('express').Response} res
   * @param {number} statusCode
   * @param {string} message
   * @param {Array}  errors
   */
  static error(res, statusCode, message, errors = []) {
    return res.status(statusCode).json({
      success: false,
      message,
      errors,
    });
  }
}
