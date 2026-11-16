import type { CanvasObject } from '../types';
import { objectBounds, selectionBounds } from './board-align';
import { objectPath, pathBounds } from './board-geometry';
import { layoutMindMap } from './mind-map.js';

export const MINIMAP_WIDTH = 216;
export const MINIMAP_HEIGHT = 132;
const PADDING = 9;

type Bounds = ReturnType<typeof objectBounds>;
type Point = { x: number; y: number };
type Mark =
  | { kind: 'frame' | 'object'; bounds: Bounds; color?: string }
  | { kind: 'line'; bounds: Bounds; origin: Point; points: number[]; color?: string };

const colorPattern = /^#[\da-f]{6}$/i;

function overviewColor(color: string | undefined) {
  return typeof color === 'string' && colorPattern.test(color) ? color : undefined;
}

export function boardOverview(objects: readonly CanvasObject[]) {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const frames: Mark[] = [];
  const content: Mark[] = [];
  function add(mark: Mark) {
    if (
      Object.values(mark.bounds).every(
        (value) => typeof value === 'number' && Number.isSafeInteger(Math.trunc(value)),
      )
    )
      (mark.kind === 'frame' ? frames : content).push(mark);
  }

  for (const object of objects) {
    if (object.type === 'mindmap') {
      for (const { x, y, width, height } of layoutMindMap(object.mindMapNodes).nodes) {
        const left = object.x + x;
        const top = object.y + y;
        add({ kind: 'object', bounds: { left, right: left + width, top, bottom: top + height } });
      }
      continue;
    }
    const points = objectPath(object, byId);
    const bounds = pathBounds(object, points);
    if (points && bounds) {
      add({
        kind: 'line',
        bounds,
        origin: { x: object.x, y: object.y },
        points,
        color: overviewColor(object.strokeColor ?? object.color),
      });
    } else {
      add({
        kind: object.type === 'frame' ? 'frame' : 'object',
        bounds: objectBounds(object),
        color: overviewColor(object.color),
      });
    }
  }
  const marks = [...frames, ...content];
  return { marks, bounds: marks.length ? selectionBounds(marks.map((mark) => mark.bounds)) : null };
}

export function visibleBoardArea(position: Point, zoom: number, width: number, height: number) {
  return {
    left: -position.x / zoom,
    top: -position.y / zoom,
    right: (width - position.x) / zoom,
    bottom: (height - position.y) / zoom,
  };
}

export function minimapProjection(content: Bounds | null, visible: Bounds) {
  const area = content ? selectionBounds([content, visible]) : visible;
  const width = Math.max(1, area.right - area.left);
  const height = Math.max(1, area.bottom - area.top);
  const scale = Math.min(
    (MINIMAP_WIDTH - 2 * PADDING) / width,
    (MINIMAP_HEIGHT - 2 * PADDING) / height,
  );
  return {
    scale,
    left: area.left - (MINIMAP_WIDTH / scale - width) / 2,
    top: area.top - (MINIMAP_HEIGHT / scale - height) / 2,
  };
}
