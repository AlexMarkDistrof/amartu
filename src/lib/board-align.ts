import type { CanvasObject } from '../types';
import { mindMapBounds } from './mind-map.js';
import { createKanban, kanbanSize } from './kanban.js';

export type Alignment = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';

export const alignmentActions: readonly (readonly [Alignment, string])[] = [
  ['left', 'По левому краю'],
  ['center-x', 'По центру по горизонтали'],
  ['right', 'По правому краю'],
  ['top', 'По верхнему краю'],
  ['center-y', 'По центру по вертикали'],
  ['bottom', 'По нижнему краю'],
];

export function objectBounds(object: CanvasObject) {
  if (object.type === 'mindmap') return mindMapBounds(object);
  if (object.type === 'kanban') {
    const { width, height } = kanbanSize(object.kanban ?? createKanban());
    return { left: object.x, right: object.x + width, top: object.y, bottom: object.y + height };
  }
  const angle = ((object.rotation || 0) * Math.PI) / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const xs = [0, object.width * c, -object.height * s, object.width * c - object.height * s];
  const ys = [0, object.width * s, object.height * c, object.width * s + object.height * c];
  return {
    left: object.x + Math.min(...xs),
    right: object.x + Math.max(...xs),
    top: object.y + Math.min(...ys),
    bottom: object.y + Math.max(...ys),
  };
}

export function selectionBounds(boxes: ReturnType<typeof objectBounds>[]) {
  return boxes.reduce((bounds, box) => ({
    left: Math.min(bounds.left, box.left),
    right: Math.max(bounds.right, box.right),
    top: Math.min(bounds.top, box.top),
    bottom: Math.max(bounds.bottom, box.bottom),
  }));
}

export function alignmentTargets(objects: CanvasObject[]) {
  const targets = new Map<string, CanvasObject[]>();
  for (const object of objects) {
    const key = object.groupId ? `group:${object.groupId}` : `object:${object.id}`;
    const members = targets.get(key);
    if (members) members.push(object);
    else targets.set(key, [object]);
  }
  return Array.from(targets.values()).filter((members) =>
    members.every((object) => !object.isLocked && !['arrow', 'pen', 'frame'].includes(object.type)),
  );
}

export function alignObjects(objects: CanvasObject[], alignment: Alignment) {
  const targets = alignmentTargets(objects);
  if (targets.length < 2) return [];
  const boxes = targets.map((members) => selectionBounds(members.map(objectBounds)));
  const { left, right, top, bottom } = selectionBounds(boxes);

  return targets.flatMap((members, index) => {
    const box = boxes[index];
    let dx = 0;
    let dy = 0;
    switch (alignment) {
      case 'left':
        dx = left - box.left;
        break;
      case 'center-x':
        dx = (left + right - box.left - box.right) / 2;
        break;
      case 'right':
        dx = right - box.right;
        break;
      case 'top':
        dy = top - box.top;
        break;
      case 'center-y':
        dy = (top + bottom - box.top - box.bottom) / 2;
        break;
      case 'bottom':
        dy = bottom - box.bottom;
        break;
    }
    return dx || dy ? members.map(({ id, x, y }) => ({ id, x: x + dx, y: y + dy })) : [];
  });
}
