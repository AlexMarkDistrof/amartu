import assert from 'node:assert/strict';
import test from 'node:test';
import { frameContents } from '../src/lib/frames.js';
import { serializeBoardFile, parseBoardFile } from '../src/lib/board-file.js';

test('фрейм захватывает полностью вложенные объекты и учитывает блокировку', () => {
  const frame = {
    id: 'frame',
    type: 'frame',
    x: 0,
    y: 0,
    width: 500,
    height: 400,
    color: '#fff',
    zIndex: 0,
  };
  const inside = { ...frame, id: 'note', type: 'sticky', x: 10, y: 10, width: 100, height: 100 };
  const outside = { ...inside, id: 'outside', x: 490 };
  const locked = { ...inside, id: 'locked', isLocked: true };
  assert.deepEqual(
    frameContents(frame, [frame, inside, outside, locked]).map((object) => object.id),
    ['note'],
  );
  assert.deepEqual(parseBoardFile(serializeBoardFile('demo', [frame, inside])), [frame, inside]);
});
