import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimiter } from '../server/rate-limit.mjs';

test('лимит ограничивает IP, обновляется после окна и ограничивает память', () => {
  const allow = createRateLimiter({ limit: 2, windowMs: 1000, maxEntries: 1 });
  assert.equal(allow('a', 0), true);
  assert.equal(allow('a', 1), true);
  assert.equal(allow('a', 2), false);
  assert.equal(allow('b', 3), false);
  assert.equal(allow('b', 1001), true);
});
