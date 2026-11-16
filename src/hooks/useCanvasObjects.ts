import { useSyncExternalStore } from 'react';
import { createBoardObjectStore } from '../lib/board-object-store.js';
import { ydoc } from '../lib/yjs';

const store = createBoardObjectStore(ydoc);
export const getCanvasObject = store.getObject;

export function useCanvasObjects() {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useCanvasObject(id: string | null) {
  return useSyncExternalStore(store.subscribe, () => (id ? store.getObject(id) : undefined));
}
