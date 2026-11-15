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

export function readTable(map) {
  const rows = map?.get('rows');
  const columns = map?.get('columns');
  validateTableDimensions(rows, columns);
  if (map.size > rows * columns + 3) throw new Error('Некорректная таблица.');
  return validateTable({
    title: map.get('title'),
    rows: Array.from({ length: rows }, (_, r) =>
      Array.from({ length: columns }, (_, c) => {
        const key = `${r}:${c}`;
        return map.has(key) ? map.get(key) : '';
      }),
    ),
  });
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
