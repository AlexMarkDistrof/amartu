import type { TableData } from '../types';
export function listXlsxSheets(bytes: Uint8Array): Promise<string[]>;
export function readXlsxSheet(bytes: Uint8Array, index: number): Promise<TableData>;
