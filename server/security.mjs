import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_BYTES = 32;
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024;

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('base64url');
}

export function hashPassword(password) {
  assertPassword(password);
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, SCRYPT_KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAX_MEMORY,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || typeof encoded !== 'string' || password.length > 200) return false;
  const [scheme, nValue, rValue, pValue, saltValue, hashValue, extra] = encoded.split('$');
  if (scheme !== 'scrypt' || extra !== undefined) return false;
  const n = Number.parseInt(nValue, 10);
  const r = Number.parseInt(rValue, 10);
  const p = Number.parseInt(pValue, 10);
  // Accept only known work factors. Changing these constants requires a
  // way to verify and migrate existing hashes on successful login.
  if (n !== SCRYPT_N || r !== SCRYPT_R || p !== SCRYPT_P) return false;
  try {
    const expected = Buffer.from(hashValue, 'base64url');
    const actual = scryptSync(password, Buffer.from(saltValue, 'base64url'), expected.length, {
      N: n,
      r,
      p,
      maxmem: SCRYPT_MAX_MEMORY,
    });
    return expected.length > 0 && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function assertPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) {
    throw new TypeError('Password must be between 12 and 200 characters.');
  }
  return password;
}

export function normalizeUsername(value) {
  if (typeof value !== 'string') throw new TypeError('Username is required.');
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) {
    throw new TypeError('Username must be 3–40 characters using letters, numbers, dots, dashes, or underscores.');
  }
  return username;
}

export function normalizeDisplayName(value) {
  if (typeof value !== 'string') throw new TypeError('Display name is required.');
  const displayName = value.trim();
  if (!displayName || displayName.length > 80 || /[\p{Cc}\u2028\u2029]/u.test(displayName)) {
    throw new TypeError('Display name must be 1–80 characters on one line.');
  }
  return displayName;
}

export function normalizePasskeyLabel(value) {
  if (value === undefined || value === null || value === '') return 'Passkey';
  if (typeof value !== 'string') throw new TypeError('Passkey name must be text.');
  const label = value.trim();
  if (!label || label.length > 60 || /[\p{Cc}\u2028\u2029]/u.test(label)) {
    throw new TypeError('Passkey name must be 1–60 characters on one line.');
  }
  return label;
}

export function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  // timingSafeEqual requires matching byte lengths, including for UTF-8.
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (!key || Object.hasOwn(cookies, key)) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

export function cookie(name, value, { path, maxAge, httpOnly = true, secure = true } = {}) {
  const segments = [`${name}=${encodeURIComponent(value)}`, `Path=${path || '/'}`, 'SameSite=Strict'];
  if (httpOnly) segments.push('HttpOnly');
  if (secure) segments.push('Secure');
  if (Number.isInteger(maxAge)) {
    segments.push(`Max-Age=${maxAge}`);
    if (maxAge === 0) segments.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  return segments.join('; ');
}
