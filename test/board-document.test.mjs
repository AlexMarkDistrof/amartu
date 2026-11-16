import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import {
  changeDocument,
  documentUrl,
  emptyDocument,
  MAX_DOCUMENT_BLOCKS,
  previewDocument,
  readDocumentState,
  validateDocument,
  writeDocument,
} from '../src/lib/board-document.js';
import { parseBoardFile, serializeBoardFile } from '../src/lib/board-file.js';
import { projectBoardObject } from '../src/lib/structured-board.js';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const block = (n, kind = 'paragraph', text = '', href) => ({
  id: uuid(n),
  kind,
  text,
  ...(href && { href }),
});
const createMap = () => new Y.Map();

function setup(t, blocks = []) {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  const map = doc.getMap('document');
  doc.transact(() => writeDocument(map, { title: 'Документ', blocks }, createMap));
  return { doc, map, run: (action) => doc.transact(() => changeDocument(map, action, createMap)) };
}

function clone(t, source) {
  const { doc } = source;
  const remote = new Y.Doc();
  t.after(() => remote.destroy());
  Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
  return { doc: remote, map: remote.getMap('document') };
}

function exchange(first, second) {
  const a = Y.encodeStateAsUpdate(first.doc);
  const b = Y.encodeStateAsUpdate(second.doc);
  Y.applyUpdate(first.doc, b);
  Y.applyUpdate(second.doc, a);
}

test('accepts only absolute HTTP(S) links with a host and without credentials', () => {
  assert.equal(
    documentUrl('HTTPS://example.org/документы'),
    'https://example.org/%D0%B4%D0%BE%D0%BA%D1%83%D0%BC%D0%B5%D0%BD%D1%82%D1%8B',
  );
  assert.equal(documentUrl('http://example.org:8080/'), 'http://example.org:8080/');
  for (const address of [
    undefined,
    'javascript:',
    'file:///documents/plan',
    '//example.org',
    '/guide',
    'https:///example.org',
    'https://user:pass@example.org',
    'https://example.org\\guide',
    'https://exa\nmple.org',
    'https://example.org/\u202ehide',
    `https://example.org/${'a'.repeat(2048)}`,
  ]) {
    assert.throws(() => documentUrl(address), /http:\/\//);
  }
});

test('validates document quotas and transfers formatted blocks through the existing JSON file', () => {
  const value = validateDocument({
    title: '  План  ',
    blocks: [
      block(1, 'heading', 'Цель'),
      block(2, 'subheading', 'Детали'),
      block(3, 'bullet-list', 'Первый\r\nВторой'),
      block(4, 'numbered-list', 'Раз\nДва'),
      block(5, 'link', 'Справка', 'https://example.org'),
      block(6, 'paragraph', '<текст> & числа', 'https://example.org/ignored'),
    ],
  });
  assert.equal(value.title, 'План');
  assert.equal(value.blocks[2].text, 'Первый\nВторой');
  assert.equal(value.blocks[4].href, 'https://example.org/');
  assert.equal('href' in value.blocks[5], false);
  const object = {
    id: 'doc',
    type: 'document',
    x: 15,
    y: 22,
    width: 400,
    height: 236,
    color: '#fff',
    zIndex: 0,
    document: value,
  };
  assert.deepEqual(parseBoardFile(serializeBoardFile('work', [object])), [object]);
  assert.deepEqual(validateDocument(emptyDocument()), emptyDocument());
  for (const blocks of [
    [value.blocks[0], value.blocks[0]],
    [block(1, 'html', '<example>')],
    [block(1, 'link', 'Адрес', 'file:///readme')],
    [block(1, 'paragraph', 'a'.repeat(1501))],
    [block(1, 'paragraph', 'Раз\0два')],
    [block(1, 'bullet-list', 'a\n'.repeat(25))],
    Array.from({ length: 80 }, (_, n) => block(n, 'paragraph', 'x'.repeat(301))),
    Array.from({ length: 81 }, (_, n) => block(n)),
  ])
    assert.throws(() => validateDocument({ title: value.title, blocks }));
});

test('document previews expose only the first six visible lines and omit link addresses', () => {
  const reference = block(1, 'link', 'Справка', 'https://example.org/private');
  const preview = previewDocument({
    title: 'План',
    blocks: [
      reference,
      block(2, 'numbered-list', 'a\nb\nc\nd\ne\nf'),
      block(3, 'paragraph', 'Скрыто'),
    ],
  });
  assert.equal(preview.more, true);
  assert.deepEqual(
    preview.lines.map(({ text }) => text),
    ['Справка', '1. a', '2. b', '3. c', '4. d', '5. e'],
  );
  assert.equal(JSON.stringify(preview).includes('https://'), false);
  assert.equal(JSON.stringify(preview).includes('Скрыто'), false);
});

test('concurrent independent block edits and insertions converge without resurrecting a deleted block', (t) => {
  const firstBlock = block(1, 'heading', 'Первый');
  const secondBlock = block(2, 'paragraph', 'Второй');
  const thirdBlock = block(3, 'paragraph', 'Третий');
  const first = setup(t, [firstBlock, secondBlock, thirdBlock]);
  const peer = clone(t, first);
  first.run({
    kind: 'update',
    id: firstBlock.id,
    initial: firstBlock,
    block: { ...firstBlock, text: 'Заголовок' },
  });
  first.run({ kind: 'insert', after: firstBlock.id, block: block(4, 'paragraph', 'Вставка') });
  first.run({ kind: 'remove', id: thirdBlock.id });
  peer.doc.transact(() => {
    changeDocument(
      peer.map,
      {
        kind: 'update',
        id: secondBlock.id,
        initial: secondBlock,
        block: { ...secondBlock, text: 'Правка коллеги' },
      },
      createMap,
    );
    changeDocument(
      peer.map,
      {
        kind: 'update',
        id: thirdBlock.id,
        initial: thirdBlock,
        block: { ...thirdBlock, text: 'Правка удалённого блока' },
      },
      createMap,
    );
  });
  exchange(first, peer);
  const parsed = readDocumentState(first.map).document;
  assert.deepEqual(parsed, readDocumentState(peer.map).document);
  assert.deepEqual(
    parsed.blocks.map(({ text }) => text),
    ['Заголовок', 'Вставка', 'Правка коллеги'],
  );
  assert.throws(
    () =>
      first.run({
        kind: 'update',
        id: firstBlock.id,
        initial: firstBlock,
        block: { ...firstBlock, text: 'Устаревший черновик' },
      }),
    /другой участник/,
  );
});

test('remove and insert are reversible, malformed Yjs block data never reaches the projection', (t) => {
  const linked = block(1, 'link', 'Справка', 'https://example.org/');
  const { doc, map, run } = setup(t, [linked]);
  const undo = new Y.UndoManager(map, { captureTimeout: 0 });
  t.after(() => undo.destroy());
  run({ kind: 'remove', id: linked.id });
  assert.deepEqual(readDocumentState(map).document.blocks, []);
  undo.undo();
  assert.deepEqual(readDocumentState(map).document.blocks, [linked]);
  run({ kind: 'insert', after: linked.id, block: block(2, 'heading', 'Вставка') });
  undo.undo();
  assert.deepEqual(readDocumentState(map).document.blocks, [linked]);
  undo.redo();
  assert.equal(readDocumentState(map).document.blocks.length, 2);

  const mapForProjection = createMap();
  writeDocument(mapForProjection, { title: 'План', blocks: [linked] }, createMap);
  doc.getMap('documents').set('doc', mapForProjection);
  mapForProjection
    .get(linked.id)
    .set('content', { kind: 'link', text: 'Справка', href: 'file:///readme' });
  const output = projectBoardObject(
    { id: 'doc', type: 'document', documentPreview: { forged: true } },
    doc,
  );
  assert.equal(output.document, undefined);
  assert.equal(output.documentPreview, undefined);
});

test('concurrent block inserts above the limit defer later data until room is available', (t) => {
  const first = setup(
    t,
    Array.from({ length: MAX_DOCUMENT_BLOCKS - 1 }, (_, n) => block(n)),
  );
  const peer = clone(t, first);
  first.run({ kind: 'insert', block: block(100, 'paragraph', 'Первая вставка') });
  changeDocument(
    peer.map,
    { kind: 'insert', block: block(101, 'paragraph', 'Вторая вставка') },
    createMap,
  );
  exchange(first, peer);
  const state = readDocumentState(first.map);
  assert.deepEqual(state.document, readDocumentState(peer.map).document);
  assert.equal(state.pending, 1);
  assert.equal(state.document.blocks.at(-1).text, 'Первая вставка');
  first.run({ kind: 'remove', id: uuid(0) });
  assert.equal(readDocumentState(first.map).pending, 0);
  assert.equal(readDocumentState(first.map).document.blocks.at(-1).text, 'Вторая вставка');
});
