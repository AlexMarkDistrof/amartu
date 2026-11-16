import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import type { CanvasObject } from '../types';
import { syncConfig } from './config';
import { STORAGE_MESSAGE, encodeStorageMessage, readStoragePayload } from './storage-protocol.js';
import { alignObjects, type Alignment } from './board-align';
import { canChangeFill, objectColors } from './board-appearance';
import {
  changeKanban,
  createKanban,
  KANBANS_KEY,
  projectKanban,
  writeKanbanRecord,
  type KanbanAction,
} from './kanban.js';
import { projectBoardObject } from './structured-board.js';
import {
  groupSelection,
  isGroupId,
  layerChanges,
  layerIndex,
  OBJECT_GROUPS_KEY,
  OBJECT_LAYERS_KEY,
  withObjectGroup,
  type LayerDirection,
} from './board-groups.js';
import { generateUUID } from '../utils/uuid';
import {
  DOCUMENTS_KEY,
  DOCUMENT_SIZE,
  changeDocument,
  writeDocument,
  type DocumentAction,
} from './board-document.js';
import {
  TABLES_KEY,
  changeTableCell,
  changeTableStructure,
  tableSize,
  validateTable,
  writeTable,
  type TableStructureAction,
} from './board-table.js';
import {
  changeMindMap,
  createMindMapNode,
  isMindMapLinkTarget,
  MIND_MAP_ROOT,
  MIND_MAPS_KEY,
  projectMindMap,
  writeMindMapNode,
  type MindMapAction,
} from './mind-map.js';

export const ydoc = new Y.Doc();
export const provider = new WebsocketProvider(syncConfig.websocketUrl, syncConfig.boardId, ydoc, {
  disableBc: syncConfig.managed,
});
export const objectsMap = ydoc.getMap<CanvasObject>('objects');
export const mindMaps = ydoc.getMap<Y.Map<Y.Map<unknown>>>(MIND_MAPS_KEY);
export const kanbans = ydoc.getMap<Y.Map<Y.Map<unknown>>>(KANBANS_KEY);
export const tables = ydoc.getMap<Y.Map<unknown>>(TABLES_KEY);
export const documents = ydoc.getMap<Y.Map<unknown>>(DOCUMENTS_KEY);
export const objectGroups = ydoc.getMap<string>(OBJECT_GROUPS_KEY);
export const objectLayers = ydoc.getMap<number>(OBJECT_LAYERS_KEY);
export const undoManager = new Y.UndoManager([
  objectsMap,
  mindMaps,
  kanbans,
  tables,
  documents,
  objectGroups,
  objectLayers,
]);

export function boardObjects() {
  return Array.from(objectsMap.values(), (object) => projectBoardObject(object, ydoc));
}

export function readBoardObject(id: string) {
  return projectBoardObject(objectsMap.get(id), ydoc);
}

export function nextBoardZIndex(minimum = 0) {
  let next = minimum;
  for (const object of objectsMap.values()) {
    const rank = layerIndex(object, objectLayers);
    if (Number.isFinite(rank)) next = Math.max(next, rank + 1);
  }
  return next;
}

export function putBoardObject(object: CanvasObject) {
  const { mindMapNodes, kanban, table, document, documentPreview, groupId, ...data } = object;
  if (data.type === 'mindmap') {
    const map = new Y.Map<Y.Map<unknown>>();
    for (const node of mindMapNodes ?? [
      createMindMapNode(MIND_MAP_ROOT, null, 'Центральная идея'),
    ]) {
      const record = new Y.Map<unknown>();
      writeMindMapNode(record, node);
      map.set(node.id, record);
    }
    mindMaps.set(data.id, map);
  }
  if (data.type === 'kanban') {
    const map = new Y.Map<Y.Map<unknown>>();
    const value = kanban ?? createKanban();
    updateKanbanRecords(map, 'column', [], value.columns);
    updateKanbanRecords(map, 'card', [], value.cards);
    kanbans.set(data.id, map);
  }
  if (data.type === 'table') {
    const value = validateTable(table);
    const map = new Y.Map<unknown>();
    writeTable(map, value);
    tables.set(data.id, map);
    Object.assign(data, tableSize(value));
  }
  if (data.type === 'document' && document) {
    const map = new Y.Map<unknown>();
    writeDocument(map, document, () => new Y.Map<unknown>());
    documents.set(data.id, map);
    Object.assign(data, DOCUMENT_SIZE);
  } else if (data.type === 'document') throw new Error('Отсутствует содержимое документа.');
  objectsMap.set(data.id, data);
  if (objectLayers.has(data.id)) objectLayers.delete(data.id);
  if (isGroupId(groupId)) objectGroups.set(data.id, groupId.toLowerCase());
  else if (objectGroups.has(data.id)) objectGroups.delete(data.id);
}

export function removeBoardObject(id: string) {
  objectsMap.delete(id);
  if (mindMaps.has(id)) mindMaps.delete(id);
  if (kanbans.has(id)) kanbans.delete(id);
  if (tables.has(id)) tables.delete(id);
  if (documents.has(id)) documents.delete(id);
  if (objectGroups.has(id)) objectGroups.delete(id);
  if (objectLayers.has(id)) objectLayers.delete(id);
}

export function clearBoardObjects() {
  objectsMap.clear();
  mindMaps.clear();
  kanbans.clear();
  tables.clear();
  documents.clear();
  objectGroups.clear();
  objectLayers.clear();
}

export function arrangeObjects(selected: string[], action: 'group' | 'ungroup' | LayerDirection) {
  if (!canSave()) throw new Error('Для изменения порядка объектов нужны права редактирования.');
  const objects = Array.from(objectsMap.values(), (object) => ({
    ...withObjectGroup(object, objectGroups),
    zIndex: layerIndex(object, objectLayers),
  }));
  const ids = groupSelection(selected, objects);
  if (!ids.length || ids.some((id) => objectsMap.get(id)?.isLocked))
    throw new Error('Выберите незаблокированные объекты.');
  if (action === 'group' && ids.length < 2) throw new Error('Выберите хотя бы два объекта.');

  undoManager.stopCapturing();
  ydoc.transact(() => {
    if (action === 'group') {
      const groupId = generateUUID();
      for (const id of ids) objectGroups.set(id, groupId);
    } else if (action === 'ungroup') {
      for (const id of ids) if (objectGroups.has(id)) objectGroups.delete(id);
    } else {
      for (const [id, zIndex] of layerChanges(objects, ids, action)) {
        objectLayers.set(id, zIndex);
      }
    }
  });
  undoManager.stopCapturing();
  return ids;
}

export function updateDocument(id: string, action: DocumentAction) {
  if (!canSave()) throw new Error('Для изменения документа нужны права редактирования.');
  const object = objectsMap.get(id);
  const map = documents.get(id);
  if (object?.type !== 'document' || object.isLocked || !(map instanceof Y.Map))
    throw new Error('Документ недоступен для редактирования.');
  undoManager.stopCapturing();
  try {
    ydoc.transact(() => changeDocument(map, action, () => new Y.Map<unknown>()));
  } finally {
    undoManager.stopCapturing();
  }
}

function editTable(id: string, change: (map: Y.Map<unknown>) => void) {
  if (!canSave()) throw new Error('Для изменения таблицы нужны права редактирования.');
  const object = objectsMap.get(id);
  const map = tables.get(id);
  if (object?.type !== 'table' || object.isLocked || !(map instanceof Y.Map))
    throw new Error('Таблица недоступна для редактирования.');
  undoManager.stopCapturing();
  try {
    ydoc.transact(() => change(map));
  } finally {
    undoManager.stopCapturing();
  }
}

export function updateTableCell(
  id: string,
  row: string,
  column: string,
  initial: string,
  text: string,
) {
  editTable(id, (map) => changeTableCell(map, row, column, initial, text));
}

export function updateTableStructure(id: string, action: TableStructureAction) {
  editTable(id, (map) => changeTableStructure(map, action));
}

type KanbanRecord = Parameters<typeof writeKanbanRecord>[1];
function updateKanbanRecords(
  map: Y.Map<Y.Map<unknown>>,
  kind: 'card' | 'column',
  before: KanbanRecord[],
  after: KanbanRecord[],
) {
  const previous = new Map(before.map((item) => [item.id, item]));
  const retained = new Set(after.map((item) => item.id));
  for (const item of before) if (!retained.has(item.id)) map.delete(`${kind}:${item.id}`);
  for (const item of after) {
    const key = `${kind}:${item.id}`;
    // Newly created maps cannot be read before integration into their document.
    const record = map.doc ? map.get(key) : undefined;
    if (record instanceof Y.Map) writeKanbanRecord(record, item, previous.get(item.id));
    else {
      const next = new Y.Map<unknown>();
      writeKanbanRecord(next, item);
      map.set(key, next);
    }
  }
}

export function applyKanbanAction(id: string, action: KanbanAction) {
  if (!canSave()) throw new Error('Для изменения Канбана нужны права редактирования.');
  const object = objectsMap.get(id);
  const map = kanbans.get(id);
  if (object?.type !== 'kanban' || object.isLocked || !(map instanceof Y.Map))
    throw new Error('Канбан недоступен для редактирования.');
  const before = projectKanban(object, kanbans).kanban!;
  const after = changeKanban(before, action);
  undoManager.stopCapturing();
  ydoc.transact(() => {
    updateKanbanRecords(map, 'column', before.columns, after.columns);
    updateKanbanRecords(map, 'card', before.cards, after.cards);
  });
  undoManager.stopCapturing();
}

export function applyMindMapAction(mapId: string, branchId: string, action: MindMapAction) {
  const role = getBoardRole();
  if (role !== undefined && role !== 'owner' && role !== 'editor')
    throw new Error('Для изменения карты идей нужны права редактирования.');
  const object = objectsMap.get(mapId);
  const map = mindMaps.get(mapId);
  if (object?.type !== 'mindmap' || object.isLocked || !(map instanceof Y.Map))
    throw new Error('Карта идей недоступна для редактирования.');
  if (action.type === 'link' && !isMindMapLinkTarget(readBoardObject(action.objectId)))
    throw new Error('Выберите документ или таблицу на этой доске.');
  const before = projectMindMap(object, mindMaps).mindMapNodes!;
  const { nodes, selected } = changeMindMap(before, branchId, action);
  const previous = new Map(before.map((node) => [node.id, node]));
  const remaining = new Set(nodes.map((node) => node.id));

  undoManager.stopCapturing();
  ydoc.transact(() => {
    for (const node of before) if (!remaining.has(node.id)) map.delete(node.id);
    for (const node of nodes) {
      const record = map.get(node.id);
      if (record instanceof Y.Map) writeMindMapNode(record, node, previous.get(node.id));
      else {
        const newRecord = new Y.Map<unknown>();
        writeMindMapNode(newRecord, node);
        map.set(node.id, newRecord);
      }
    }
  });
  undoManager.stopCapturing();
  return selected;
}

export function toggleCheckbox(id: string) {
  const object = objectsMap.get(id);
  if (object?.type !== 'checkbox' || object.isLocked) return;
  undoManager.stopCapturing();
  objectsMap.set(id, { ...object, checked: !object.checked });
  undoManager.stopCapturing();
}

function selectedObjectIds(ids: string[]) {
  const selected = new Set(ids.filter((id) => objectsMap.has(id)));
  const groups = new Set(
    Array.from(selected, (id) => objectGroups.get(id))
      .filter(isGroupId)
      .map((id) => id.toLowerCase()),
  );
  if (groups.size) {
    for (const [id, group] of objectGroups)
      if (isGroupId(group) && groups.has(group.toLowerCase()) && objectsMap.has(id))
        selected.add(id);
  }
  return selected;
}

export function alignSelection(ids: string[], alignment: Alignment) {
  if (!canSave()) return;
  const current = Array.from(selectedObjectIds(ids), readBoardObject).filter(
    (object): object is CanvasObject => Boolean(object),
  );
  const updates = alignObjects(current, alignment);
  if (!updates.length) return;
  undoManager.stopCapturing();
  ydoc.transact(() =>
    updates.forEach(({ id, x, y }) => {
      const object = objectsMap.get(id);
      if (object) objectsMap.set(id, { ...object, x, y });
    }),
  );
  undoManager.stopCapturing();
}

export function changeSelectionFill(ids: string[], color: string) {
  if (!canSave() || !objectColors.includes(color)) return;
  const current = Array.from(selectedObjectIds(ids), (id) => objectsMap.get(id)!);
  if (current.length < 2 || !current.every(canChangeFill)) return;
  const updates = current.filter((object) => object.color !== color || object.isTransparent);
  if (!updates.length) return;
  undoManager.stopCapturing();
  ydoc.transact(() => {
    for (const object of updates) {
      objectsMap.set(object.id, { ...object, color, isTransparent: false });
    }
  });
  undoManager.stopCapturing();
}

// #ENG Presence is ephemeral and is kept outside the persisted board document.
// #RU Присутствие участников временное и хранится отдельно от сохраняемого документа доски.
export const awareness = provider.awareness;

export type SaveStatus = 'saving' | 'saved' | 'error' | 'local' | 'readonly';
let saveStatus: SaveStatus = syncConfig.managed ? 'saving' : 'local';
let revision = 0;
let savedRevision = -1;
let requestId = 0;
let saveInFlight = false;
let needsWriteSync = false;
const saveListeners = new Set<() => void>();
const requests = new Map<
  number,
  {
    resolve: (value: any) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();
const setSaveStatus = (value: SaveStatus) => {
  saveStatus = value;
  saveListeners.forEach((listener) => listener());
};
export const getSaveStatus = () => saveStatus;
export const subscribeToSaveStatus = (listener: () => void) => {
  saveListeners.add(listener);
  return () => {
    saveListeners.delete(listener);
  };
};

let boardRole: string | null | undefined;
const boardRoleListeners = new Set<() => void>();
export const getBoardRole = () => boardRole;
export const subscribeToBoardRole = (listener: () => void) => {
  boardRoleListeners.add(listener);
  return () => {
    boardRoleListeners.delete(listener);
  };
};
const canSave = () => boardRole === undefined || boardRole === 'owner' || boardRole === 'editor';

function storageRequest(action: 'save' | 'snapshot', title?: string): Promise<any> {
  if (!syncConfig.managed || !provider.wsconnected || !provider.synced)
    return Promise.reject(new Error('Нет подключения к хранилищу.'));
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(new Error('Сервер не подтвердил сохранение.'));
    }, 15000);
    requests.set(id, { resolve, reject, timer });
    provider.ws!.send(encodeStorageMessage({ id, action, title }));
  });
}

provider.messageHandlers[STORAGE_MESSAGE] = (_encoder, decoder) => {
  const response = readStoragePayload(decoder);
  if (Object.prototype.hasOwnProperty.call(response, 'role')) {
    const role = response.role;
    if (role !== null && !['owner', 'editor', 'commenter', 'viewer'].includes(role)) return;
    boardRole = role;
    boardRoleListeners.forEach((listener) => listener());
    if (role === null) provider.disconnect();
    else if (canSave()) void confirmSave();
    else {
      needsWriteSync ||= revision > Math.max(0, savedRevision);
      setSaveStatus('readonly');
    }
    return;
  }
  const pending = requests.get(response.id);
  if (!pending) return;
  clearTimeout(pending.timer);
  requests.delete(response.id);
  if (response.error) pending.reject(new Error(response.error));
  else pending.resolve(response);
};

async function confirmSave() {
  if (!syncConfig.managed || saveInFlight || !provider.synced || !provider.wsconnected) return;
  if (!canSave()) return;
  if (needsWriteSync) {
    setSaveStatus('error');
    return;
  }
  saveInFlight = true;
  const sentRevision = revision;
  setSaveStatus('saving');
  try {
    const response = await storageRequest('save');
    if (response.readonly) setSaveStatus('readonly');
    else {
      if (response.saved !== true) throw new Error('Сервер не подтвердил запись.');
      savedRevision = sentRevision;
      setSaveStatus(revision === sentRevision ? 'saved' : 'saving');
    }
  } catch {
    setSaveStatus('error');
  } finally {
    saveInFlight = false;
  }
  if (revision > sentRevision && provider.wsconnected && saveStatus !== 'error') void confirmSave();
}

// #ENG The marker follows Yjs update messages on the same socket and is acknowledged after PostgreSQL writes.
// #RU Маркер идёт после Yjs-изменений по тому же сокету, подтверждение приходит после записи в PostgreSQL.
ydoc.on('update', (_update: Uint8Array, origin: unknown) => {
  if (origin === provider) return;
  revision += 1;
  if (syncConfig.managed && canSave()) {
    setSaveStatus('saving');
    queueMicrotask(() => void confirmSave());
  }
});
provider.on('sync', (synced: boolean) => {
  if (!synced || !canSave()) return;
  needsWriteSync = false;
  void confirmSave();
});
provider.on('status', ({ status }: { status: string }) => {
  if (status !== 'disconnected') return;
  requests.forEach((pending) => {
    clearTimeout(pending.timer);
    pending.reject(new Error('Соединение потеряно.'));
  });
  requests.clear();
  if (syncConfig.managed) setSaveStatus('error');
});
window.addEventListener('beforeunload', (event) => {
  if (syncConfig.managed && revision > savedRevision && revision > 0) {
    event.preventDefault();
    event.returnValue = '';
  }
});

export async function createBoardSnapshot(title: string) {
  const response = await storageRequest('snapshot', title);
  return response.snapshot as { id: string; title: string; created_at: string };
}

export type SyncStatus = 'connecting' | 'connected' | 'disconnected';

let syncStatus: SyncStatus = 'connecting';
const statusListeners = new Set<(status: SyncStatus) => void>();

const setSyncStatus = (nextStatus: SyncStatus) => {
  if (syncStatus === nextStatus) return;
  syncStatus = nextStatus;
  statusListeners.forEach((listener) => listener(syncStatus));
};

export const getSyncStatus = () => syncStatus;

export const subscribeToSyncStatus = (listener: (status: SyncStatus) => void) => {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
};

provider.on('status', (event: { status: string }) => {
  setSyncStatus(
    event.status === 'connected'
      ? 'connected'
      : event.status === 'connecting'
        ? 'connecting'
        : 'disconnected',
  );
  console.log('[Yjs] status:', event.status);
});
