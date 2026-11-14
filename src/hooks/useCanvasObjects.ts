// #ENG Cache one snapshot per Yjs transaction for consistent React subscriptions.
// #RU Один снимок на транзакцию Yjs обеспечивает согласованные подписки React.
import { useSyncExternalStore } from 'react';
import { objectsMap } from '../lib/yjs';

let snapshot = Array.from(objectsMap.values()).sort((a, b) => a.zIndex - b.zIndex);
const listeners = new Set<() => void>();

objectsMap.observe(() => {
  snapshot = Array.from(objectsMap.values()).sort((a, b) => a.zIndex - b.zIndex);
  listeners.forEach((listener) => listener());
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCanvasObjects() {
  return useSyncExternalStore(subscribe, () => snapshot);
}
