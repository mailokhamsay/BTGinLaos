/**
 * Shared phone normalization, deterministic non-PII cloud lookup keys,
 * and cross-platform PBKDF2-SHA256 password hashing (browser + Node.js).
 */

export function normalizePhoneDisplay(raw: string): string {
  return String(raw || '').replace(/\s+/g, ' ').trim();
}

/**
 * Normalizes Lao & international phone numbers consistently across Register,
 * Login, Profile Update, and Cloud Database lookup.
 *
 * Examples all mapping to "02028282312":
 *  - "020 2828 2312"
 *  - "020-2828-2312"
 *  - "(020) 2828.2312"
 *  - "+856 20 2828 2312"
 *  - "+856 020 2828 2312"
 *  - "00856 20 2828 2312"
 *  - "8562028282312"
 *  - "2028282312"
 */
export function normalizePhoneKey(raw: string): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';

  // Strip international 00 prefix before Laos country code 856
  if (digits.startsWith('00856') && digits.length >= 12) {
    digits = digits.slice(2);
  }

  // Handle +856 020... (extra 0 after country code)
  if (digits.startsWith('8560') && digits.length >= 11) {
    return `0${digits.slice(4)}`;
  }

  // Handle +856 20... or +856 30... or +856 21...
  if (digits.startsWith('856') && digits.length >= 10) {
    return `0${digits.slice(3)}`;
  }

  // Handle accidental double leading zero for Lao mobile/landline (e.g. 0020...)
  if (
    (digits.startsWith('0020') || digits.startsWith('0030')) &&
    digits.length >= 11
  ) {
    return digits.slice(1);
  }

  // Handle bare Lao mobile/fixed numbers missing the leading 0 (e.g. 2028282312)
  if (
    (digits.startsWith('20') || digits.startsWith('30')) &&
    digits.length >= 9 &&
    digits.length <= 10
  ) {
    return `0${digits}`;
  }

  return digits;
}

function sha256PureJsHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << (24 - (i % 4) * 8));
  }
  const bitLen = bytes.length * 8;
  words[bytes.length >> 2] =
    (words[bytes.length >> 2] || 0) | (0x80 << (24 - (bytes.length % 4) * 8));
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 4;
  while (words.length < paddedLen) words.push(0);
  words[paddedLen - 1] = bitLen;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ];
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < words.length; i += 16) {
    const W = words.slice(i, i + 16);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
      const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256HexPortable(input: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256PureJsHex(input);
}

/**
 * Deterministic non-PII Firestore document ID for a normalized phone number.
 * Always matches `^ph_[a-f0-9]{40}$` (43 chars).
 */
export async function computePhoneAccountKey(phone: string): Promise<string> {
  const normalized = normalizePhoneKey(phone);
  if (normalized.length < 7) return '';
  const digest = await sha256HexPortable(`btg-laos-phone-v1:${normalized}`);
  return `ph_${digest.slice(0, 40)}`;
}

/**
 * Deterministic non-PII Firestore document ID for a normalized email address.
 * Always matches `^em_[a-f0-9]{40}$` (43 chars).
 */
export async function computeEmailIndexKey(email: string): Promise<string> {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return '';
  const digest = await sha256HexPortable(`btg-laos-email-v1:${normalized}`);
  return `em_${digest.slice(0, 40)}`;
}

function randomSaltHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLen; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

async function derivePbkdf2Hex(
  password: string,
  saltHex: string,
  iterations: number,
): Promise<string | null> {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    return null;
  }
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

function deriveIteratedSha256Hex(
  password: string,
  saltHex: string,
  iterations: number,
): string {
  let acc = sha256PureJsHex(`${saltHex}:${password}`);
  for (let i = 1; i < iterations; i += 1) {
    acc = sha256PureJsHex(`${acc}:${saltHex}`);
  }
  return acc;
}

const PBKDF2_ITERATIONS = 100_000;
const FALLBACK_ITERATIONS = 2_000;

/**
 * Hashes a password with PBKDF2-SHA256 (100,000 iterations + 128-bit salt).
 * Works identically across browsers (WebCrypto) and Node.js.
 */
export async function hashPasswordPortable(password: string): Promise<string> {
  const saltHex = randomSaltHex(16);
  const pbkdf2Hex = await derivePbkdf2Hex(password, saltHex, PBKDF2_ITERATIONS);
  if (pbkdf2Hex) {
    return `pbkdf2$${PBKDF2_ITERATIONS}$${saltHex}$${pbkdf2Hex}`;
  }
  const fallbackHex = deriveIteratedSha256Hex(
    password,
    saltHex,
    FALLBACK_ITERATIONS,
  );
  return `sha256iter$${FALLBACK_ITERATIONS}$${saltHex}$${fallbackHex}`;
}

/**
 * Verifies a plaintext password against a stored portable hash
 * (supports pbkdf2$, sha256iter$, and legacy staticBackend salt:sha256).
 */
export async function verifyPasswordPortable(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (!storedHash || typeof storedHash !== 'string') return false;

  if (storedHash.startsWith('pbkdf2$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (
      !Number.isInteger(iterations) ||
      iterations < 1_000 ||
      iterations > 600_000 ||
      !saltHex ||
      !expectedHex
    ) {
      return false;
    }
    const computed = await derivePbkdf2Hex(password, saltHex, iterations);
    if (!computed) return false;
    return constantTimeEqual(computed, expectedHex);
  }

  if (storedHash.startsWith('sha256iter$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (
      !Number.isInteger(iterations) ||
      iterations < 100 ||
      iterations > 50_000 ||
      !saltHex ||
      !expectedHex
    ) {
      return false;
    }
    const computed = deriveIteratedSha256Hex(password, saltHex, iterations);
    return constantTimeEqual(computed, expectedHex);
  }

  // Legacy staticBackend format: "<salt>:<64-hex-sha256>"
  const [salt, expected] = storedHash.split(':');
  if (salt && expected && expected.length === 64) {
    const computed = await sha256HexPortable(`${salt}:${password}`);
    return constantTimeEqual(computed, expected);
  }

  return false;
}
