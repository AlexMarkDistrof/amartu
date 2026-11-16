export const OBJECT_GROUPS_KEY = 'object-groups';
export const OBJECT_LAYERS_KEY = 'object-layers';
const groupIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isGroupId(value) {
  return typeof value === 'string' && groupIdPattern.test(value);
}

export function withObjectGroup(object, groups) {
  const value = groups.get(object.id);
  if (isGroupId(value)) return { ...object, groupId: value.toLowerCase() };
  if (object.groupId === undefined) return object;
  const { groupId, ...plain } = object;
  return plain;
}

export function groupSelection(ids, objects) {
  const selected = new Set(ids);
  const groups = new Set();
  for (const object of objects)
    if (selected.has(object.id) && object.groupId) groups.add(object.groupId);
  return objects
    .filter((object) => selected.has(object.id) || groups.has(object.groupId))
    .map((object) => object.id);
}

export function layerIndex(object, layers) {
  const rank = layers.get(object.id);
  return Number.isFinite(rank) && Math.abs(rank) <= 10_000_000 ? rank : object.zIndex;
}

export const layerActions = [
  ['front', 'На передний план'],
  ['forward', 'На слой вперёд'],
  ['backward', 'На слой назад'],
  ['back', 'На задний план'],
];

export function layerChanges(objects, ids, direction) {
  const selected = new Set(ids);
  const changes = new Map();
  for (const isFrame of [true, false]) {
    const original = objects
      .filter((object) => (object.type === 'frame') === isFrame)
      .sort((a, b) => a.zIndex - b.zIndex);
    const isSelected = (object) => selected.has(object.id);
    if (!original.some(isSelected)) continue;
    let ordered;
    if (direction === 'front' || direction === 'back') {
      const moving = original.filter(isSelected);
      const stationary = original.filter((object) => !isSelected(object));
      ordered = direction === 'front' ? [...stationary, ...moving] : [...moving, ...stationary];
    } else {
      ordered = [...original];
      const step = direction === 'forward' ? 1 : -1;
      for (let i = step === 1 ? ordered.length - 2 : 1; i >= 0 && i < ordered.length; i -= step) {
        const neighbor = ordered[i + step];
        if (neighbor && isSelected(ordered[i]) && !isSelected(neighbor))
          [ordered[i], ordered[i + step]] = [neighbor, ordered[i]];
      }
    }
    if (ordered.every((object, i) => object === original[i])) continue;
    const canReuse = original.every(
      (object, i) =>
        Number.isFinite(object.zIndex) && (!i || object.zIndex > original[i - 1].zIndex),
    );
    ordered.forEach((object, i) => {
      const zIndex = canReuse ? original[i].zIndex : i;
      if (zIndex !== object.zIndex) changes.set(object.id, zIndex);
    });
  }
  return changes;
}

export function remapGroupIds(objects, newId) {
  const counts = new Map();
  for (const { groupId } of objects)
    if (isGroupId(groupId)) counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  return new Map(
    Array.from(counts)
      .filter(([, count]) => count > 1)
      .map(([id]) => [id, newId()]),
  );
}
