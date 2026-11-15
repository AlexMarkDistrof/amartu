import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cardsByColumn,
  changeKanban,
  createKanban,
  projectKanban,
  validateKanban,
  writeKanbanRecord,
} from '../src/lib/kanban.js';
import { parseBoardFile, serializeBoardFile } from '../src/lib/board-file.js';
import { Y } from '../server/yjs.mjs';

test('перенос задачи меняет статус и позицию, включая вставку перед карточкой', () => {
  const kanban = createKanban(true);
  const [first, active] = kanban.columns;
  const [moving] = cardsByColumn(kanban).get(first.id);
  const [before] = cardsByColumn(kanban).get(active.id);
  const updated = changeKanban(kanban, {
    type: 'moveCard',
    id: moving.id,
    columnId: active.id,
    beforeId: before.id,
  });
  assert.deepEqual(
    cardsByColumn(updated)
      .get(active.id)
      .map(({ id }) => id)
      .slice(0, 2),
    [moving.id, before.id],
  );
  assert.equal(cardsByColumn(updated).get(active.id).length, 3);
  assert.equal(updated.columns[1].limit, 2);
  assert.throws(() => changeKanban(updated, { type: 'deleteColumn', id: active.id }));
  const reordered = changeKanban(updated, { type: 'orderColumn', id: active.id, delta: -1 });
  assert.equal(reordered.columns[0].id, active.id);
});

test('JSON Канбана пропускает только поля схемы и проверяет ссылки и лимиты', () => {
  const object = {
    id: 'kanban',
    type: 'kanban',
    color: '#fff',
    x: 0,
    y: 0,
    width: 400,
    height: 200,
    zIndex: 0,
  };
  const data = createKanban(true);
  const withMetadata = {
    ...data,
    cards: [{ ...data.cards[0], internal: 'skip' }, ...data.cards.slice(1)],
  };
  assert.deepEqual(
    parseBoardFile(serializeBoardFile('demo', [{ ...object, kanban: withMetadata }]))[0].kanban,
    validateKanban(data),
  );
  assert.throws(() =>
    validateKanban({ ...data, cards: [{ ...data.cards[0], columnId: 'other' }] }),
  );
  assert.throws(() => validateKanban({ ...data, columns: [{ ...data.columns[0], limit: -1 }] }));
  assert.throws(() =>
    validateKanban({ ...data, cards: [{ ...data.cards[0], title: 'a'.repeat(161) }] }),
  );
  assert.throws(() => validateKanban({ ...data, cards: [...data.cards, data.cards[0]] }));
});

test('параллельное перемещение и переименование одной карточки в Yjs объединяются', () => {
  const one = new Y.Doc();
  const two = new Y.Doc();
  try {
    const data = createKanban(true);
    const map = new Y.Map();
    one.getMap('kanbans').set('board', map);
    for (const [kind, items] of [
      ['column', data.columns],
      ['card', data.cards],
    ]) {
      for (const item of items) {
        const record = new Y.Map();
        map.set(`${kind}:${item.id}`, record);
        writeKanbanRecord(record, item);
      }
    }
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    const task = data.cards[0];
    const columnId = data.columns[2].id;
    writeKanbanRecord(map.get(`card:${task.id}`), { ...task, columnId }, task);
    writeKanbanRecord(
      two.getMap('kanbans').get('board').get(`card:${task.id}`),
      { ...task, title: 'Уточнённая задача' },
      task,
    );
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    const observed = [one, two].map(
      (doc) => projectKanban({ type: 'kanban', id: 'board' }, doc.getMap('kanbans')).kanban,
    );
    assert.deepEqual(observed[0], observed[1]);
    assert.deepEqual(
      observed[0].cards.find(({ id }) => id === task.id),
      { ...task, columnId, title: 'Уточнённая задача' },
    );
  } finally {
    one.destroy();
    two.destroy();
  }
});
