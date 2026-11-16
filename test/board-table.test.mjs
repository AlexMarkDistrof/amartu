import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import {
  changeTableCell,
  changeTableStructure,
  emptyTable,
  MAX_TABLE_ROWS,
  readTable,
  tableLayout,
  validateTable,
  writeTable,
} from '../src/lib/board-table.js';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const insert = (axis, target, side, n) => ({ kind: 'insert', axis, target, side, id: uuid(n) });
const remove = (axis, target) => ({ kind: 'remove', axis, target });
const sort = (column, direction, keepHeader = false) => ({
  kind: 'sort',
  column,
  direction,
  keepHeader,
});

function setup(t, rows) {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  const map = doc.getMap('table');
  writeTable(map, { title: 'Таблица', rows });
  return { doc, map };
}

function clone(t, doc) {
  const peer = new Y.Doc();
  t.after(() => peer.destroy());
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
  return { doc: peer, map: peer.getMap('table') };
}

function exchange(first, second) {
  const a = Y.encodeStateAsUpdate(first);
  const b = Y.encodeStateAsUpdate(second);
  Y.applyUpdate(first, b);
  Y.applyUpdate(second, a);
}

test('empty table is valid and adds, removes, and undoes axes without rewriting cells', (t) => {
  const initial = emptyTable();
  assert.deepEqual(validateTable(initial).rows, [
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
  ]);
  const { doc, map } = setup(t, [
    ['A', 'B'],
    ['C', 'D'],
  ]);
  const undo = new Y.UndoManager(map, { captureTimeout: 0 });
  t.after(() => undo.destroy());
  const change = (action) => doc.transact(() => changeTableStructure(map, action));
  change(insert('row', 'r1', 'before', 1));
  const columnId = `c${uuid(2).slice(1)}`;
  change({ ...insert('column', 'c0', 'after', 2), id: columnId });
  changeTableCell(map, uuid(1), columnId, '', 'Новая');
  changeTableCell(map, 'r0', columnId, '', 'Исходная строка');
  assert.equal(map.get(`cell:r0:${columnId}`), 'Исходная строка');
  changeTableCell(map, 'r0', columnId, 'Исходная строка', '');
  assert.deepEqual(readTable(map).rows, [
    ['A', '', 'B'],
    ['', 'Новая', ''],
    ['C', '', 'D'],
  ]);
  change(remove('row', 'r0'));
  change(remove('column', columnId));
  assert.equal(map.has(`cell:${uuid(1)}:${columnId}`), false);
  assert.deepEqual(readTable(map).rows, [
    ['', ''],
    ['C', 'D'],
  ]);
  undo.undo();
  assert.deepEqual(readTable(map).rows, [
    ['', 'Новая', ''],
    ['C', '', 'D'],
  ]);
  undo.undo();
  assert.deepEqual(readTable(map).rows, [
    ['A', '', 'B'],
    ['', 'Новая', ''],
    ['C', '', 'D'],
  ]);
  undo.redo();
  assert.deepEqual(readTable(map).rows, [
    ['', 'Новая', ''],
    ['C', '', 'D'],
  ]);
});

test('column sorting is stable and numeric where possible, with empty values last and an optional header', (t) => {
  const { map } = setup(t, [
    ['Цена', 'Название'],
    ['1,20', 'А'],
    ['1.10', 'Б'],
    [' ', 'Пусто'],
    ['-7', 'В'],
    ['1,2', 'Г'],
    ['заказ 10', 'Д'],
    ['заказ 2', 'Е'],
  ]);
  changeTableStructure(map, sort('c0', 'ascending', true));
  assert.deepEqual(
    readTable(map).rows.map(([value]) => value),
    ['Цена', '-7', '1.10', '1,20', '1,2', 'заказ 2', 'заказ 10', ' '],
  );
  assert.deepEqual(
    readTable(map)
      .rows.slice(3, 5)
      .map((row) => row[1]),
    ['А', 'Г'],
  );
  changeTableStructure(map, sort('c0', 'descending', true));
  assert.deepEqual(
    readTable(map).rows.map(([value]) => value),
    ['Цена', 'заказ 10', 'заказ 2', '1,20', '1,2', '1.10', '-7', ' '],
  );
});

test('concurrent sorting and insertion preserve edits at the original logical addresses', (t) => {
  const first = setup(t, [
    ['Имя', 'Сумма', 'Проверка'],
    ['Лена', '9', ''],
    ['Олег', '2', ''],
  ]);
  const second = clone(t, first.doc);
  changeTableStructure(first.map, sort('c1', 'ascending', true));
  changeTableStructure(first.map, insert('column', 'c0', 'after', 10));
  changeTableCell(second.map, 'r1', 'c2', '', 'Готово');
  changeTableStructure(second.map, insert('row', 'r1', 'after', 20));
  changeTableCell(second.map, uuid(20), 'c0', '', 'Вера');
  exchange(first.doc, second.doc);

  const lines = readTable(first.map).rows;
  assert.deepEqual(lines, readTable(second.map).rows);
  assert.deepEqual(
    lines.find(([name]) => name === 'Лена'),
    ['Лена', '', '9', 'Готово'],
  );
  assert.deepEqual(
    lines.find(([name]) => name === 'Вера'),
    ['Вера', '', '', ''],
  );
  assert.throws(
    () => changeTableCell(first.map, 'r1', 'c2', '', 'Потерянная правка'),
    /другой участник/,
  );
  changeTableStructure(first.map, remove('column', 'c2'));
  assert.throws(() => changeTableCell(first.map, 'r1', 'c2', 'Готово', 'Изменение'), /недоступны/);
});

test('concurrent insert overflow converges and keeps queued data until space is freed', (t) => {
  const first = setup(
    t,
    Array.from({ length: MAX_TABLE_ROWS - 1 }, () => ['']),
  );
  const second = clone(t, first.doc);
  changeTableStructure(first.map, insert('row', 'r0', 'before', 1));
  changeTableStructure(second.map, insert('row', 'r0', 'before', 2));
  changeTableCell(second.map, uuid(2), 'c0', '', 'Сохранённая строка');
  exchange(first.doc, second.doc);
  assert.deepEqual(tableLayout(first.map), tableLayout(second.map));
  assert.equal(tableLayout(first.map).overflow.row, 1);
  assert.equal(readTable(first.map).rows.length, MAX_TABLE_ROWS);
  assert.throws(
    () => changeTableStructure(first.map, insert('row', 'r0', 'after', 3)),
    /освободите место/i,
  );
  assert.equal(JSON.stringify(readTable(first.map)).includes('Сохранённая строка'), false);
  changeTableStructure(first.map, remove('row', 'r1'));
  assert.equal(tableLayout(first.map).overflow.row, 0);
  assert.deepEqual(readTable(first.map).rows[1], ['Сохранённая строка']);
  assert.throws(
    () => changeTableStructure(first.map, insert('row', 'r0', 'after', 3)),
    /200 строк/,
  );
});

test('last axis and cell quotas are enforced, including a fallback after concurrent removals', (t) => {
  const wide = setup(
    t,
    Array.from({ length: 128 }, () => Array(32).fill('')),
  );
  assert.throws(
    () => changeTableStructure(wide.map, insert('row', 'r0', 'after', 1)),
    /4096 ячеек/,
  );
  assert.throws(
    () => changeTableStructure(wide.map, insert('column', 'c0', 'after', 2)),
    /32 столбцов/,
  );
  const first = setup(t, [['Скрыто'], ['Тоже скрыто']]);
  const second = clone(t, first.doc);
  assert.throws(
    () => changeTableStructure(first.map, remove('column', 'c0')),
    /хотя бы одна строка/,
  );
  changeTableStructure(first.map, remove('row', 'r0'));
  changeTableStructure(second.map, remove('row', 'r1'));
  exchange(first.doc, second.doc);
  assert.deepEqual(readTable(first.map).rows, [['']]);
  changeTableCell(first.map, 'r0', 'c0', '', 'Новый текст');
  assert.equal(tableLayout(first.map).row[0].fallback, false);
  assert.deepEqual(readTable(first.map).rows, [['Новый текст']]);
});
