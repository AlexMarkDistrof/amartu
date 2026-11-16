import type { CanvasObject } from '../types';

export const OBJECT_GROUPS_KEY: 'object-groups';
export const OBJECT_LAYERS_KEY: 'object-layers';
export function isGroupId(value: unknown): value is string;
export function withObjectGroup(
  object: CanvasObject,
  groups: { get(id: string): unknown },
): CanvasObject;
export function groupSelection(ids: readonly string[], objects: readonly CanvasObject[]): string[];
export function layerIndex(object: CanvasObject, layers: { get(id: string): unknown }): number;
export type LayerDirection = 'front' | 'forward' | 'backward' | 'back';
export const layerActions: readonly (readonly [LayerDirection, string])[];
export function layerChanges(
  objects: readonly CanvasObject[],
  ids: readonly string[],
  direction: LayerDirection,
): Map<string, number>;
export function remapGroupIds(
  objects: readonly CanvasObject[],
  newId: () => string,
): Map<string, string>;
