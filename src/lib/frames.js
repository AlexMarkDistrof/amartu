// #ENG Capture fully contained objects once at drag start, avoiding double movement in nested frames.
// #RU Фиксируем полностью вложенные объекты в начале перетаскивания, каждый объект перемещается один раз.
import { mindMapBounds } from './mind-map.js';
import { createKanban, kanbanSize } from './kanban.js';

export function frameContents(frame, objects) {
  return objects.filter((object) => {
    if (
      object.id === frame.id ||
      object.isLocked ||
      (object.type === 'arrow' && (object.startObjectId || object.endObjectId))
    )
      return false;
    if (object.type === 'mindmap') {
      const { left, right, top, bottom } = mindMapBounds(object);
      return (
        left >= frame.x &&
        right <= frame.x + frame.width &&
        top >= frame.y &&
        bottom <= frame.y + frame.height
      );
    }
    if (object.type === 'kanban') {
      const { width, height } = kanbanSize(object.kanban ?? createKanban());
      return (
        object.x >= frame.x &&
        object.y >= frame.y &&
        object.x + width <= frame.x + frame.width &&
        object.y + height <= frame.y + frame.height
      );
    }
    const radians = ((object.rotation || 0) * Math.PI) / 180;
    const points = object.points?.length
      ? object.points
      : [0, 0, object.width, 0, object.width, object.height, 0, object.height];
    for (let index = 0; index < points.length; index += 2) {
      const x =
        object.x + points[index] * Math.cos(radians) - points[index + 1] * Math.sin(radians);
      const y =
        object.y + points[index] * Math.sin(radians) + points[index + 1] * Math.cos(radians);
      if (x < frame.x || y < frame.y || x > frame.x + frame.width || y > frame.y + frame.height)
        return false;
    }
    return true;
  });
}
