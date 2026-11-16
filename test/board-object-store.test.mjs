import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { writeDocument } from '../src/lib/board-document.js';
import { createBoardObjectStore } from '../src/lib/board-object-store.js';

const blockId = '00000000-0000-4000-8000-000000000001';
const content = (text) => ({ kind: 'paragraph', text });

function addDocument(doc, id, zIndex) {
  const map = new Y.Map();
  doc.getMap('documents').set(id, map);
  writeDocument(
    map,
    { title: 'Документ', blocks: [{ id: blockId, ...content(id) }] },
    () => new Y.Map(),
  );
  doc.getMap('objects').set(id, { id, type: 'document', zIndex });
  return map;
}

test('board snapshot publishes once per transaction and reuses unmodified projections', (t) => {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  doc.transact(() => {
    addDocument(doc, 'kept', 1);
    addDocument(doc, 'changed', 2);
  });
  const store = createBoardObjectStore(doc);
  const [kept, before] = store.getSnapshot();
  const updates = [];
  const unsubscribe = store.subscribe(() => updates.push(store.getSnapshot()));

  doc.transact(() => {
    doc.getMap('objects').set('changed', { ...doc.getMap('objects').get('changed'), zIndex: 0 });
    doc.getMap('documents').get('changed').get(blockId).set('content', content('Новая правка'));
  });
  assert.equal(updates.length, 1);
  assert.strictEqual(store.getSnapshot(), updates[0]);
  const [after, stillKept] = updates[0];
  assert.strictEqual(stillKept, kept);
  assert.notStrictEqual(before, after);
  assert.equal(after.zIndex, 0);
  assert.equal(after.document.blocks[0].text, 'Новая правка');
  assert.equal(before.document.blocks[0].text, 'changed');
  assert.strictEqual(store.getObject('kept'), kept);

  unsubscribe();
  doc.transact(() => addDocument(doc, 'new', 5));
  assert.ok(store.getObject('new'));
  assert.equal(updates.length, 1);
});

test('remote document deletion, invalid content and replacement cannot leave stale projections', (t) => {
  const local = new Y.Doc();
  const remote = new Y.Doc();
  t.after(() => {
    local.destroy();
    remote.destroy();
  });
  remote.transact(() => addDocument(remote, 'doc', 0));
  const store = createBoardObjectStore(local);
  const apply = () => Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
  apply();
  assert.ok(store.getObject('doc').document);

  remote.getMap('documents').get('doc').get(blockId).set('content', {
    kind: 'link',
    text: 'Ссылка',
    href: 'javascript:',
  });
  apply();
  assert.equal(store.getObject('doc').document, undefined);

  remote.transact(() => {
    remote.getMap('objects').delete('doc');
    remote.getMap('documents').delete('doc');
  });
  apply();
  assert.deepEqual(store.getSnapshot(), []);
  assert.equal(store.getObject('doc'), undefined);

  remote.transact(() => {
    addDocument(remote, 'doc', 0).get(blockId).set('content', content('Новый документ'));
  });
  apply();
  assert.equal(store.getObject('doc').document.blocks[0].text, 'Новый документ');
});
