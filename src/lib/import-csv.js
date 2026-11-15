import {
  makeTable,
  MAX_CELL_LENGTH,
  MAX_TABLE_COLUMNS,
  validateTableDimensions,
} from './board-table.js';

export const MAX_SPREADSHEET_BYTES = 2 * 1024 * 1024;

export function decodeSpreadsheetText(bytes) {
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Файл должен быть закодирован в UTF-8 или UTF-16 с отметкой BOM.');
  }
}

function detectDelimiter(text) {
  const candidates = [',', ';', '\t'];
  const sample = [];
  let counts = [0, 0, 0];
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === '\n') {
      sample.push(counts);
      if (sample.length === 5) break;
      counts = [0, 0, 0];
      continue;
    }
    const index = candidates.indexOf(char);
    if (index >= 0) counts[index]++;
  }
  if (sample.length < 5) sample.push(counts);
  const scores = candidates.map((delimiter, index) => {
    const frequency = new Map();
    let total = 0;
    for (const row of sample) {
      const count = row[index];
      if (!count) continue;
      frequency.set(count, (frequency.get(count) ?? 0) + 1);
      total += count;
    }
    return {
      delimiter,
      consistency: Math.max(0, ...frequency.values()),
      first: Number(sample[0][index] > 0),
      total,
    };
  });
  return scores.sort(
    (a, b) => b.consistency - a.consistency || b.first - a.first || b.total - a.total,
  )[0].delimiter;
}

export function readCsv(bytes, title, delimiter) {
  if (!bytes.length || bytes.length > MAX_SPREADSHEET_BYTES)
    throw new Error('Размер файла таблицы не должен превышать 2 МиБ.');
  const text = decodeSpreadsheetText(bytes).replace(/\r\n?/g, '\n');
  const separator = delimiter || detectDelimiter(text);
  if (![',', ';', '\t'].includes(separator)) throw new Error('Неизвестный разделитель CSV.');
  const rows = [];
  let row = [];
  let cell = '';
  let mode = 'start';
  let columns = 1;
  function pushCell() {
    row.push(cell);
    if (row.length > MAX_TABLE_COLUMNS) validateTableDimensions(1, row.length);
    cell = '';
    mode = 'start';
  }
  function pushRow() {
    pushCell();
    columns = Math.max(columns, row.length);
    validateTableDimensions(rows.length + 1, columns);
    rows.push(row);
    row = [];
  }
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (mode === 'quoted') {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') {
        cell += '"';
        index++;
      } else mode = 'closed';
    } else if (char === separator) {
      pushCell();
    } else if (char === '\n') {
      pushRow();
    } else if (mode === 'closed' || (mode !== 'start' && char === '"')) {
      throw new Error('Некорректные кавычки в CSV.');
    } else if (char === '"') {
      mode = 'quoted';
    } else {
      cell += char;
      mode = 'plain';
    }
    if (cell.length > MAX_CELL_LENGTH)
      throw new Error(`Допустимо до ${MAX_CELL_LENGTH} символов в ячейке.`);
  }
  if (mode === 'quoted') throw new Error('Не закрыты кавычки в CSV.');
  if (mode !== 'start' || row.length) pushRow();
  return makeTable(title, rows);
}
