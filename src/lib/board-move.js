import { connectorPoints } from './connectors.js';
import { frameContents } from './frames.js';

export function moveSelection(anchorId, selectedIds, objects, projectedObjects) {
  const selection = selectedIds.includes(anchorId) ? selectedIds : [anchorId];
  const movingIds = new Set();
  let allObjects;
  for (const id of selection) {
    const object = objects.get(id);
    if (!object || object.isLocked) continue;
    movingIds.add(id);
    if (object.type === 'frame') {
      allObjects ??= projectedObjects ?? Array.from(objects.values());
      for (const child of frameContents(object, allObjects)) movingIds.add(child.id);
    }
  }
  return { movingIds, detachArrow: selection.length === 1 };
}

export function moveObjects(gesture, objects, { x, y }, geometry = objects) {
  const updates = new Map();
  if (!x && !y) return updates;
  for (const id of gesture.movingIds) {
    const object = objects.get(id);
    if (!object || object.isLocked) continue;
    const moved = { ...object, x: object.x + x, y: object.y + y };
    if (gesture.detachArrow && object.type === 'arrow') {
      moved.points = connectorPoints(object, geometry);
      delete moved.startObjectId;
      delete moved.endObjectId;
    }
    updates.set(id, moved);
  }
  return updates;
}
