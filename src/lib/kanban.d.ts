import type { CanvasObject, KanbanCard, KanbanColumn, KanbanData } from '../types';
export const KANBANS_KEY: 'kanbans';
export const MAX_KANBAN_COLUMNS: number;
export const MAX_KANBAN_CARDS: number;
export const MAX_COLUMN_TITLE: number;
export const MAX_CARD_TITLE: number;
export const KANBAN_COLUMN_WIDTH: number;
export const KANBAN_GAP: number;
export const MAX_KANBAN_DRAWN_CARDS: number;
export type KanbanAction =
  | { type: 'addColumn'; id: string; title: string }
  | { type: 'editColumn'; id: string; title?: string; limit?: number | null }
  | { type: 'deleteColumn'; id: string }
  | { type: 'orderColumn'; id: string; delta: -1 | 1 }
  | { type: 'addCard'; id: string; title: string; columnId: string }
  | { type: 'editCard'; id: string; title: string }
  | { type: 'deleteCard'; id: string }
  | { type: 'moveCard'; id: string; columnId: string; beforeId?: string };
export function createKanban(example?: boolean): KanbanData;
export function validateKanban(value: unknown): KanbanData;
export function cardsByColumn(kanban: KanbanData): Map<string, KanbanCard[]>;
export function changeKanban(kanban: KanbanData, action: KanbanAction): KanbanData;
export function writeKanbanRecord(
  record: { set(key: string, value: unknown): unknown },
  item: KanbanColumn | KanbanCard,
  former?: KanbanColumn | KanbanCard,
): void;
export function projectKanban(
  object: CanvasObject,
  maps: { get(id: string): unknown },
): CanvasObject;
export function kanbanSize(kanban: KanbanData): { width: number; height: number };
