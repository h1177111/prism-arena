import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'prism_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const SESSION_SECRET =
  process.env.PRISM_SESSION_SECRET ||
  createHash('sha256').update(`prism-arena-local-secret-${process.cwd()}`).digest('hex');

const USERNAME_RE = /^[a-zA-Z0-9_-]{3,20}$/;

export function validateUsername(username: unknown): string | null {
  if (typeof username !== 'string') return null;
  const trimmed = username.trim();
  return USERNAME_RE.test(trimmed) ? trimmed : null;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string') return null;
  if (password.length < 6 || password.length > 128) return null;
  return password;
}

export function sanitizeDisplayName(name: unknown, fallback: string): string {
  if (typeof name !== 'string') return fallback;
  const clean = name.trim().replace(/[^\w\s.-]/g, '').slice(0, 20);
  return clean.length >= 2 ? clean : fallback;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const derived = scryptSync(password, salt, 64);
    const expected = Buffer.from(hexKey, 'hex');
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashSessionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function signSessionToken(rawToken: string): string {
  const sig = createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
  return `${rawToken}.${sig}`;
}

export function verifySignedSessionCookie(cookieValue: string | undefined): string | null {
  if (!cookieValue || typeof cookieValue !== 'string') return null;
  const dotIdx = cookieValue.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const rawToken = cookieValue.slice(0, dotIdx);
  const sigHex = cookieValue.slice(dotIdx + 1);
  if (rawToken.length < 16 || sigHex.length !== 64) return null;
  try {
    const expected = createHmac('sha256', SESSION_SECRET).update(rawToken).digest();
    const actual = Buffer.from(sigHex, 'hex');
    if (actual.length !== expected.length) return null;
    return timingSafeEqual(actual, expected) ? rawToken : null;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildSessionCookieHeader(rawToken: string, maxAgeSec = Math.floor(SESSION_TTL_MS / 1000)): string {
  const signed = encodeURIComponent(signSessionToken(rawToken));
  return `${SESSION_COOKIE_NAME}=${signed}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`;
}

export function buildClearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}
