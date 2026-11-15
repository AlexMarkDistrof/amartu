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

export function objectCornerRadius(object) {
  if (!['sticky', 'rect', 'shape'].includes(object.type)) return 0;
  const fallback = object.type === 'sticky' ? 4 : 8;
  const radius = Number.isFinite(object.cornerRadius) ? object.cornerRadius : fallback;
  return Math.max(0, Math.min(object.width / 2, object.height / 2, 32, radius));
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
  if (object.type === 'triangle') {
    const vertical = direction.y / halfHeight;
    ratio = Math.max(vertical, 2 * x - vertical);
  }
  if (!ratio) return origin;
  let distance = 1 / ratio;
  const radius = objectCornerRadius(object);
  if (radius) {
    const dx = Math.abs(direction.x);
    const dy = Math.abs(direction.y);
    const cx = halfWidth - radius;
    const cy = halfHeight - radius;
    if (dx * distance > cx && dy * distance > cy) {
      // #ENG Intersect the ray with the circular corner where it leaves the rounded rectangle.
      // #RU На скруглённом углу находим точку, где луч выходит из дуги.
      const lengthSquared = dx * dx + dy * dy;
      const projection = dx * cx + dy * cy;
      const discriminant = projection ** 2 - lengthSquared * (cx * cx + cy * cy - radius ** 2);
      if (discriminant >= 0) distance = (projection + Math.sqrt(discriminant)) / lengthSquared;
    }
  }
  const offset = rotate(direction.x * distance, direction.y * distance, object.rotation || 0);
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

export function connectorGeometry(arrow, objects) {
  const [x1, y1, x2, y2] = connectorPoints(arrow, objects);
  const label = { x: x1 + (x2 - x1) / 2, y: y1 + (y2 - y1) / 2 };
  if (arrow.connectorRoute !== 'elbow' || x1 === x2 || y1 === y2) {
    return { points: [x1, y1, x2, y2], label };
  }
  const points =
    Math.abs(x2 - x1) >= Math.abs(y2 - y1)
      ? [x1, y1, label.x, y1, label.x, y2, x2, y2]
      : [x1, y1, x1, label.y, x2, label.y, x2, y2];
  return { points, label };
}
