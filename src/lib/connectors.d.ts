import type { CanvasObject } from '../types';
export function objectCornerRadius(object: CanvasObject): number;
export function connectorPoints(
  arrow: CanvasObject,
  objects: Pick<ReadonlyMap<string, CanvasObject>, 'get'>,
): number[];

export function connectorGeometry(
  arrow: CanvasObject,
  objects: Pick<ReadonlyMap<string, CanvasObject>, 'get'>,
): { points: number[]; label: { x: number; y: number } };
