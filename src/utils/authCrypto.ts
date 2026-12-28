/**
 * Cryptographic helpers for local-first credential verification.
 * Uses Web Crypto PBKDF2-HMAC-SHA256 (100,000 iterations) with 16-byte random salts.
 */

const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function createSalt(): string {
  if (typeof crypto === "undefined" || !crypto.getRandomValues) {
    throw new Error(
      "Secure random number generation (Web Crypto API) is required.",
    );
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function hashPassword(
  password: string,
  salt: string,
): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error(
      "Secure password hashing (Web Crypto SubtleCrypto) requires a secure context (HTTPS or localhost).",
    );
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return `pbkdf2$${bytesToHex(new Uint8Array(derivedBits))}`;
}

/**
 * Legacy SHA-256 verifier for migrating existing local accounts on sign-in.
 */
export async function hashPasswordLegacySha256(
  password: string,
  salt: string,
): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${password}`),
  );
  return bytesToHex(new Uint8Array(digest));
}
