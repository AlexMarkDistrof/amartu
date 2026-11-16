import { DOCUMENTS_KEY } from './board-document.js';
import { TABLES_KEY } from './board-table.js';
import { KANBANS_KEY } from './kanban.js';
import { MIND_MAPS_KEY } from './mind-map.js';
import { OBJECT_GROUPS_KEY, OBJECT_LAYERS_KEY } from './board-groups.js';
import { projectBoardObject } from './structured-board.js';

export function createBoardObjectStore(doc) {
  const objects = doc.getMap('objects');
  const roots = [
    objects,
    ...[
      MIND_MAPS_KEY,
      KANBANS_KEY,
      TABLES_KEY,
      DOCUMENTS_KEY,
      OBJECT_GROUPS_KEY,
      OBJECT_LAYERS_KEY,
    ].map((key) => doc.getMap(key)),
  ];
  const projected = new Map();
  const listeners = new Set();
  const dirtyByTransaction = new WeakMap();

  function refresh(id) {
    const object = objects.get(id);
    if (!object) return projected.delete(id);
    const next = projectBoardObject(object, doc);
    if (next === projected.get(id)) return false;
    projected.set(id, next);
    return true;
  }

  function sortedSnapshot() {
    return Array.from(objects.keys(), (id) => projected.get(id))
      .filter(Boolean)
      .sort((a, b) => a.zIndex - b.zIndex);
  }

  for (const id of objects.keys()) refresh(id);
  let snapshot = sortedSnapshot();

  // Collect changes across all roots before projecting their final transaction state.
  for (const root of roots) {
    root.observeDeep((events, transaction) => {
      let dirty = dirtyByTransaction.get(transaction);
      if (!dirty) dirtyByTransaction.set(transaction, (dirty = new Set()));
      for (const event of events) {
        if (event.target === root) {
          for (const id of event.keysChanged) dirty.add(id);
        } else {
          const [id] = event.path;
          if (typeof id === 'string') dirty.add(id);
        }
      }
    });
  }

  doc.on('afterTransaction', (transaction) => {
    const dirty = dirtyByTransaction.get(transaction);
    if (!dirty) return;
    dirtyByTransaction.delete(transaction);
    let changed = false;
    for (const id of dirty) changed = refresh(id) || changed;
    if (!changed) return;
    snapshot = sortedSnapshot();
    listeners.forEach((listener) => listener());
  });

  return {
    getSnapshot: () => snapshot,
    getObject: (id) => projected.get(id),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
