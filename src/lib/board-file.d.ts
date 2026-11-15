import type { CanvasObject } from '../types';

export const MAX_BOARD_FILE_BYTES: number;
export const MAX_CONNECTOR_LABEL_LENGTH: number;
export function validateBoardObject(value: unknown): CanvasObject;
export function parseBoardFile(text: string): CanvasObject[];
export function serializeBoardFile(boardId: string, objects: CanvasObject[]): string;
