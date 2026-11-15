import { ZipReader, Uint8ArrayReader } from '@zip.js/zip.js/lib/zip-core-native.js';
import { SaxesParser } from 'saxes';
import { makeTable, tableTitle, validateCell, validateTableDimensions } from './board-table.js';
import { decodeSpreadsheetText, MAX_SPREADSHEET_BYTES } from './import-csv.js';

const MAX_ZIP_ENTRIES = 120;
const MAX_PART_BYTES = 4 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 12 * 1024 * 1024;
const MAX_XML_ELEMENTS = 65_000;
const MAX_XML_DEPTH = 24;
const MAX_SHEETS = 20;
const XLSX_COLUMNS = 16_384;
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const OFFICE_REL = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
]);
const SPREADSHEET = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
]);
const MAIN_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
const FORBIDDEN =
  /(?:macroenabled|vbaproject|(?:^|\/)(?:activex|embeddings|externallinks|querytables)(?:\/|$)|(?:^|\/)connections\.xml$)/i;
const VALID_SEGMENT = /^[A-Za-z0-9_. -]{1,120}$/;
const badFormat = () => new Error('Некорректный файл XLSX или неподдерживаемый формат книги.');

function assertPart(name) {
  if (name === '[Content_Types].xml') return;
  if (
    name.length > 240 ||
    name.split('/').some((part) => !VALID_SEGMENT.test(part) || part === '.' || part === '..')
  )
    throw badFormat();
}

function parseXml(xml) {
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  let root;
  let count = 0;
  const appendText = (value) => {
    const current = stack.at(-1);
    if (current) current.text += value;
  };
  parser.on('doctype', () => {
    throw new Error('В XLSX запрещены DTD и объявления сущностей.');
  });
  parser.on('processinginstruction', () => {
    throw badFormat();
  });
  parser.on('error', () => {
    throw badFormat();
  });
  parser.on('opentag', (tag) => {
    if (++count > MAX_XML_ELEMENTS || stack.length >= MAX_XML_DEPTH)
      throw new Error('Превышена сложность XML в XLSX.');
    const node = {
      name: tag.local,
      ns: tag.uri,
      attributes: Object.values(tag.attributes),
      children: [],
      text: '',
    };
    const parent = stack.at(-1);
    if (parent) parent.children.push(node);
    else root = node;
    stack.push(node);
  });
  parser.on('text', appendText);
  parser.on('cdata', appendText);
  parser.on('closetag', () => stack.pop());
  parser.write(xml).close();
  if (!root) throw badFormat();
  return root;
}

const attribute = (node, name) =>
  node.attributes.find((item) => item.local === name && !item.uri)?.value;
const children = (node, name) =>
  node.children.filter((item) => item.name === name && item.ns === node.ns);
const child = (node, name) =>
  node.children.find((item) => item.name === name && item.ns === node.ns);
const spreadsheetRoot = (node, name) => {
  if (node.name !== name || !SPREADSHEET.has(node.ns)) throw badFormat();
  return node;
};

function relationshipTarget(source, target) {
  if (!target) throw badFormat();
  const parts = target.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const part of target.replace(/^\//, '').split('/')) {
    if (part === '..' && parts.length) parts.pop();
    else if (part !== '.') parts.push(part);
  }
  const name = parts.join('/');
  assertPart(name);
  return name;
}

function relationships(root) {
  if (root.name !== 'Relationships' || root.ns !== PACKAGE_REL) throw badFormat();
  const result = new Map();
  for (const node of children(root, 'Relationship')) {
    const id = attribute(node, 'Id');
    const type = attribute(node, 'Type');
    const target = attribute(node, 'Target');
    const mode = attribute(node, 'TargetMode');
    if (!id || result.has(id) || !type || !target) throw badFormat();
    if ((mode && mode !== 'Internal') || /^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/)/.test(target))
      throw new Error('В XLSX запрещены внешние связи.');
    if (
      FORBIDDEN.test(target) ||
      /(?:externalLink|vbaProject|oleObject|activeX|queryTable|connections)(?:\/|$)/i.test(type)
    )
      throw new Error('В XLSX запрещены макросы и встроенные активные объекты.');
    result.set(id, { type, target });
  }
  return result;
}

function isRelation(item, kind) {
  return item && [...OFFICE_REL].some((ns) => item.type === `${ns}/${kind}`);
}

async function withWorkbook(bytes, use) {
  if (!bytes.length || bytes.length > MAX_SPREADSHEET_BYTES)
    throw new Error('Размер файла таблицы не должен превышать 2 МиБ.');
  if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4) throw badFormat();
  const archive = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
    useCompressionStream: true,
    checkCrc32: true,
    checkOverlappingEntry: true,
    checkLocalDirectory: true,
  });
  const entries = new Map();
  let unpackedBytes = 0;
  let entryCount = 0;
  const read = async (name) => {
    const entry = entries.get(name);
    if (!entry) throw badFormat();
    const contents = new Uint8Array(entry.uncompressedSize);
    let offset = 0;
    try {
      await entry.getData(
        new WritableStream({
          write(chunk) {
            if (offset + chunk.length > contents.length) throw badFormat();
            contents.set(chunk, offset);
            offset += chunk.length;
          },
        }),
      );
    } catch {
      throw badFormat();
    }
    if (offset !== contents.length) throw badFormat();
    return parseXml(decodeSpreadsheetText(contents));
  };
  try {
    try {
      for await (const entry of archive.getEntriesGenerator()) {
        if (++entryCount > MAX_ZIP_ENTRIES) throw new Error('Слишком много частей в XLSX.');
        const name = entry.directory ? entry.filename.slice(0, -1) : entry.filename;
        assertPart(name);
        if (FORBIDDEN.test(name))
          throw new Error('В XLSX запрещены макросы и встроенные активные объекты.');
        if (entry.directory) continue;
        if (entries.has(name) || entry.encrypted || ![0, 8].includes(entry.compressionMethod))
          throw badFormat();
        if (
          !Number.isSafeInteger(entry.uncompressedSize) ||
          entry.uncompressedSize < 0 ||
          entry.uncompressedSize > MAX_PART_BYTES
        )
          throw new Error('Превышен лимит распаковки XLSX.');
        unpackedBytes += entry.uncompressedSize;
        if (unpackedBytes > MAX_UNPACKED_BYTES) throw new Error('Превышен лимит распаковки XLSX.');
        entries.set(name, entry);
      }
    } catch (error) {
      if (/^(?:Слишком много|В XLSX запрещены|Превышен лимит)/u.test(error.message)) throw error;
      throw badFormat();
    }
    const links = new Map();
    for (const name of entries.keys()) {
      if (name.toLowerCase().endsWith('.rels')) links.set(name, relationships(await read(name)));
    }
    const start = [...(links.get('_rels/.rels')?.values() ?? [])].filter((link) =>
      isRelation(link, 'officeDocument'),
    );
    if (start.length !== 1) throw badFormat();
    const workbookName = relationshipTarget('', start[0].target);
    const types = await read('[Content_Types].xml');
    if (
      types.name !== 'Types' ||
      types.ns !== CONTENT_TYPES ||
      types.children.some((node) => FORBIDDEN.test(attribute(node, 'ContentType') ?? ''))
    )
      throw badFormat();
    if (
      !children(types, 'Override').some(
        (node) =>
          attribute(node, 'PartName') === `/${workbookName}` &&
          attribute(node, 'ContentType') === MAIN_TYPE,
      )
    )
      throw badFormat();
    const workbook = spreadsheetRoot(await read(workbookName), 'workbook');
    const workbookParts = workbookName.split('/');
    const basename = workbookParts.pop();
    const workbookLinks = links.get([...workbookParts, '_rels', `${basename}.rels`].join('/'));
    const sheetList = child(workbook, 'sheets');
    if (!workbookLinks || !sheetList) throw badFormat();
    const sheets = [];
    for (const item of children(sheetList, 'sheet')) {
      if ((attribute(item, 'state') || 'visible') !== 'visible') continue;
      const id = item.attributes.find(
        (value) => value.local === 'id' && OFFICE_REL.has(value.uri),
      )?.value;
      const link = workbookLinks.get(id);
      if (!isRelation(link, 'worksheet')) continue;
      const path = relationshipTarget(workbookName, link.target);
      if (!entries.has(path)) throw badFormat();
      sheets.push({ name: tableTitle(attribute(item, 'name') || 'Лист'), path });
      if (sheets.length > MAX_SHEETS) throw new Error('Допустимо до 20 видимых листов в XLSX.');
    }
    if (!sheets.length) throw new Error('В XLSX нет видимых листов с таблицами.');
    const strings = [...workbookLinks.values()].find((link) => isRelation(link, 'sharedStrings'));
    const stringsPath = strings && relationshipTarget(workbookName, strings.target);
    return await use({ sheets, stringsPath, read });
  } finally {
    await archive.close();
  }
}

function decodedText(value) {
  return value.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function richText(node) {
  if (!node) return '';
  return node.children
    .map((item) => {
      if (item.ns !== node.ns) return '';
      if (item.name === 't') return item.text;
      return item.name === 'r' ? (child(item, 't')?.text ?? '') : '';
    })
    .join('');
}

function cellText(cell, strings) {
  const type = attribute(cell, 't');
  const cached = child(cell, 'v')?.text;
  if (type === 'inlineStr') return decodedText(richText(child(cell, 'is')));
  if (!cached) {
    const formula = child(cell, 'f')?.text;
    return formula ? `=${formula}` : '';
  }
  if (type === 's') {
    if (!/^\d+$/.test(cached) || strings[Number(cached)] === undefined) throw badFormat();
    return decodedText(strings[Number(cached)]);
  }
  if (type === 'b') {
    if (cached === '0') return 'FALSE';
    if (cached === '1') return 'TRUE';
    throw badFormat();
  }
  return decodedText(cached);
}

function columnIndex(letters) {
  let result = 0;
  for (const letter of letters) result = result * 26 + letter.charCodeAt(0) - 64;
  return result - 1;
}

function hidden(node) {
  return ['1', 'true'].includes(attribute(node, 'hidden'));
}

function hiddenColumns(worksheet) {
  const hiddenRanges = new Int32Array(XLSX_COLUMNS + 1);
  for (const cols of children(worksheet, 'cols')) {
    for (const col of children(cols, 'col')) {
      if (!hidden(col)) continue;
      const min = Number(attribute(col, 'min'));
      const max = Number(attribute(col, 'max'));
      if (
        !Number.isSafeInteger(min) ||
        !Number.isSafeInteger(max) ||
        min < 1 ||
        max < min ||
        max > XLSX_COLUMNS
      )
        throw badFormat();
      hiddenRanges[min - 1]++;
      hiddenRanges[max]--;
    }
  }
  const mask = new Uint8Array(XLSX_COLUMNS);
  let depth = 0;
  for (let i = 0; i < mask.length; i++) mask[i] = Number((depth += hiddenRanges[i]) > 0);
  return mask;
}

export function listXlsxSheets(bytes) {
  return withWorkbook(bytes, ({ sheets }) => sheets.map((sheet) => sheet.name));
}

export function readXlsxSheet(bytes, index) {
  return withWorkbook(bytes, async ({ sheets, read, stringsPath }) => {
    const sheet = sheets[index];
    if (!sheet) throw new Error('Выберите лист для импорта.');
    const strings = stringsPath
      ? children(spreadsheetRoot(await read(stringsPath), 'sst'), 'si').map(richText)
      : [];
    const worksheet = spreadsheetRoot(await read(sheet.path), 'worksheet');
    const data = child(worksheet, 'sheetData');
    if (!data) throw badFormat();
    const excluded = hiddenColumns(worksheet);
    const rows = [];
    let previousRow = 0;
    let columns = 1;
    for (const row of children(data, 'row')) {
      const number = Number(attribute(row, 'r') ?? previousRow + 1);
      if (!Number.isSafeInteger(number) || number <= previousRow) throw badFormat();
      previousRow = number;
      if (hidden(row)) continue;
      let previousColumn = -1;
      for (const cell of children(row, 'c')) {
        const reference = attribute(cell, 'r');
        const match = reference && /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(reference);
        if (reference && (!match || Number(match[2]) !== number)) throw badFormat();
        const column = match ? columnIndex(match[1]) : previousColumn + 1;
        if (column <= previousColumn || column >= XLSX_COLUMNS) throw badFormat();
        previousColumn = column;
        if (excluded[column]) continue;
        const text = validateCell(cellText(cell, strings));
        if (!text) continue;
        columns = Math.max(columns, column + 1);
        validateTableDimensions(Math.max(rows.length, number), columns);
        while (rows.length < number) rows.push([]);
        rows[number - 1][column] = text;
      }
    }
    return makeTable(sheet.name, rows);
  });
}
