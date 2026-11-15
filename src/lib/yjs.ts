import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import type { CanvasObject } from '../types';
import { syncConfig } from './config';
import { STORAGE_MESSAGE, encodeStorageMessage, readStoragePayload } from './storage-protocol.js';

export const ydoc = new Y.Doc();
export const provider = new WebsocketProvider(syncConfig.websocketUrl, syncConfig.boardId, ydoc, {
  disableBc: syncConfig.managed,
});
export const objectsMap = ydoc.getMap<CanvasObject>('objects');
export const undoManager = new Y.UndoManager(objectsMap);

export function toggleCheckbox(id: string) {
  const object = objectsMap.get(id);
  if (object?.type !== 'checkbox' || object.isLocked) return;
  undoManager.stopCapturing();
  objectsMap.set(id, { ...object, checked: !object.checked });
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
