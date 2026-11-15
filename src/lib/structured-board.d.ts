import type { CanvasObject } from '../types';
export function projectBoardObject<T extends CanvasObject | undefined>(
  object: T,
  document: { getMap(name: string): { get(id: string): unknown } },
): T;
