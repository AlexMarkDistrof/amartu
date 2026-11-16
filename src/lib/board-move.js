import { connectorPoints } from './connectors.js';
import { frameContents } from './frames.js';
import { groupSelection } from './board-groups.js';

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
  if (projectedObjects?.some((object) => object.groupId)) {
    const byId = new Map(projectedObjects.map((object) => [object.id, object]));
    const lockedGroups = new Set(
      projectedObjects
        .filter((object) => object.groupId && object.isLocked)
        .map((object) => object.groupId),
    );
    const allowed = groupSelection([...movingIds], projectedObjects).filter(
      (id) => !byId.get(id)?.isLocked && !lockedGroups.has(byId.get(id)?.groupId),
    );
    return {
      movingIds: new Set(allowed.includes(anchorId) ? allowed : []),
      detachArrow: selection.length === 1,
    };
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
