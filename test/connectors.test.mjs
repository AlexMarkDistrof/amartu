import assert from 'node:assert/strict';
import test from 'node:test';
import { connectorGeometry, connectorPoints } from '../src/lib/connectors.js';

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

test('привязка учитывает наклонную сторону треугольника', () => {
  const triangle = { id: 'node', x: 0, y: 0, width: 120, height: 120, type: 'triangle' };
  const arrow = { x: 0, y: 0, points: [60, 60, 180, -60], startObjectId: triangle.id };
  assert.deepEqual(connectorPoints(arrow, new Map([[triangle.id, triangle]])), [80, 40, 180, -60]);
});

test('привязка учитывает скругление угла фигуры', () => {
  const shape = { id: 'node', x: 0, y: 0, width: 100, height: 100, cornerRadius: 20, type: 'rect' };
  const arrow = { x: 0, y: 0, points: [50, 50, 150, 150], startObjectId: shape.id };
  const [x, y] = connectorPoints(arrow, new Map([[shape.id, shape]]));
  assert.ok(Math.abs(x - (80 + 20 / Math.SQRT2)) < 1e-9);
  assert.equal(x, y);
});

test('угловая связь и её подпись перестраиваются при перемещении конца', () => {
  const node = { id: 'node', x: 180, y: 100, width: 40, height: 40, type: 'rect' };
  const objects = new Map([[node.id, node]]);
  const arrow = {
    x: 0,
    y: 0,
    points: [0, 0, 200, 100],
    endObjectId: node.id,
    connectorRoute: 'elbow',
  };
  const first = connectorGeometry(arrow, objects);
  assert.deepEqual(first.points, [0, 0, 90, 0, 90, 108, 180, 108]);
  assert.deepEqual(first.label, { x: 90, y: 54 });
  objects.set(node.id, { ...node, y: -20 });
  assert.deepEqual(connectorGeometry(arrow, objects), {
    points: [0, 0, 180, 0],
    label: { x: 90, y: 0 },
  });
});
