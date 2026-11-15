export const KANBANS_KEY = 'kanbans';
export const MAX_KANBAN_COLUMNS = 8;
export const MAX_KANBAN_CARDS = 160;
export const MAX_COLUMN_TITLE = 48;
export const MAX_CARD_TITLE = 160;

const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
const validId = (value) => typeof value === 'string' && idPattern.test(value);
const validTitle = (value, length) =>
  typeof value === 'string' && value.length <= length && value.trim();
const validOrder = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 10000;
const byOrder = (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function createKanban(example = false) {
  const columns = ['В планах', 'В работе', 'Готово'].map((title, order) => ({
    id: `status-${order}`,
    title,
    order,
    limit: order === 1 ? 2 : null,
  }));
  const cards = example
    ? [
        ['Подготовить материалы', 'Согласовать сроки'],
        ['Собрать обратную связь', 'Уточнить требования'],
        ['Провести встречу'],
      ].flatMap((titles, column) =>
        titles.map((title, order) => ({
          id: `task-${column}-${order}`,
          columnId: columns[column].id,
          title,
          order,
        })),
      )
    : [];
  return { columns, cards };
}

function columnData(value) {
  if (
    !value ||
    !validId(value.id) ||
    !validTitle(value.title, MAX_COLUMN_TITLE) ||
    !validOrder(value.order)
  )
    return null;
  if (
    value.limit !== null &&
    (!Number.isInteger(value.limit) || value.limit < 1 || value.limit > MAX_KANBAN_CARDS)
  )
    return null;
  return { id: value.id, title: value.title.trim(), order: value.order, limit: value.limit };
}

function cardData(value) {
  if (
    !value ||
    !validId(value.id) ||
    !validId(value.columnId) ||
    !validTitle(value.title, MAX_CARD_TITLE) ||
    !validOrder(value.order)
  )
    return null;
  return { id: value.id, columnId: value.columnId, title: value.title.trim(), order: value.order };
}

export function validateKanban(value) {
  if (
    !value ||
    !Array.isArray(value.columns) ||
    !Array.isArray(value.cards) ||
    value.columns.length < 1 ||
    value.columns.length > MAX_KANBAN_COLUMNS ||
    value.cards.length > MAX_KANBAN_CARDS
  )
    throw new Error('Превышен размер Канбана или отсутствуют колонки.');
  const columns = value.columns.map(columnData);
  const cards = value.cards.map(cardData);
  if (columns.some((column) => !column) || cards.some((card) => !card))
    throw new Error('Некорректная колонка или карточка Канбана.');
  const columnIds = new Set(columns.map(({ id }) => id));
  if (
    columnIds.size !== columns.length ||
    new Set(cards.map(({ id }) => id)).size !== cards.length ||
    cards.some(({ columnId }) => !columnIds.has(columnId))
  )
    throw new Error('Некорректные ссылки и идентификаторы Канбана.');
  return { columns: columns.sort(byOrder), cards: cards.sort(byOrder) };
}

export function cardsByColumn({ columns, cards }) {
  const result = new Map(columns.map(({ id }) => [id, []]));
  for (const card of cards) result.get(card.columnId)?.push(card);
  result.forEach((items) => items.sort(byOrder));
  return result;
}

export function changeKanban(value, action) {
  const { columns, cards } = value;
  const column = (id) => {
    const current = columns.find((item) => item.id === id);
    if (!current) throw new Error('Колонка больше недоступна.');
    return current;
  };
  const card = (id) => {
    const current = cards.find((item) => item.id === id);
    if (!current) throw new Error('Карточка больше недоступна.');
    return current;
  };
  const replace = (items, id, fields) =>
    items.map((item) => (item.id === id ? { ...item, ...fields } : item));
  const append = (items, value) => [
    ...items.map((item, order) => ({ ...item, order })),
    { ...value, order: items.length },
  ];
  let next = value;
  switch (action.type) {
    case 'addColumn':
      next = {
        columns: append(columns, { id: action.id, title: action.title, limit: null }),
        cards,
      };
      break;
    case 'editColumn':
      next = {
        columns: replace(columns, column(action.id).id, {
          ...(action.title !== undefined && { title: action.title }),
          ...(action.limit !== undefined && { limit: action.limit }),
        }),
        cards,
      };
      break;
    case 'deleteColumn':
      if (columns.length === 1 || cards.some((item) => item.columnId === action.id))
        throw new Error('Удалять можно только пустые колонки, сохраняя хотя бы одну.');
      next = { columns: columns.filter((item) => item.id !== column(action.id).id), cards };
      break;
    case 'orderColumn': {
      const start = columns.indexOf(column(action.id));
      const end = start + action.delta;
      if (end < 0 || end >= columns.length) break;
      const ordered = [...columns];
      [ordered[start], ordered[end]] = [ordered[end], ordered[start]];
      next = { columns: ordered.map((item, order) => ({ ...item, order })), cards };
      break;
    }
    case 'addCard': {
      const target = column(action.columnId);
      const { id, title } = action;
      const items = cardsByColumn(value).get(target.id);
      next = {
        columns,
        cards: [
          ...cards.filter((item) => item.columnId !== target.id),
          ...append(items, { id, title, columnId: target.id }),
        ],
      };
      break;
    }
    case 'editCard':
      next = { columns, cards: replace(cards, card(action.id).id, { title: action.title }) };
      break;
    case 'deleteCard':
      next = { columns, cards: cards.filter((item) => item.id !== card(action.id).id) };
      break;
    case 'moveCard': {
      const moving = card(action.id);
      const target = column(action.columnId);
      if (action.beforeId === moving.id) break;
      const items = cardsByColumn(value)
        .get(target.id)
        .filter((item) => item.id !== moving.id);
      const index = action.beforeId ? items.findIndex((item) => item.id === action.beforeId) : -1;
      items.splice(index < 0 ? items.length : index, 0, { ...moving, columnId: target.id });
      const untouched = cards.filter(
        (item) => item.id !== moving.id && item.columnId !== target.id,
      );
      next = {
        columns,
        cards: [...untouched, ...items.map((item, order) => ({ ...item, order }))],
      };
      break;
    }
  }
  return validateKanban(next);
}

// #ENG Positions move together, while text and limits merge as independent properties.
// #RU Позиция меняется целиком, а текст и лимит объединяются независимо от неё.
export function writeKanbanRecord(record, item, former) {
  const { order, columnId } = item;
  if (!former || order !== former.order || columnId !== former.columnId)
    record.set('position', { order, ...(columnId && { columnId }) });
  if (!former || item.title !== former.title) record.set('title', item.title);
  if ('limit' in item && (!former || item.limit !== former.limit)) record.set('limit', item.limit);
}

export function projectKanban(object, maps) {
  if (object?.type !== 'kanban') return object;
  const map = maps.get(object.id);
  if (
    !map ||
    typeof map.entries !== 'function' ||
    map.size > (MAX_KANBAN_COLUMNS + MAX_KANBAN_CARDS) * 2
  )
    return { ...object, kanban: createKanban() };
  let columns = [];
  const cards = [];
  for (const [key, record] of map.entries()) {
    if (key.length > 71 || !record || typeof record.get !== 'function') continue;
    const [kind, id, extra] = key.split(':');
    if (extra !== undefined) continue;
    const position = record.get('position');
    const data = { id, title: record.get('title'), order: position?.order };
    if (kind === 'column') {
      const value = columnData({ ...data, limit: record.get('limit') });
      if (value) columns.push(value);
    } else if (kind === 'card') {
      const value = cardData({ ...data, columnId: position?.columnId });
      if (value) cards.push(value);
    }
  }
  columns = columns.sort(byOrder).slice(0, MAX_KANBAN_COLUMNS);
  if (!columns.length) columns = createKanban().columns;
  const ids = new Set(columns.map(({ id }) => id));
  // #ENG A card added concurrently with column deletion remains in the first surviving column.
  // #RU Карточка, добавленная одновременно с удалением колонки, остаётся в первой доступной колонке.
  const visible = cards
    .sort(byOrder)
    .slice(0, MAX_KANBAN_CARDS)
    .map((card) => (ids.has(card.columnId) ? card : { ...card, columnId: columns[0].id }));
  const kanban = { columns, cards: visible };
  return { ...object, ...kanbanSize(kanban), kanban };
}

export const KANBAN_COLUMN_WIDTH = 214;
export const KANBAN_GAP = 12;
export const MAX_KANBAN_DRAWN_CARDS = 6;

export function kanbanSize(kanban) {
  const counts = [...cardsByColumn(kanban).values()].map((cards) => cards.length);
  const count = Math.max(0, ...counts);
  return {
    width: kanban.columns.length * (KANBAN_COLUMN_WIDTH + KANBAN_GAP) - KANBAN_GAP,
    height:
      80 +
      Math.max(2, Math.min(MAX_KANBAN_DRAWN_CARDS, count)) * 48 +
      (count > MAX_KANBAN_DRAWN_CARDS ? 24 : 0),
  };
}
