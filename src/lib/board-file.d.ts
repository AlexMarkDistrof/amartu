import type { CanvasObject } from '../types';

export const MAX_BOARD_FILE_BYTES: number;
export function parseBoardFile(text: string): CanvasObject[];
export function serializeBoardFile(boardId: string, objects: CanvasObject[]): string;
