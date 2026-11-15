import type { TableData } from '../types';
export const MAX_SPREADSHEET_BYTES: number;
export function decodeSpreadsheetText(bytes: Uint8Array): string;
export function readCsv(bytes: Uint8Array, title: string, delimiter?: string): TableData;
