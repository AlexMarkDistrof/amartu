import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';

const createSticky = (id = 'note-1') => ({
  id,
  type: 'sticky',
  x: 10,
  y: 20,
  width: 150,
  height: 150,
  color: '#fef08a',
  zIndex: 0,
});

test('Yjs распространяет объект холста в другой документ', () => {
  const source = new Y.Doc();
  const target = new Y.Doc();
  const sourceObjects = source.getMap('objects');

  sourceObjects.set('note-1', createSticky());
  Y.applyUpdate(target, Y.encodeStateAsUpdate(source));

  assert.deepEqual(target.getMap('objects').get('note-1'), createSticky());
});

test('UndoManager отменяет и повторяет изменение объекта холста', () => {
  const doc = new Y.Doc();
  const objects = doc.getMap('objects');
  const undoManager = new Y.UndoManager(objects);

  objects.set('note-1', createSticky());
  assert.equal(objects.has('note-1'), true);

  undoManager.undo();
  assert.equal(objects.has('note-1'), false);

  undoManager.redo();
  assert.deepEqual(objects.get('note-1'), createSticky());
});
