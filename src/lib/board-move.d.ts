import type { CanvasObject } from '../types';

type BoardObjects = {
  get(id: string): CanvasObject | undefined;
  values(): Iterable<CanvasObject>;
};

export type MoveSelection = { movingIds: Set<string>; detachArrow: boolean };

export function moveSelection(
  anchorId: string,
  selectedIds: string[],
  objects: BoardObjects,
  projectedObjects?: CanvasObject[],
): MoveSelection;

export function moveObjects(
  gesture: MoveSelection,
  objects: BoardObjects,
  delta: { x: number; y: number },
  geometry?: Pick<BoardObjects, 'get'>,
): Map<string, CanvasObject>;
