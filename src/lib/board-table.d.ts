import type { CanvasObject, TableData } from '../types';
import type * as Y from 'yjs';

export const TABLES_KEY: string;
export const MAX_TABLE_ROWS: number;
export const MAX_TABLE_COLUMNS: number;
export const MAX_TABLE_CELLS: number;
export const MAX_CELL_LENGTH: number;
export const TABLE_PREVIEW_ROWS: number;
export const TABLE_PREVIEW_COLUMNS: number;
export const TABLE_COLUMN_WIDTH: number;
export const TABLE_ROW_HEIGHT: number;
export const TABLE_HEADER_HEIGHT: number;
export const TABLE_FOOTER_HEIGHT: number;
export function tableTitle(value: string): string;
export function validateTableDimensions(rows: number, columns: number): void;
export function validateCell(value: unknown): string;
export function validateTable(value: unknown): TableData;
export function makeTable(title: string, rows: string[][]): TableData;
export function emptyTable(): TableData;
export function tableSize(table: TableData): { width: number; height: number };
export function writeTable(map: Y.Map<unknown>, table: TableData): void;
export type TableAxis = 'row' | 'column';
export type TableStructureAction =
  | { kind: 'insert'; axis: TableAxis; target: string; side: 'before' | 'after'; id: string }
  | { kind: 'remove'; axis: TableAxis; target: string }
  | { kind: 'sort'; column: string; direction: 'ascending' | 'descending'; keepHeader: boolean };
type AxisRecord = { id: string; age: number; rank: number; fallback: boolean };
export type TableLayout = {
  row: AxisRecord[];
  column: AxisRecord[];
  overflow: Record<TableAxis, number>;
  age: number;
};
export function tableLayout(map: Y.Map<unknown>): TableLayout;
export function readTable(map: Y.Map<unknown>, layout?: TableLayout): TableData;
export function changeTableCell(
  map: Y.Map<unknown>,
  rowId: string,
  columnId: string,
  initial: string,
  text: string,
): void;
export function changeTableStructure(map: Y.Map<unknown>, action: TableStructureAction): void;
export function projectTable(object: CanvasObject, tables: Y.Map<Y.Map<unknown>>): CanvasObject;
