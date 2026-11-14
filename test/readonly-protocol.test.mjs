import assert from 'node:assert/strict';
import test from 'node:test';
import * as encoding from 'lib0/encoding';
import { isReadOnlyMessage } from '../server/readonly-protocol.mjs';

const message = (...values) => {
  const encoder = encoding.createEncoder();
  values.forEach((value) => encoding.writeVarUint(encoder, value));
  return encoding.toUint8Array(encoder);
};

test('viewer может запрашивать состояние и awareness, но не отправлять Yjs updates', () => {
  assert.equal(isReadOnlyMessage(message(0, 0)), true);
  assert.equal(isReadOnlyMessage(message(1)), true);
  assert.equal(isReadOnlyMessage(message(0, 1)), false);
  assert.equal(isReadOnlyMessage(message(0, 2)), false);
  assert.equal(isReadOnlyMessage(message(99)), false);
  assert.equal(isReadOnlyMessage(new Uint8Array()), false);
});
