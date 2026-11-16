import type { Doc } from 'yjs';
import type { CanvasObject } from '../types';

export function createBoardObjectStore(doc: Doc): {
  getSnapshot(): CanvasObject[];
  getObject(id: string): CanvasObject | undefined;
  subscribe(listener: () => void): () => void;
};
