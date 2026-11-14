import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import type { CanvasObject } from '../types';
import { syncConfig } from './config';

export const ydoc = new Y.Doc();
export const provider = new WebsocketProvider(syncConfig.websocketUrl, syncConfig.boardId, ydoc, {
  disableBc: syncConfig.managed,
});
export const objectsMap = ydoc.getMap<CanvasObject>('objects');
export const undoManager = new Y.UndoManager(objectsMap);

// #ENG Presence is ephemeral and is kept outside the persisted board document.
// #RU Присутствие участников временное и хранится отдельно от сохраняемого документа доски.
export const awareness = provider.awareness;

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
