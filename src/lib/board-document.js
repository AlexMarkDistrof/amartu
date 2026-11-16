export const DOCUMENTS_KEY = 'documents';
export const DOCUMENT_SIZE = Object.freeze({ width: 400, height: 236 });
export const MAX_DOCUMENT_BLOCKS = 80;
export const MAX_DOCUMENT_TITLE = 120;
export const MAX_BLOCK_TEXT = 1500;
export const MAX_DOCUMENT_LINK = 2048;
export const MAX_LIST_ITEMS = 24;
const MAX_DOCUMENT_TEXT = 24_000;
const MAX_RECORDS = MAX_DOCUMENT_BLOCKS * 3;
const PREVIEW_ROWS = 6;
const blockIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const blockKinds = new Set([
  'paragraph',
  'heading',
  'subheading',
  'bullet-list',
  'numbered-list',
  'link',
]);

export function emptyDocument() {
  return { title: 'Документ', blocks: [] };
}

export function documentUrl(input) {
  if (
    typeof input !== 'string' ||
    input.length > MAX_DOCUMENT_LINK ||
    !/^https?:\/\/[^/]/i.test(input) ||
    /[\s\p{Cc}\p{Cf}\\]/u.test(input)
  )
    throw new Error(
      'Введите полный адрес ссылки с http:// или https:// без пробелов и учётных данных.',
    );
  try {
    const url = new URL(input);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.href.length > MAX_DOCUMENT_LINK
    )
      throw new Error();
    return url.href;
  } catch {
    throw new Error(
      'Введите полный адрес ссылки с http:// или https:// без пробелов и учётных данных.',
    );
  }
}

function validateTitle(value) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > MAX_DOCUMENT_TITLE ||
    /[\p{Cc}\p{Cf}]/u.test(value)
  )
    throw new Error('Название документа должно содержать от 1 до 120 символов.');
  return value.trim();
}

export function documentListItems(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function validateBlock(value) {
  if (
    !value ||
    !blockIdPattern.test(typeof value.id === 'string' ? value.id : '') ||
    !blockKinds.has(value.kind)
  )
    throw new Error('Некорректный блок документа.');
  const { id, kind } = value;
  if (
    typeof value.text !== 'string' ||
    value.text.length > MAX_BLOCK_TEXT ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(value.text)
  )
    throw new Error('В блоке допустимо до 1 500 символов без управляющих знаков.');
  const text = value.text.replace(/\r\n?/g, '\n');
  if (kind === 'bullet-list' || kind === 'numbered-list') {
    const items = documentListItems(text);
    if (!items.length || items.length > MAX_LIST_ITEMS)
      throw new Error('Список должен содержать от 1 до 24 пунктов.');
  }
  if (kind === 'link') {
    if (!text.trim()) throw new Error('Введите название ссылки.');
    return { id, kind, text, href: documentUrl(value.href) };
  }
  return { id, kind, text };
}

export function validateDocument(value) {
  const title = validateTitle(value?.title);
  if (!Array.isArray(value.blocks) || value.blocks.length > MAX_DOCUMENT_BLOCKS)
    throw new Error('В документе допустимо до 80 блоков.');
  const blocks = Array.from(value.blocks, validateBlock);
  if (new Set(blocks.map(({ id }) => id)).size !== blocks.length)
    throw new Error('Идентификаторы блоков повторяются.');
  if (blocks.reduce((length, block) => length + block.text.length, 0) > MAX_DOCUMENT_TEXT)
    throw new Error('В документе допустимо до 24 000 символов текста.');
  return { title, blocks };
}

export function previewDocument(document) {
  const lines = [];
  const shorten = (text) => (text.length > 120 ? `${text.slice(0, 119)}…` : text);
  for (const block of document.blocks) {
    const list = block.kind === 'bullet-list' || block.kind === 'numbered-list';
    const values = list
      ? documentListItems(block.text)
      : block.text
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
    for (const [index, value] of values.entries()) {
      if (lines.length >= PREVIEW_ROWS) return { title: document.title, lines, more: true };
      const prefix =
        block.kind === 'bullet-list'
          ? '• '
          : block.kind === 'numbered-list'
            ? `${index + 1}. `
            : '';
      lines.push({ kind: block.kind, text: shorten(prefix + value) });
    }
  }
  return { title: document.title, lines, more: false };
}

function writeRecord(record, block, order, created) {
  const { id, ...content } = block;
  record.set('content', content);
  record.set('order', order);
  record.set('created', created);
}

export function writeDocument(map, value, createMap) {
  const document = validateDocument(value);
  map.set('title', document.title);
  document.blocks.forEach((block, index) => {
    const record = createMap();
    writeRecord(record, block, index, index);
    map.set(block.id, record);
  });
}

const byId = (a, b) => (a.block.id < b.block.id ? -1 : a.block.id > b.block.id ? 1 : 0);

export function readDocumentState(map) {
  const title = validateTitle(map.get('title'));
  if (map.size > MAX_RECORDS + 1) throw new Error('Превышен лимит данных документа.');
  const records = [];
  for (const [id, record] of map.entries()) {
    if (id === 'title') continue;
    if (!blockIdPattern.test(id) || typeof record?.get !== 'function' || record.size > 3)
      throw new Error('Некорректный блок документа.');
    const order = record.get('order');
    const created = record.get('created');
    if (
      !Number.isFinite(order) ||
      Math.abs(order) > 1_000_000 ||
      !Number.isSafeInteger(created) ||
      created < 0
    )
      throw new Error('Некорректный порядок блоков.');
    const content = record.get('content');
    if (!content || typeof content !== 'object' || Array.isArray(content))
      throw new Error('Некорректный блок документа.');
    records.push({
      block: validateBlock({ id, kind: content.kind, text: content.text, href: content.href }),
      order,
      created,
    });
  }
  // #ENG Keep earlier blocks visible if concurrent writes exceed a limit, without removing the other records.
  // #RU При одновременных правках сверх лимита показываем более ранние блоки и сохраняем остальные.
  records.sort((a, b) => a.created - b.created || byId(a, b));
  const shown = [];
  let textLength = 0;
  for (const item of records) {
    if (
      shown.length >= MAX_DOCUMENT_BLOCKS ||
      (textLength += item.block.text.length) > MAX_DOCUMENT_TEXT
    )
      break;
    shown.push(item);
  }
  shown.sort((a, b) => a.order - b.order || byId(a, b));
  return {
    document: { title, blocks: shown.map(({ block }) => block) },
    pending: records.length - shown.length,
    shown,
    next: (records.at(-1)?.created ?? -1) + 1,
  };
}

function sameBlock(a, b) {
  return a.id === b?.id && a.kind === b?.kind && a.text === b?.text && a.href === b?.href;
}

export function changeDocument(map, action, createMap) {
  const { document, pending, shown, next } = readDocumentState(map);
  if (action.kind === 'rename') {
    const title = validateTitle(action.title);
    if (title === document.title) return;
    if (document.title !== action.initial)
      throw new Error('Название уже изменил другой участник. Откройте редактирование заново.');
    map.set('title', title);
    return;
  }
  if (action.kind === 'insert') {
    const block = validateBlock(action.block);
    if (map.has(block.id)) throw new Error('Идентификаторы блоков повторяются.');
    if (pending || !Number.isSafeInteger(next))
      throw new Error('Освободите место для блоков, добавленных одновременно.');
    validateDocument({ ...document, blocks: [...document.blocks, block] });
    const index =
      action.after === undefined
        ? shown.length - 1
        : shown.findIndex((item) => item.block.id === action.after);
    if (action.after !== undefined && index < 0)
      throw new Error('Соседний блок больше недоступен.');
    const left = shown[index]?.order;
    const right = shown[index + 1]?.order;
    let order = left === undefined ? 0 : right === undefined ? left + 1 : left + (right - left) / 2;
    if (order === left || order === right || Math.abs(order) > 1_000_000) {
      shown.forEach(({ block: item }, i) => map.get(item.id).set('order', i * 2));
      order = index * 2 + 1;
    }
    const record = createMap();
    writeRecord(record, block, order, next);
    map.set(block.id, record);
    return;
  }
  const current = document.blocks.find((block) => block.id === action.id);
  if (!current) throw new Error('Блок больше недоступен.');
  if (action.kind === 'update') {
    const block = validateBlock({ ...action.block, id: current.id });
    if (sameBlock(current, block)) return;
    if (!sameBlock(current, action.initial))
      throw new Error('Блок уже изменил другой участник. Откройте его заново.');
    validateDocument({
      ...document,
      blocks: document.blocks.map((item) => (item.id === current.id ? block : item)),
    });
    const { id, ...content } = block;
    map.get(id).set('content', content);
  } else if (action.kind === 'remove') map.delete(current.id);
  else throw new Error('Некорректное действие с документом.');
}

export function projectDocument(object, documents) {
  let document;
  try {
    const map = documents.get(object.id);
    if (typeof map?.get === 'function') document = readDocumentState(map).document;
  } catch {
    // #ENG Only validated document data reaches previews and exports.
    // #RU В предпросмотр и экспорт попадают только проверенные данные документа.
  }
  return { ...object, ...DOCUMENT_SIZE, document, documentPreview: undefined };
}
