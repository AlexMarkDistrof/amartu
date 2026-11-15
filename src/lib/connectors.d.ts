import type { CanvasObject } from '../types';
export function connectorPoints(
  arrow: CanvasObject,
  objects: Pick<ReadonlyMap<string, CanvasObject>, 'get'>,
): number[];
