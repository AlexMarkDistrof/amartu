import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBoardFile, serializeBoardFile } from '../src/lib/board-file.js';

const object = {
  id: 'note',
  type: 'shape',
  x: 1,
  y: 2,
  width: 100,
  height: 100,
  zIndex: 0,
  color: '#fff',
  text: 'Привет',
};
const file = (objects) => JSON.stringify({ format: 'amartu', version: 1, objects });

test('экспорт и импорт сохраняют legacy shape и стили пера', () => {
  const pen = {
    ...object,
    id: 'pen',
    type: 'pen',
    points: [0, 0, 20, 20],
    opacity: 0.3,
    strokeWidth: 8,
  };
  assert.deepEqual(parseBoardFile(serializeBoardFile('demo', [object, pen])), [object, pen]);
});

test('импорт отклоняет неверную версию, размеры, типы и повторяющиеся ID', () => {
  assert.throws(() => parseBoardFile('{"version":2}'));
  assert.throws(() => parseBoardFile(file([{ ...object, width: -1 }])));
  assert.throws(() => parseBoardFile(file([{ ...object, type: 'unknown' }])));
  assert.throws(() => parseBoardFile(file([object, object])));
  assert.throws(() => parseBoardFile(file([{ ...object, type: 'pen', points: [0, 1, 2] }])));
});

test('экспорт и импорт сохраняют отметку задачи и фигуру развилки', () => {
  const items = [
    { ...object, id: 'task', type: 'checkbox', checked: true },
    { ...object, id: 'decision', type: 'diamond', text: 'Готово?' },
  ];
  assert.deepEqual(parseBoardFile(serializeBoardFile('demo', items)), items);
  assert.throws(() => parseBoardFile(file([{ ...items[0], checked: 'yes' }])));
});
