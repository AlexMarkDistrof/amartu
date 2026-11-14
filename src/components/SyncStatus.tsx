import { useSyncExternalStore } from 'react';
import {
  getSyncStatus,
  subscribeToSyncStatus,
  type SyncStatus as SyncStatusType,
  getSaveStatus,
  subscribeToSaveStatus,
} from '../lib/yjs';

const statusLabel: Record<SyncStatusType, string> = {
  connecting: 'Подключение к доске…',
  connected: 'Синхронизация включена',
  disconnected: 'Нет подключения — изменения остаются локально',
};

export function SyncStatus() {
  // #ENG Read again after subscribing so a fast connection cannot leave a stale label.
  // #RU Повторное чтение после подписки исключает устаревший статус при быстром подключении.
  const status = useSyncExternalStore(subscribeToSyncStatus, getSyncStatus);
  const saved = useSyncExternalStore(subscribeToSaveStatus, getSaveStatus);
  const savedLabel = {
    saving: 'Сохранение…',
    saved: 'Сохранено на сервере',
    error: 'Сохранение не подтверждено',
    local: 'Локальная сессия',
    readonly: 'Просмотр',
  }[saved];

  return (
    <div
      className="save-status absolute right-5 top-5 z-50 flex items-center gap-2 rounded-lg border border-gray-200 bg-white/90 px-3 py-2 text-xs text-gray-600 shadow-sm backdrop-blur-sm"
      title={statusLabel[status]}
      role="status"
    >
      <span
        className={`h-2 w-2 rounded-full ${
          status === 'connected'
            ? saved === 'error'
              ? 'bg-red-500'
              : saved === 'saving'
                ? 'bg-amber-400 animate-pulse'
                : 'bg-emerald-500'
            : status === 'connecting'
              ? 'bg-amber-400 animate-pulse'
              : 'bg-red-500'
        }`}
      />
      {status === 'connected' ? savedLabel : statusLabel[status]}
    </div>
  );
}
