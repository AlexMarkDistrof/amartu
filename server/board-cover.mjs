import { Y } from './yjs.mjs';
import { loadBoardDocument } from './board-persistence.mjs';
import { validateBoardObject } from '../src/lib/board-file.js';
import { connectorPoints } from '../src/lib/connectors.js';
import { visibleMindMapNodes } from '../src/lib/mind-map.js';
import { cardsByColumn } from '../src/lib/kanban.js';
import { projectBoardObject } from '../src/lib/structured-board.js';
import { TABLE_PREVIEW_COLUMNS, TABLE_PREVIEW_ROWS } from '../src/lib/board-table.js';
import { previewDocument } from '../src/lib/board-document.js';
import { layerIndex, OBJECT_LAYERS_KEY } from '../src/lib/board-groups.js';

const MAX_COVERS = 64;
const MAX_OBJECTS = 120;
const MAX_POINTS = 128;
const covers = new Map();

export function discardBoardCover(boardId) {
  for (const key of covers.keys()) {
    if (key.startsWith(`${boardId}:`)) covers.delete(key);
  }
}

function projectObject(object) {
  try {
    const { tags, comments, groupId, ...appearance } = object;
    const valid = validateBoardObject(appearance);
    if (valid.text) valid.text = valid.text.slice(0, 200);
    return valid;
  } catch {
    return null;
  }
}

function samplePoints(points) {
  const count = points.length / 2;
  if (count <= MAX_POINTS) return points;
  return Array.from({ length: MAX_POINTS }, (_, index) => {
    const offset = 2 * Math.round((index * (count - 1)) / (MAX_POINTS - 1));
    return points.slice(offset, offset + 2);
  }).flat();
}

async function renderData(pool, boardId, revision) {
  const document = new Y.Doc();
  try {
    await loadBoardDocument(pool, document, boardId, revision);
    const objects = document.getMap('objects');
    const layers = document.getMap(OBJECT_LAYERS_KEY);
    const project = (object) => projectObject(projectBoardObject(object, document));
    const candidates = Array.from(objects.values())
      .filter((object) => Number.isFinite(object?.zIndex))
      .sort((a, b) => layerIndex(a, layers) - layerIndex(b, layers));
    const visible = [];
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      const object = project(candidates[index]);
      if (object) visible.push(object);
      if (visible.length === MAX_OBJECTS) break;
    }
    return visible.reverse().map((object) => {
      if (object.type === 'pen') return { ...object, points: samplePoints(object.points) };
      if (object.type === 'mindmap')
        return {
          ...object,
          mindMapNodes: visibleMindMapNodes(object.mindMapNodes, 24).map((node) => ({
            ...node,
            linkedObjectIds: undefined,
          })),
        };
      if (object.type === 'kanban') {
        const columns = object.kanban.columns.slice(0, 4);
        const items = cardsByColumn(object.kanban);
        return {
          ...object,
          kanban: { columns, cards: columns.flatMap(({ id }) => items.get(id).slice(0, 3)) },
        };
      }
      if (object.type === 'table') {
        const { title, rows } = object.table;
        return {
          ...object,
          table: {
            title,
            rows: rows
              .slice(0, TABLE_PREVIEW_ROWS)
              .map((row) => row.slice(0, TABLE_PREVIEW_COLUMNS)),
          },
        };
      }
      if (object.type === 'document') {
        const { document, ...preview } = object;
        return { ...preview, documentPreview: previewDocument(document) };
      }
      if (object.type !== 'arrow') return object;
      const { startObjectId, endObjectId, ...arrow } = object;
      return {
        ...arrow,
        points: connectorPoints(object, { get: (id) => project(objects.get(id)) }),
      };
    });
  } finally {
    document.destroy();
  }
}

export async function getBoardCover(pool, boardId, revision) {
  if (revision === '0') return [];
  const key = `${boardId}:${revision}`;
  const cached = covers.get(key);
  const cover = cached ?? renderData(pool, boardId, revision);
  covers.delete(key);
  covers.set(key, cover);
  if (covers.size > MAX_COVERS) covers.delete(covers.keys().next().value);
  try {
    return await cover;
  } catch (error) {
    if (covers.get(key) === cover) covers.delete(key);
    throw error;
  }
}
