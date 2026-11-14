import { Check, Copy, Download, Upload } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { syncConfig } from '../lib/config';
import { objectsMap, ydoc, undoManager } from '../lib/yjs';
import { MAX_BOARD_FILE_BYTES, parseBoardFile, serializeBoardFile } from '../lib/board-file.js';
import { generateUUID } from '../utils/uuid';
import { useCanvasStore } from '../stores/canvasStore';
import { BoardHistory } from './BoardHistory';

export function BoardHeader({
  readOnly = false,
  title = 'Amartu Board',
}: {
  readOnly?: boolean;
  title?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();
  const { boardId } = syncConfig;

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const exportBoard = () => {
    try {
      const contents = serializeBoardFile(boardId, Array.from(objectsMap.values()));
      const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${boardId}.amartu.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Файл доски сохранён.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось экспортировать доску.');
    }
  };

  const importBoard = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > MAX_BOARD_FILE_BYTES) throw new Error('Максимальный размер файла — 10 МБ.');
      const objects = parseBoardFile(await file.text());
      let nextZ = Math.max(0, ...Array.from(objectsMap.values(), (object) => object.zIndex)) + 1;
      const importedIds = new Map(objects.map((object) => [object.id, generateUUID()]));
      const imported = objects
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((object) => {
          const { startObjectId, endObjectId, ...value } = object;
          return {
            ...value,
            id: importedIds.get(object.id)!,
            zIndex: nextZ++,
            ...(startObjectId &&
              importedIds.has(startObjectId) && { startObjectId: importedIds.get(startObjectId) }),
            ...(endObjectId &&
              importedIds.has(endObjectId) && { endObjectId: importedIds.get(endObjectId) }),
          };
        });
      undoManager.stopCapturing();
      ydoc.transact(() => imported.forEach((object) => objectsMap.set(object.id, object)));
      undoManager.stopCapturing();
      useCanvasStore.getState().select(imported.map((object) => object.id));
      setMessage(`Добавлено объектов — ${imported.length}. Ctrl+Z отменяет импорт.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось импортировать доску.');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const copyBoardLink = async () => {
    const boardUrl = new URL(window.location.href);
    boardUrl.searchParams.set('board', boardId);

    try {
      await navigator.clipboard.writeText(boardUrl.toString());
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Скопируйте ссылку на доску', boardUrl.toString());
    }
  };

  return (
    <div className="absolute left-4 top-4 z-50 flex items-center gap-2 rounded-xl border border-gray-200 bg-white/80 px-3 py-2 shadow-sm backdrop-blur-sm">
      <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-600 text-xs font-bold text-white">
        A
      </div>
      <div className="min-w-0">
        <a
          href="/?dashboard=1"
          className="text-sm font-semibold leading-4 text-gray-700"
          title="Все доски"
        >
          {title}
        </a>
        <div className="max-w-40 truncate text-xs text-gray-500" title={boardId}>
          #{boardId}
        </div>
      </div>
      <button
        type="button"
        onClick={copyBoardLink}
        className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-blue-600"
        title="Скопировать ссылку на доску"
        aria-label="Скопировать ссылку на доску"
      >
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label="Импорт файла доски"
          onChange={(event) => void importBoard(event.target.files?.[0])}
        />
        {copied ? <Check size={17} className="text-emerald-600" /> : <Copy size={17} />}
      </button>
      <button
        type="button"
        onClick={exportBoard}
        title="Экспорт доски в JSON"
        aria-label="Экспорт доски в JSON"
        className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
      >
        <Download size={17} />
      </button>
      {!readOnly && (
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          title="Добавить объекты из JSON"
          aria-label="Добавить объекты из JSON"
          className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
        >
          <Upload size={17} />
        </button>
      )}
      {readOnly && <span className="text-xs text-gray-500">Просмотр</span>}
      {syncConfig.managed && (
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="rounded-lg px-2 py-1 text-sm text-gray-600 hover:bg-gray-100"
        >
          История
        </button>
      )}
      {historyOpen &&
        createPortal(
          <BoardHistory readOnly={readOnly} onClose={() => setHistoryOpen(false)} />,
          document.body,
        )}
      {message && (
        <div
          role="status"
          className="absolute left-0 top-full mt-2 w-80 rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-700 shadow-sm"
        >
          {message}
          <button
            type="button"
            onClick={() => setMessage('')}
            aria-label="Закрыть уведомление"
            className="ml-2"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
