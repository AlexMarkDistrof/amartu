import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hashPassword,
  isValidPassword,
  normalizeEmail,
  parseCookies,
  verifyPassword,
} from '../server/auth.mjs';

test('пароль хешируется с солью и проверяется без хранения исходного значения', async () => {
  const { salt, hash } = await hashPassword('a-secure-password');
  assert.equal(await verifyPassword('a-secure-password', salt, hash), true);
  assert.equal(await verifyPassword('incorrect-password', salt, hash), false);
});

test('авторизация нормализует email и отбрасывает короткие пароли', () => {
  assert.equal(normalizeEmail('  USER@Example.RU '), 'user@example.ru');
  assert.equal(isValidPassword('short'), false);
  assert.equal(isValidPassword('long-enough-password'), true);
  assert.deepEqual(parseCookies('one=1; two=hello%20world'), { one: '1', two: 'hello world' });
});

test('повреждённые cookies и пароль неверного типа обрабатываются без исключения', async () => {
  assert.deepEqual(parseCookies('broken; bad=%ZZ; valid=ok'), { valid: 'ok' });
  assert.equal(await verifyPassword({ password: 'value' }, 'salt', 'hash'), false);
});
