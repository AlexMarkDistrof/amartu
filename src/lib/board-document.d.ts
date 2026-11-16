import type * as Y from 'yjs';
import type { BoardDocument, CanvasObject, DocumentBlock, DocumentPreview } from '../types';

export const DOCUMENTS_KEY: string;
export const DOCUMENT_SIZE: Readonly<{ width: number; height: number }>;
export const MAX_DOCUMENT_BLOCKS: number;
export const MAX_DOCUMENT_TITLE: number;
export const MAX_BLOCK_TEXT: number;
export const MAX_DOCUMENT_LINK: number;
export const MAX_LIST_ITEMS: number;
export type DocumentAction =
  | { kind: 'rename'; initial: string; title: string }
  | { kind: 'insert'; after?: string; block: DocumentBlock }
  | { kind: 'update'; id: string; initial: DocumentBlock; block: DocumentBlock }
  | { kind: 'remove'; id: string };
export function emptyDocument(): BoardDocument;
export function documentUrl(input: unknown): string;
export function documentListItems(text: string): string[];
export function validateDocument(value: unknown): BoardDocument;
export function previewDocument(value: BoardDocument): DocumentPreview;
export function writeDocument(
  map: Y.Map<unknown>,
  value: BoardDocument,
  createMap: () => Y.Map<unknown>,
): void;
export function readDocumentState(map: Y.Map<unknown>): {
  document: BoardDocument;
  pending: number;
};
export function changeDocument(
  map: Y.Map<unknown>,
  action: DocumentAction,
  createMap: () => Y.Map<unknown>,
): void;
export function projectDocument(
  object: CanvasObject,
  documents: { get(id: string): unknown },
): CanvasObject;
