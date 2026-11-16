import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { validateBoardObject } from '../src/lib/board-file.js';
import {
  groupSelection,
  layerChanges,
  remapGroupIds,
  OBJECT_GROUPS_KEY,
  OBJECT_LAYERS_KEY,
} from '../src/lib/board-groups.js';
import { createBoardObjectStore } from '../src/lib/board-object-store.js';

const group = 'edab8a39-5539-406b-bac9-ddd5518b88c3';
const object = (id, zIndex, type = 'rect') => ({
  id,
  type,
  zIndex,
  x: 10,
  y: 20,
  width: 60,
  height: 50,
  color: '#ff0000',
});

test('groups have validated identifiers and are remapped when transferred', () => {
  const a = { ...object('a', 0), groupId: group };
  const b = { ...object('b', 1), groupId: group };
  assert.deepEqual(groupSelection(['a'], [a, b, object('c', 2)]), ['a', 'b']);
  assert.equal(validateBoardObject({ ...a, groupId: group.toUpperCase() }).groupId, group);
  assert.throws(() => validateBoardObject({ ...a, groupId: 'https://example.test' }));
  assert.deepEqual([...remapGroupIds([a, b], () => 'fresh')], [[group, 'fresh']]);
  assert.equal(remapGroupIds([a], () => 'fresh').size, 0);
});

test('layer changes preserve the order of selected objects and keep frame ranks separate', () => {
  const objects = [
    object('frame1', 0, 'frame'),
    object('frame2', 3, 'frame'),
    object('a', 0),
    object('b', 2),
    object('c', 4),
    object('d', 6),
  ];
  assert.deepEqual(Object.fromEntries(layerChanges(objects, ['a', 'b'], 'forward')), {
    c: 0,
    a: 2,
    b: 4,
  });
  assert.deepEqual(Object.fromEntries(layerChanges(objects, ['frame1', 'b'], 'front')), {
    frame2: 0,
    frame1: 3,
    c: 2,
    d: 4,
    b: 6,
  });
  const tied = [object('first', 0), object('second', 0), object('third', 0)];
  assert.deepEqual(Object.fromEntries(layerChanges(tied, ['first'], 'front')), {
    third: 1,
    first: 2,
  });
});

test('a peer moving an object does not erase concurrent grouping', (t) => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  t.after(() => {
    a.destroy();
    b.destroy();
  });
  a.getMap('objects').set('target', object('target', 0));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a), 'remote');
  const store = createBoardObjectStore(a);
  const groups = a.getMap(OBJECT_GROUPS_KEY);
  const layers = a.getMap(OBJECT_LAYERS_KEY);
  const undo = new Y.UndoManager([groups, layers]);
  a.transact(() => {
    groups.set('target', group);
    layers.set('target', 12);
  });
  b.getMap('objects').set('target', { ...object('target', 0), x: 100 });
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b), 'remote');
  assert.equal(store.getObject('target').groupId, group);
  assert.equal(store.getObject('target').x, 100);
  assert.equal(store.getObject('target').zIndex, 12);
  undo.undo();
  assert.equal(store.getObject('target').groupId, undefined);
  assert.equal(store.getObject('target').x, 100);
  assert.equal(store.getObject('target').zIndex, 0);
  undo.destroy();
});
