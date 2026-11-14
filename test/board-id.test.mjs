import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_BOARD_ID, resolveBoardId } from '../src/lib/board-id.js';

test('использует ID доски из URL', () => {
  assert.equal(resolveBoardId('?board=design-retro', 'fallback'), 'design-retro');
});

test('отклоняет небезопасный ID и использует fallback', () => {
  assert.equal(resolveBoardId('?board=../private-board', 'fallback'), 'fallback');
  assert.equal(resolveBoardId('?board=', 'not valid!'), DEFAULT_BOARD_ID);
});
