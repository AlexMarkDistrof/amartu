import assert from 'node:assert/strict';
import test from 'node:test';
import { connectorPoints } from '../src/lib/connectors.js';

test('привязанная стрелка следует за границами перемещённого объекта', () => {
  const left = { id: 'left', x: 0, y: 0, width: 100, height: 100, type: 'rect' };
  const right = { ...left, id: 'right', x: 300 };
  const objects = new Map([
    [left.id, left],
    [right.id, right],
  ]);
  const arrow = {
    x: 0,
    y: 0,
    points: [0, 50, 300, 50],
    startObjectId: left.id,
    endObjectId: right.id,
  };
  assert.deepEqual(connectorPoints(arrow, objects), [100, 50, 300, 50]);
  objects.set(right.id, { ...right, x: 400 });
  assert.deepEqual(connectorPoints(arrow, objects), [100, 50, 400, 50]);
  objects.delete(right.id);
  assert.deepEqual(connectorPoints(arrow, objects), [100, 50, 300, 50]);
});

test('старые непривязанные стрелки сохраняют координаты', () => {
  assert.deepEqual(
    connectorPoints({ x: 10, y: 20, points: [0, 0, 50, 60] }, new Map()),
    [0, 0, 50, 60],
  );
});

test('стрелка подходит к наклонной стороне ромба', () => {
  const decision = { id: 'decision', x: 0, y: 0, width: 100, height: 100, type: 'diamond' };
  const arrow = { x: 0, y: 0, points: [50, 50, 150, 150], startObjectId: decision.id };
  assert.deepEqual(connectorPoints(arrow, new Map([[decision.id, decision]])), [75, 75, 150, 150]);
});
