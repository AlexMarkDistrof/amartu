import type { CanvasObject } from '../types';

export function presentationFrames(objects: readonly CanvasObject[]) {
  return objects
    .filter(
      (object) =>
        object.type === 'frame' &&
        [object.x, object.y, object.width, object.height, object.zIndex].every(
          (value) => Number.isFinite(value) && Math.abs(value) <= 10_000_000,
        ) &&
        object.width > 0 &&
        object.height > 0,
    )
    .sort((a, b) => a.zIndex - b.zIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function frameViewport(frame: CanvasObject, width: number, height: number) {
  const availableWidth = Math.max(1, width - 48);
  const availableHeight = Math.max(1, height - 176);
  const scale = Math.min(5, availableWidth / frame.width, availableHeight / frame.height);
  return {
    scale,
    stagePos: {
      x: (width - frame.width * scale) / 2 - frame.x * scale,
      y: 80 + (availableHeight - frame.height * scale) / 2 - frame.y * scale,
    },
  };
}
