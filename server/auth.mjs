import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import './env.mjs';

const scrypt = promisify(scryptCallback);

export const SESSION_COOKIE = 'amartu_session';

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 320;
}

export function isValidPassword(value) {
  return typeof value === 'string' && value.length >= 10 && value.length <= 256;
}

export async function hashPassword(password, salt = randomBytes(16).toString('base64url')) {
  const hash = await scrypt(password, salt, 64);
  return { salt, hash: Buffer.from(hash).toString('base64url') };
}

export async function verifyPassword(password, salt, expectedHash) {
  if (typeof password !== 'string' || password.length > 256) return false;
  const { hash } = await hashPassword(password, salt);
  const actual = Buffer.from(hash);
  const expected = Buffer.from(expectedHash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('base64url');
}

export function parseCookies(header = '') {
  const cookies = Object.create(null);
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    try {
      cookies[key] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      // #ENG Ignore malformed cookies and continue reading valid values.
      // #RU Пропускаем повреждённые cookies и продолжаем чтение корректных значений.
    }
  }
  return { ...cookies };
}

export function sessionCookie(token, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clearSessionCookie() {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
