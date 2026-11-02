import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 12;

export const MIN_PASSWORD_LENGTH = 8;

export function hashPassword(plain: string) {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string) {
  return bcrypt.compare(plain, hash);
}

/**
 * Passwords are never recoverable once stored — only reset. This keeps the
 * stored form one-way while still letting an admin hand a working password to a
 * driver on the spot.
 */
export function passwordProblem(plain: string) {
  const value = plain ?? "";
  if (value.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (value.length > 72) {
    // bcrypt silently truncates beyond 72 bytes; reject rather than mislead.
    return "Password must be 72 characters or fewer.";
  }
  if (!/[a-zA-Z]/.test(value) || !/[0-9]/.test(value)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}

const SUGGESTION_WORDS = ["chills", "frost", "kulfi", "cone", "scoop", "amore", "vanilla", "mango"];

/** Readable password an admin can dictate over the phone. */
export function suggestPassword() {
  const word = SUGGESTION_WORDS[Math.floor(Math.random() * SUGGESTION_WORDS.length)];
  const digits = String(Math.floor(Math.random() * 9000) + 1000);
  return `${word}${digits}`;
}
