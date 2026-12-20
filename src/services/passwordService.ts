/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Salted PBKDF2-SHA256 password hashing and constant-time verification
 * using Web Crypto (supported in browsers, Android WebView over https://localhost,
 * and Node 20+). Keeps backward-compatible verification for legacy plaintext values
 * so existing accounts continue to work and can upgrade transparently on sign-in.
 */

const HASH_PREFIX = 'pbkdf2_v1$';
const DEFAULT_ITERATIONS = 120_000;
const SALT_BYTE_LENGTH = 16;
const DERIVED_KEY_BIT_LENGTH = 256;

const utf8Encoder = new TextEncoder();

function getSubtleCrypto(): SubtleCrypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error('ميزة التشفير الآمن غير متوفرة في هذه البيئة.');
  }
  return cryptoObj.subtle;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const buffer = new ArrayBuffer(hex.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const byteA = i < a.length ? a[i] : 0;
    const byteB = i < b.length ? b[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

async function derivePbkdf2Hash(
  plain: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = getSubtleCrypto();
  const keyMaterial = await subtle.importKey(
    'raw',
    utf8Encoder.encode(plain),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations,
    },
    keyMaterial,
    DERIVED_KEY_BIT_LENGTH
  );
  return new Uint8Array(bits);
}

/**
 * Returns true if the stored value already uses the salted PBKDF2 format.
 */
export function isHashedPassword(stored?: string | null): boolean {
  if (typeof stored !== 'string') return false;
  const trimmed = stored.trim();
  if (!trimmed.startsWith(HASH_PREFIX)) return false;
  const parts = trimmed.split('$');
  if (parts.length !== 4) return false;
  const iterations = Number(parts[1]);
  return (
    Number.isInteger(iterations) &&
    iterations >= 10_000 &&
    /^[0-9a-fA-F]{16,}$/.test(parts[2]) &&
    /^[0-9a-fA-F]{64}$/.test(parts[3])
  );
}

/**
 * Returns true if a non-empty password (hashed or legacy plaintext) is configured.
 */
export function hasConfiguredPassword(stored?: string | null): boolean {
  return typeof stored === 'string' && stored.trim().length > 0;
}

/**
 * Hashes a plaintext password using PBKDF2-SHA256 with a random 16-byte salt.
 * Returns empty string for empty input and leaves already-hashed strings unchanged
 * to prevent accidental double-hashing.
 */
export async function hashPassword(plain: string): Promise<string> {
  const trimmed = plain.trim();
  if (!trimmed) return '';
  if (isHashedPassword(trimmed)) return trimmed;

  const saltBuffer = new ArrayBuffer(SALT_BYTE_LENGTH);
  const salt = new Uint8Array(saltBuffer);
  globalThis.crypto.getRandomValues(salt);

  const hash = await derivePbkdf2Hash(trimmed, salt, DEFAULT_ITERATIONS);
  return `${HASH_PREFIX}${DEFAULT_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(hash)}`;
}

export interface PasswordVerificationResult {
  valid: boolean;
  needsRehash: boolean;
}

/**
 * Verifies an entered password against a stored PBKDF2 hash or legacy plaintext.
 * When a legacy plaintext password matches, returns `needsRehash: true` so the
 * caller can silently upgrade it in SQLite.
 */
export async function verifyPassword(
  entered: string,
  stored?: string | null
): Promise<PasswordVerificationResult> {
  const candidate = entered.trim();
  const target = typeof stored === 'string' ? stored.trim() : '';

  if (!target || !candidate) {
    return { valid: false, needsRehash: false };
  }

  if (isHashedPassword(target)) {
    const [, iterStr, saltHex, expectedHex] = target.split('$');
    const iterations = Number(iterStr);
    const salt = hexToBytes(saltHex);
    const expectedHash = hexToBytes(expectedHex);
    if (!salt || !expectedHash || !Number.isInteger(iterations) || iterations < 10_000) {
      return { valid: false, needsRehash: false };
    }
    const computed = await derivePbkdf2Hash(candidate, salt, iterations);
    const valid = constantTimeEqualBytes(computed, expectedHash);
    return { valid, needsRehash: valid && iterations < DEFAULT_ITERATIONS };
  }

  // Backward-compatible legacy plaintext comparison (constant-time).
  const valid = constantTimeEqualBytes(
    utf8Encoder.encode(candidate),
    utf8Encoder.encode(target)
  );
  return { valid, needsRehash: valid };
}
