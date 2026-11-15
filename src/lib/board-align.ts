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

export function canAlign(object: CanvasObject | undefined): object is CanvasObject {
  return Boolean(
    object &&
    !object.isLocked &&
    !['arrow', 'pen', 'frame', 'mindmap', 'kanban'].includes(object.type),
  );
}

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

export function alignObjects(objects: CanvasObject[], alignment: Alignment): CanvasObject[] {
  if (objects.length < 2) return objects;
  const boxes = objects.map(objectBounds);
  const { left, right, top, bottom } = selectionBounds(boxes);

  return objects.map((object, index) => {
    const box = boxes[index];
    switch (alignment) {
      case 'left':
        return { ...object, x: object.x + (left - box.left) };
      case 'center-x':
        return { ...object, x: object.x + (left + right - box.left - box.right) / 2 };
      case 'right':
        return { ...object, x: object.x + (right - box.right) };
      case 'top':
        return { ...object, y: object.y + (top - box.top) };
      case 'center-y':
        return { ...object, y: object.y + (top + bottom - box.top - box.bottom) / 2 };
      case 'bottom':
        return { ...object, y: object.y + (bottom - box.bottom) };
    }
  });
}
