import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseBoardFile,
  parseBoardFileContent,
  serializeBoardFile,
} from '../src/lib/board-file.js';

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

test('JSON carries only referenced raster attachments with allowed identifiers and types', () => {
  const imageId = '12345678-abcd-4444-afed-0123456789bc';
  const image = { ...object, type: 'image', imageId };
  const raster = { type: 'image/png', data: 'AQID' };
  const images = { [imageId]: raster };
  const text = serializeBoardFile('demo', [image], images);
  assert.deepEqual(parseBoardFileContent(text), { objects: [image], images });
  assert.throws(() =>
    parseBoardFile(file([{ ...image, imageId: 'https://example.test/picture.png' }])),
  );
  assert.throws(() => serializeBoardFile('demo', [object], images));
  for (const asset of [
    { ...raster, type: 'image/svg+xml' },
    { ...raster, data: '%%%=' },
  ]) {
    assert.throws(() => serializeBoardFile('demo', [image], { [imageId]: asset }));
  }
});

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

test('экспорт включает только поля публичного формата файла', () => {
  const saved = serializeBoardFile('demo', [{ ...object, internalMetadata: { owner: 'test' } }]);
  assert.deepEqual(JSON.parse(saved).objects, [object]);
});

test('JSON переносит оформление связи и скругление, проверяя допустимые значения', () => {
  const arrow = {
    ...object,
    id: 'link',
    type: 'arrow',
    points: [0, 0, 60, 80],
    strokeWidth: 5,
    connectorRoute: 'elbow',
    connectorStyle: 'dashed',
    connectorEnd: 'none',
    connectorLabel: 'Передать задачу',
  };
  const rectangle = { ...object, cornerRadius: 16 };
  assert.deepEqual(parseBoardFile(serializeBoardFile('demo', [arrow, rectangle])), [
    arrow,
    rectangle,
  ]);
  assert.throws(() => parseBoardFile(file([{ ...arrow, connectorRoute: 'unknown' }])));
  assert.throws(() => parseBoardFile(file([{ ...arrow, connectorStyle: {} }])));
  assert.throws(() => parseBoardFile(file([{ ...arrow, connectorEnd: 'unknown' }])));
  assert.throws(() => parseBoardFile(file([{ ...arrow, connectorLabel: 'x'.repeat(121) }])));
  assert.throws(() => parseBoardFile(file([{ ...rectangle, cornerRadius: 33 }])));
});

test('JSON переносит целую карту, включая свёрнутые ветви, и отбрасывает посторонние поля узлов', () => {
  const root = {
    id: 'root',
    parentId: null,
    text: 'План',
    order: 0,
    collapsed: true,
    style: 'round',
  };
  const branch = { ...root, id: 'branch', parentId: 'root', text: 'Первый шаг' };
  const map = { ...object, type: 'mindmap', mindMapNodes: [root, branch] };
  const withMetadata = { ...map, mindMapNodes: [root, { ...branch, internal: 'skip' }] };
  assert.deepEqual(JSON.parse(serializeBoardFile('demo', [withMetadata])).objects, [map]);
  assert.throws(() =>
    parseBoardFile(file([{ ...map, mindMapNodes: [root, { ...branch, parentId: 'branch' }] }])),
  );
});
