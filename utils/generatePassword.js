/**
 * Password utilities – generation and verification.
 *
 * ⚠️  DEVELOPMENT-ONLY: Passwords are stored and compared as plaintext.
 *      This is an explicitly requested development requirement.
 *      Before production deployment, replace verifyPassword and all storage
 *      calls with bcrypt or Argon2 hashing. No application logic outside
 *      this module touches raw passwords, so the migration is isolated here.
 *
 * Production checklist:
 *   1. npm install bcrypt (or argon2)
 *   2. Replace generateInitialPassword to return a hash
 *   3. Replace hashPassword to hash with bcrypt/Argon2
 *   4. Replace verifyPassword to use bcrypt.compare / argon2.verify
 *   5. Run a migration to re-hash existing passwords
 */

/**
 * Generate the initial password from the user's first name.
 * Example: "Rahul Gautam" → "Rahul@123"
 *
 * @param {string} fullName
 * @returns {string} Plaintext initial password (dev-only)
 */
export function generateInitialPassword(fullName) {
  const firstName = fullName.trim().split(/\s+/)[0];
  return `${firstName}@123`;
}

/**
 * Hash a password before storing.
 * Dev-only: returns the plaintext unchanged.
 * Replace with bcrypt.hash(password, 12) for production.
 *
 * @param {string} plaintext
 * @returns {Promise<string>}
 */
export async function hashPassword(plaintext) {
  // TODO(production): return await bcrypt.hash(plaintext, 12);
  return plaintext;
}

/**
 * Verify a plaintext password against the stored value.
 * Dev-only: direct string comparison.
 * Replace with bcrypt.compare(plaintext, stored) for production.
 *
 * @param {string} plaintext
 * @param {string} stored
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(plaintext, stored) {
  // TODO(production): return await bcrypt.compare(plaintext, stored);
  return plaintext === stored;
}
