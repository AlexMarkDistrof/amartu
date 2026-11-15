function rotate(x, y, angle) {
  const radians = (angle * Math.PI) / 180;
  return {
    x: x * Math.cos(radians) - y * Math.sin(radians),
    y: x * Math.sin(radians) + y * Math.cos(radians),
  };
}

function center(object) {
  const offset = rotate(object.width / 2, object.height / 2, object.rotation || 0);
  return { x: object.x + offset.x, y: object.y + offset.y };
}

function edge(object, towards) {
  const origin = center(object);
  const direction = rotate(towards.x - origin.x, towards.y - origin.y, -(object.rotation || 0));
  const halfWidth = Math.max(object.width / 2, 0.001);
  const halfHeight = Math.max(object.height / 2, 0.001);
  const x = Math.abs(direction.x) / halfWidth;
  const y = Math.abs(direction.y) / halfHeight;
  let ratio = Math.max(x, y);
  if (object.type === 'circle') ratio = Math.hypot(x, y);
  if (object.type === 'diamond') ratio = x + y;
  if (!ratio) return origin;
  const offset = rotate(direction.x / ratio, direction.y / ratio, object.rotation || 0);
  return { x: origin.x + offset.x, y: origin.y + offset.y };
}

// #ENG Resolve bindings at render time so moving a node does not rewrite every connected arrow.
// #RU Рассчитываем привязки при отрисовке, перемещение узла не перезаписывает все его стрелки.
export function connectorPoints(arrow, objects) {
  const points = arrow.points || [0, 0, 0, 0];
  const startObject = objects.get(arrow.startObjectId);
  const endObject = objects.get(arrow.endObjectId);
  const start = startObject
    ? center(startObject)
    : { x: arrow.x + points[0], y: arrow.y + points[1] };
  const end = endObject ? center(endObject) : { x: arrow.x + points[2], y: arrow.y + points[3] };
  const from = startObject ? edge(startObject, end) : start;
  const to = endObject ? edge(endObject, start) : end;
  return [from.x - arrow.x, from.y - arrow.y, to.x - arrow.x, to.y - arrow.y];
}
