// #ENG Cache one snapshot per Yjs transaction for consistent React subscriptions.
// #RU Один снимок на транзакцию Yjs обеспечивает согласованные подписки React.
import { useSyncExternalStore } from 'react';
import { boardObjects, documents, kanbans, mindMaps, objectsMap, tables } from '../lib/yjs';

let snapshot = boardObjects().sort((a, b) => a.zIndex - b.zIndex);
const listeners = new Set<() => void>();

function refresh() {
  snapshot = boardObjects().sort((a, b) => a.zIndex - b.zIndex);
  listeners.forEach((listener) => listener());
}
objectsMap.observe(refresh);
mindMaps.observeDeep(refresh);
kanbans.observeDeep(refresh);
tables.observeDeep(refresh);
documents.observeDeep(refresh);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCanvasObjects() {
  return useSyncExternalStore(subscribe, () => snapshot);
}
