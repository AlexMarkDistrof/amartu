export const TABLES_KEY = 'tables';
export const MAX_TABLE_ROWS = 200;
export const MAX_TABLE_COLUMNS = 32;
export const MAX_TABLE_CELLS = 4096;
export const MAX_CELL_LENGTH = 512;
const MAX_TABLE_TEXT = 128_000;
export const TABLE_PREVIEW_ROWS = 8;
export const TABLE_PREVIEW_COLUMNS = 5;
export const TABLE_COLUMN_WIDTH = 120;
export const TABLE_ROW_HEIGHT = 31;
export const TABLE_HEADER_HEIGHT = 42;
export const TABLE_FOOTER_HEIGHT = 30;
const MAX_TABLE_RECORDS = 2 * MAX_TABLE_CELLS + 6 * (MAX_TABLE_ROWS + MAX_TABLE_COLUMNS) + 3;
const AXES = { row: { prefix: 'r', count: 'rows' }, column: { prefix: 'c', count: 'columns' } };
const NEW_AXIS_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

export function tableTitle(value) {
  return (
    String(value)
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .trim()
      .slice(0, 120) || 'Таблица'
  );
}

export function validateTableDimensions(rows, columns) {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows > MAX_TABLE_ROWS ||
    columns > MAX_TABLE_COLUMNS ||
    rows * columns > MAX_TABLE_CELLS
  ) {
    throw new Error(
      `Таблица должна содержать от 1 до ${MAX_TABLE_ROWS} строк, до ${MAX_TABLE_COLUMNS} столбцов и до ${MAX_TABLE_CELLS} ячеек.`,
    );
  }
}

export function validateCell(value) {
  if (
    typeof value !== 'string' ||
    value.length > MAX_CELL_LENGTH ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(value)
  ) {
    throw new Error(
      `Допустимо до ${MAX_CELL_LENGTH} символов в ячейке. Двоичные данные и управляющие символы запрещены.`,
    );
  }
  return value;
}

export function validateTable(value) {
  const { title, rows } = value ?? {};
  if (typeof title !== 'string' || title !== tableTitle(title) || !Array.isArray(rows))
    throw new Error('Некорректная таблица.');
  const columns = Array.isArray(rows[0]) ? rows[0].length : 0;
  validateTableDimensions(rows.length, columns);
  let textLength = 0;
  const cells = Array.from(rows, (row) => {
    if (!Array.isArray(row) || row.length !== columns)
      throw new Error('В строках таблицы должно быть одинаковое число столбцов.');
    return Array.from(row, (cell) => {
      textLength += validateCell(cell).length;
      if (textLength > MAX_TABLE_TEXT)
        throw new Error('Слишком много текста в таблице. Допустимо до 128 000 символов.');
      return cell;
    });
  });
  return { title, rows: cells };
}

export function makeTable(title, rows) {
  const columns = Math.max(0, ...rows.map((row) => row.length));
  validateTableDimensions(rows.length, columns);
  if (!rows.some((row) => row.some((cell) => cell.trim())))
    throw new Error('Таблица не содержит данных.');
  return validateTable({
    title: tableTitle(title),
    rows: rows.map((row) => Array.from({ length: columns }, (_, column) => row[column] ?? '')),
  });
}

export function emptyTable() {
  return { title: 'Таблица', rows: Array.from({ length: 3 }, () => ['', '', '']) };
}

export function tableSize(table) {
  return {
    width: Math.max(
      240,
      Math.min(table.rows[0].length, TABLE_PREVIEW_COLUMNS) * TABLE_COLUMN_WIDTH,
    ),
    height:
      TABLE_HEADER_HEIGHT +
      Math.min(table.rows.length, TABLE_PREVIEW_ROWS) * TABLE_ROW_HEIGHT +
      TABLE_FOOTER_HEIGHT,
  };
}

export function writeTable(map, table) {
  const { title, rows } = validateTable(table);
  map.set('title', title);
  map.set('rows', rows.length);
  map.set('columns', rows[0].length);
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell) map.set(`${r}:${c}`, cell);
    }),
  );
}

// #ENG Legacy coordinates identify the original axes even after a reorder. New axes use UUIDs.
// #RU Координаты старого формата идентифицируют исходные строки и столбцы даже после перестановки.
const memberKey = (axis, id) => `${AXES[axis].prefix}:${id}`;
const rankKey = (axis, id) => `order:${memberKey(axis, id)}`;
function cellKey(row, column) {
  return /^r\d+$/.test(row) && /^c\d+$/.test(column)
    ? `${row.slice(1)}:${column.slice(1)}`
    : `cell:${row}:${column}`;
}

function byAge(a, b) {
  return a.age - b.age || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function tableLayout(map) {
  validateTableDimensions(map?.get('rows'), map?.get('columns'));
  if (map.size > MAX_TABLE_RECORDS) throw new Error('Превышен лимит данных таблицы.');
  const axes = { row: [], column: [] };
  function record(axis, id, age, defaultRank) {
    const rank = map.get(rankKey(axis, id)) ?? defaultRank;
    if (
      !Number.isFinite(rank) ||
      Math.abs(rank) > 1_000_000 ||
      !Number.isSafeInteger(age) ||
      age < 0
    ) {
      throw new Error('Некорректная структура таблицы.');
    }
    axes[axis].push({ id, age, rank, fallback: false });
  }
  for (const [axis, { prefix, count }] of Object.entries(AXES)) {
    for (let index = 0; index < map.get(count); index++) {
      const id = `${prefix}${index}`;
      if (map.get(memberKey(axis, id)) !== false) record(axis, id, 0, index);
    }
  }
  for (const [key, age] of map.entries()) {
    if (!key.startsWith('r:') && !key.startsWith('c:')) continue;
    const id = key.slice(2);
    if (!NEW_AXIS_ID.test(id)) continue;
    const axis = key.startsWith('r:') ? 'row' : 'column';
    if (age > 0) record(axis, id, age, axes[axis].length);
    else if (age !== false) throw new Error('Некорректная структура таблицы.');
  }
  // #ENG Deterministically keep the earliest axes if concurrent inserts exceed a limit.
  // #RU При одновременных вставках сверх лимита оставляем более ранние строки и столбцы.
  const overflow = { row: 0, column: 0 };
  const age = Math.max(
    0,
    ...axes.row.map((part) => part.age),
    ...axes.column.map((part) => part.age),
  );
  for (const axis of ['row', 'column']) {
    axes[axis].sort(byAge);
    if (!axes[axis].length)
      axes[axis].push({ id: `${AXES[axis].prefix}0`, age: 0, rank: 0, fallback: true });
  }
  while (
    axes.row.length > MAX_TABLE_ROWS ||
    axes.column.length > MAX_TABLE_COLUMNS ||
    axes.row.length * axes.column.length > MAX_TABLE_CELLS
  ) {
    const axis =
      axes.row.length > MAX_TABLE_ROWS
        ? 'row'
        : axes.column.length > MAX_TABLE_COLUMNS
          ? 'column'
          : byAge(axes.row.at(-1), axes.column.at(-1)) > 0
            ? 'row'
            : 'column';
    axes[axis].pop();
    overflow[axis]++;
  }
  for (const axis of ['row', 'column']) axes[axis].sort((a, b) => a.rank - b.rank || byAge(a, b));
  return { ...axes, overflow, age };
}

export function readTable(map, layout = tableLayout(map)) {
  return validateTable({
    title: map.get('title'),
    rows: layout.row.map((row) =>
      layout.column.map((column) => {
        const key = cellKey(row.id, column.id);
        return row.fallback || column.fallback || !map.has(key) ? '' : map.get(key);
      }),
    ),
  });
}

function restoreFallbackAxes(map, layout) {
  for (const axis of ['row', 'column']) {
    if (!layout[axis][0]?.fallback) continue;
    const id = layout[axis][0].id;
    for (const key of map.keys()) {
      if (belongsToAxis(key, axis, id)) map.delete(key);
    }
    map.delete(memberKey(axis, id));
    map.delete(rankKey(axis, id));
  }
}

function belongsToAxis(key, axis, id) {
  if (key.startsWith('cell:')) return key.split(':')[axis === 'row' ? 1 : 2] === id;
  const legacy = /^(\d+):(\d+)$/.exec(key);
  return legacy && `${AXES[axis].prefix}${legacy[axis === 'row' ? 1 : 2]}` === id;
}

function resolveAxis(layout, axis, id) {
  const index = layout[axis].findIndex((item) => item.id === id);
  if (index < 0) throw new Error('Выбранная строка или столбец больше недоступны.');
  return index;
}

export function changeTableCell(map, rowId, columnId, initial, text) {
  const layout = tableLayout(map);
  const row = resolveAxis(layout, 'row', rowId);
  const column = resolveAxis(layout, 'column', columnId);
  const table = readTable(map, layout);
  const current = table.rows[row][column];
  if (text === current) return;
  if (current !== initial)
    throw new Error('Ячейку уже изменил другой участник. Откройте её заново.');
  table.rows[row][column] = text;
  validateTable(table);
  restoreFallbackAxes(map, layout);
  const key = cellKey(rowId, columnId);
  if (text) map.set(key, text);
  else map.delete(key);
}

function numericValue(value) {
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(value)) return undefined;
  const number = Number(value.replace(',', '.'));
  return Number.isFinite(number) ? number : undefined;
}

function sortedRows(table, layout, column, direction, keepHeader) {
  const rows = layout.row.map(({ id }, index) => {
    const text = table.rows[index][column].trim();
    return { id, text, number: numericValue(text) };
  });
  const header = keepHeader ? rows.shift() : undefined;
  rows.sort((a, b) => {
    if (!a.text || !b.text) return Number(!a.text) - Number(!b.text);
    let result;
    if (a.number !== undefined && b.number !== undefined) result = Math.sign(a.number - b.number);
    else if (a.number !== undefined || b.number !== undefined)
      result = a.number === undefined ? 1 : -1;
    else result = collator.compare(a.text, b.text);
    return direction === 'ascending' ? result : -result;
  });
  if (header) rows.unshift(header);
  return rows.map(({ id }) => id);
}

export function changeTableStructure(map, action) {
  const layout = tableLayout(map);
  if (action.kind === 'sort') {
    if (action.direction !== 'ascending' && action.direction !== 'descending')
      throw new Error('Некорректный порядок сортировки.');
    const column = resolveAxis(layout, 'column', action.column);
    const ids = sortedRows(
      readTable(map, layout),
      layout,
      column,
      action.direction,
      action.keepHeader === true,
    );
    if (ids.some((id, index) => id !== layout.row[index].id)) {
      ids.forEach((id, index) => map.set(rankKey('row', id), index));
    }
    return;
  }
  const axis = action.axis;
  if (axis !== 'row' && axis !== 'column') throw new Error('Некорректное действие с таблицей.');
  const entries = layout[axis];
  const index = resolveAxis(layout, axis, action.target);
  if (action.kind === 'remove') {
    if (entries.length === 1)
      throw new Error('В таблице должна остаться хотя бы одна строка и один столбец.');
    const { id } = entries[index];
    if (NEW_AXIS_ID.test(id)) map.delete(memberKey(axis, id));
    else map.set(memberKey(axis, id), false);
    map.delete(rankKey(axis, id));
    for (const key of map.keys()) {
      if (belongsToAxis(key, axis, id)) map.delete(key);
    }
    return;
  }
  if (
    action.kind !== 'insert' ||
    !NEW_AXIS_ID.test(action.id) ||
    map.has(memberKey(axis, action.id)) ||
    (action.side !== 'before' && action.side !== 'after')
  ) {
    throw new Error('Некорректное действие с таблицей.');
  }
  if (layout.overflow.row || layout.overflow.column)
    throw new Error('Освободите место для строк и столбцов, добавленных одновременно.');
  validateTableDimensions(
    layout.row.length + Number(axis === 'row'),
    layout.column.length + Number(axis === 'column'),
  );
  if (layout.age === Number.MAX_SAFE_INTEGER) throw new Error('Превышен лимит данных таблицы.');
  restoreFallbackAxes(map, layout);
  const insertAt = index + Number(action.side === 'after');
  const left = entries[insertAt - 1]?.rank;
  const right = entries[insertAt]?.rank;
  let rank =
    left === undefined ? right - 1 : right === undefined ? left + 1 : left + (right - left) / 2;
  if (rank === left || rank === right || Math.abs(rank) > 1_000_000) {
    entries.forEach(({ id }, i) => map.set(rankKey(axis, id), i * 2));
    rank = insertAt * 2 - 1;
  }
  map.set(memberKey(axis, action.id), layout.age + 1);
  map.set(rankKey(axis, action.id), rank);
}

export function projectTable(object, tables) {
  let table;
  try {
    const map = tables.get(object.id);
    if (map && typeof map.get === 'function') table = readTable(map);
  } catch {
    // #ENG Discard malformed collaborative data at rendering and export boundaries.
    // #RU Не отображаем некорректные данные совместного редактирования и не включаем их в экспорт.
  }
  return { ...object, ...(table && tableSize(table)), table };
}
