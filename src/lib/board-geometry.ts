import type { CanvasObject } from '../types';
import { connectorGeometry } from './connectors.js';

export function objectPath(
  object: CanvasObject,
  objects: Pick<ReadonlyMap<string, CanvasObject>, 'get'>,
) {
  if (object.type === 'arrow') return connectorGeometry(object, objects).points;
  if (object.type === 'pen') return object.points;
}

export function pathBounds({ x, y }: { x: number; y: number }, points?: number[]) {
  if (!Array.isArray(points) || points.length < 2 || points.length % 2) return undefined;
  let left = points[0];
  let right = left;
  let top = points[1];
  let bottom = top;
  if (!Number.isFinite(left) || !Number.isFinite(top)) return undefined;
  for (let i = 2; i < points.length; i += 2) {
    const px = points[i];
    const py = points[i + 1];
    if (!Number.isFinite(px) || !Number.isFinite(py)) return undefined;
    left = Math.min(left, px);
    right = Math.max(right, px);
    top = Math.min(top, py);
    bottom = Math.max(bottom, py);
  }
  return { left: x + left, right: x + right, top: y + top, bottom: y + bottom };
}
