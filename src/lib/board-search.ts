import type { CanvasObject } from '../types';
import { visibleMindMapNodes } from './mind-map.js';

export const MAX_SEARCH_QUERY = 120;
export const MAX_SEARCH_RESULTS = 50;

export type ContentMatch =
  { kind: 'block' | 'card' | 'column'; id: string } | { kind: 'cell'; row: number; column: number };

type Location = ContentMatch | { kind: 'branch'; id: string };

export interface BoardSearchResult {
  objectId: string;
  label: string;
  snippet: { before: string; match: string; after: string };
  location?: Location;
}

const typeLabels: Partial<Record<CanvasObject['type'], string>> = {
  sticky: 'Стикер',
  shape: 'Фигура',
  text: 'Текст',
  rect: 'Фигура',
  circle: 'Фигура',
  triangle: 'Фигура',
  diamond: 'Фигура',
  checkbox: 'Задача',
  frame: 'Фрейм',
  arrow: 'Связь',
};

function* entries(object: CanvasObject): Generator<{
  label: string;
  value?: string;
  location?: Location;
}> {
  if (object.type === 'mindmap' && object.mindMapNodes) {
    const nodes = object.mindMapNodes;
    const visible = new Set(visibleMindMapNodes(nodes, nodes.length).map(({ id }) => id));
    for (const { id, text } of nodes) {
      const hidden = !visible.has(id);
      yield {
        label: hidden ? 'Карта идей · свёрнутая ветвь' : 'Карта идей',
        value: text,
        location: { kind: 'branch', id },
      };
    }
  } else if (object.type === 'kanban' && object.kanban) {
    for (const { id, title } of object.kanban.columns)
      yield { label: 'Канбан · колонка', value: title, location: { kind: 'column', id } };
    for (const { id, title } of object.kanban.cards)
      yield { label: 'Канбан · карточка', value: title, location: { kind: 'card', id } };
  } else if (object.type === 'table' && object.table) {
    const { title, rows } = object.table;
    yield { label: 'Таблица', value: title };
    for (const [row, cells] of rows.entries()) {
      for (const [column, value] of cells.entries())
        yield {
          label: `${title} · строка ${row + 1}, столбец ${column + 1}`,
          value,
          location: { kind: 'cell', row, column },
        };
    }
  } else if (object.type === 'document' && object.document) {
    const { title, blocks } = object.document;
    yield { label: 'Документ', value: title };
    for (const { id, text } of blocks)
      yield { label: title, value: text, location: { kind: 'block', id } };
  } else {
    const label = typeLabels[object.type];
    if (typeof label === 'string')
      yield { label, value: object.type === 'arrow' ? object.connectorLabel : object.text };
  }
}

const comparable = (text: string) => text.toLowerCase().replace(/ё/g, 'е');
const oneLine = (text: string) => text.trim().replace(/\s+/g, ' ');

export function searchBoard(objects: readonly CanvasObject[], query: string) {
  const term = comparable(oneLine(query.slice(0, MAX_SEARCH_QUERY)));
  const results: BoardSearchResult[] = [];
  if (!term) return { results, more: false };
  for (const object of objects) {
    for (const { label, value, location } of entries(object)) {
      if (typeof value !== 'string' || !value) continue;
      const line = oneLine(value);
      const start = comparable(line).indexOf(term);
      if (start < 0) continue;
      if (results.length === MAX_SEARCH_RESULTS) return { results, more: true };
      const end = start + term.length;
      results.push({
        objectId: object.id,
        label,
        location,
        snippet: {
          before: (start > 42 ? '…' : '') + line.slice(Math.max(0, start - 42), start),
          match: line.slice(start, end),
          after: line.slice(end, end + 64) + (end + 64 < line.length ? '…' : ''),
        },
      });
    }
  }
  return { results, more: false };
}

function revealSearchMatch(element: HTMLElement | null) {
  if (!element) return;
  requestAnimationFrame(() => {
    if (element.isConnected) element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

export function searchMatchProps(matches: boolean) {
  return matches ? { ref: revealSearchMatch, 'data-board-search-match': '' } : {};
}
