export const DEFAULT_BOARD_ID: string;

export function isBoardId(value: unknown): value is string;

export function resolveBoardId(search: string, fallback?: string): string;
