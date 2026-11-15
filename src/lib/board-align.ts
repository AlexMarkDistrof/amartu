import type { CanvasObject } from '../types';

export type Alignment = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';

export function canAlign(object: CanvasObject | undefined): object is CanvasObject {
  return Boolean(object && !object.isLocked && !['arrow', 'pen', 'frame'].includes(object.type));
}

export function objectBounds(object: CanvasObject) {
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

export function alignObjects(objects: CanvasObject[], alignment: Alignment): CanvasObject[] {
  const boxes = objects.map(objectBounds);
  const left = Math.min(...boxes.map((box) => box.left));
  const right = Math.max(...boxes.map((box) => box.right));
  const top = Math.min(...boxes.map((box) => box.top));
  const bottom = Math.max(...boxes.map((box) => box.bottom));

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
