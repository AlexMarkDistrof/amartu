import {
  Check,
  Copy,
  Download,
  Upload,
  ArrowLeft,
  History,
  Pencil,
  Keyboard,
  ImageDown,
} from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { syncConfig } from '../lib/config';
import {
  getBoardRole,
  getSaveStatus,
  objectsMap,
  ydoc,
  undoManager,
  boardObjects,
  putBoardObject,
} from '../lib/yjs';
import { MAX_BOARD_FILE_BYTES, parseBoardFile, serializeBoardFile } from '../lib/board-file.js';
import { generateUUID } from '../utils/uuid';
import { useCanvasStore } from '../stores/canvasStore';
import { BoardHistory } from './BoardHistory';
import { ThemePicker } from './ThemePicker';
import { RenameBoardDialog } from './RenameBoardDialog';
import { ArchiveBoardDialog } from './ArchiveBoardDialog';
import { BoardActions, useBoardActions } from './BoardActions';
import {
  boardShortcutForEvent,
  shortcutAttributes,
  useBoardShortcuts,
} from '../lib/board-keyboard';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { BoardImageExportDialog } from './BoardImageExportDialog';

export function BoardHeader({
  readOnly = false,
  title = 'Amartu Board',
  workspaceId,
  onTitleChanged,
}: {
  readOnly?: boolean;
  title?: string;
  workspaceId?: string;
  onTitleChanged?: (title: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [imageExportOpen, setImageExportOpen] = useState(false);
  const shortcuts = useBoardShortcuts();
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();
  const { boardId } = syncConfig;
  const canRename = syncConfig.managed && !readOnly && onTitleChanged;
  const boardMenu = useBoardActions();
  const dashboardUrl = `/?dashboard=1${workspaceId ? `&workspace=${encodeURIComponent(workspaceId)}` : ''}`;

  useEffect(() => () => clearTimeout(copiedTimer.current), []);
  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (useCanvasStore.getState().editingId) return;
      const action = boardShortcutForEvent(event);
      const button =
        action === 'import'
          ? importButton.current
          : action === 'export'
            ? exportButton.current
            : null;
      if (!button) return;
      event.preventDefault();
      button.click();
    }
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const exportBoard = () => {
    if (getBoardRole() === null) return;
    try {
      const contents = serializeBoardFile(boardId, boardObjects());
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

  const importBoard = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file || readOnly) return;
    try {
      if (file.size > MAX_BOARD_FILE_BYTES) throw new Error('Максимальный размер файла — 10 МБ.');
      const objects = parseBoardFile(await file.text());
      const role = getBoardRole();
      if (role !== undefined && role !== 'owner' && role !== 'editor')
        throw new Error('Для импорта нужны права редактирования доски.');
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
      ydoc.transact(() => imported.forEach(putBoardObject));
      undoManager.stopCapturing();
      useCanvasStore.getState().select(imported.map((object) => object.id));
      setMessage(`Добавлено объектов — ${imported.length}. Ctrl+Z отменяет импорт.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось импортировать доску.');
    } finally {
      input.value = '';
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
    <div className="editor-header" onContextMenu={canRename ? boardMenu.openContext : undefined}>
      <a
        className="board-back"
        href={dashboardUrl}
        aria-label="Выйти из доски к списку досок"
        title="Вернуться к доскам"
      >
        <ArrowLeft size={17} />
        <span>К доскам</span>
      </a>
      <div className="board-name">
        {canRename ? (
          <button
            type="button"
            className="board-title-button"
            aria-label={`Переименовать доску «${title}»`}
            aria-haspopup="dialog"
            title={title}
            onClick={() => setRenameOpen(true)}
          >
            <strong>{title}</strong>
            <Pencil aria-hidden="true" size={12} />
          </button>
        ) : (
          <strong title={title}>{title}</strong>
        )}
        <small>Amartu</small>
      </div>
      {renameOpen && canRename && (
        <RenameBoardDialog
          boardId={boardId}
          title={title}
          onClose={() => setRenameOpen(false)}
          onSaved={(nextTitle) => {
            canRename(nextTitle);
            setRenameOpen(false);
          }}
        />
      )}
      {canRename && (
        <BoardActions
          menu={boardMenu}
          title={title}
          className="header-text-button header-board-actions"
          actions={[
            { label: 'Переименовать', run: () => setRenameOpen(true) },
            { label: 'Удалить доску', danger: true, run: () => setArchiveOpen(true) },
          ]}
        />
      )}
      {archiveOpen && canRename && (
        <ArchiveBoardDialog
          boardId={boardId}
          title={title}
          action="archive"
          checkBeforeSaving={() =>
            getSaveStatus() === 'saved'
              ? undefined
              : 'Дождитесь сохранения холста на сервере и повторите действие.'
          }
          onClose={() => setArchiveOpen(false)}
          onSaved={() => window.location.replace(dashboardUrl)}
        />
      )}
      {!readOnly && (
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label="Импорт файла доски"
          onChange={(event) => void importBoard(event.currentTarget)}
        />
      )}
      <button
        type="button"
        onClick={copyBoardLink}
        className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-blue-600"
        title="Скопировать ссылку на доску"
        aria-label="Скопировать ссылку на доску"
      >
        {copied ? <Check size={17} className="text-emerald-600" /> : <Copy size={17} />}
      </button>
      <button
        ref={exportButton}
        type="button"
        onClick={exportBoard}
        {...shortcutAttributes('export', shortcuts)}
        className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
      >
        <Download size={17} />
      </button>
      <button
        type="button"
        onClick={() => setImageExportOpen(true)}
        aria-haspopup="dialog"
        aria-label="Экспорт изображения"
        title="Экспорт изображения"
        className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
      >
        <ImageDown size={17} aria-hidden="true" />
      </button>
      {imageExportOpen && (
        <BoardImageExportDialog
          title={title}
          onClose={() => setImageExportOpen(false)}
          onExported={(notice) => {
            setImageExportOpen(false);
            setMessage(notice);
          }}
        />
      )}
      {!readOnly && (
        <button
          ref={importButton}
          type="button"
          onClick={() => fileInput.current?.click()}
          {...shortcutAttributes('import', shortcuts)}
          className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
        >
          <Upload size={17} />
        </button>
      )}
      {readOnly && <span className="text-xs text-gray-500">Просмотр</span>}
      <button
        type="button"
        onClick={() => setShortcutsOpen(true)}
        aria-haspopup="dialog"
        aria-label="Горячие клавиши"
        title="Горячие клавиши"
        className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
      >
        <Keyboard size={17} aria-hidden="true" />
      </button>
      {shortcutsOpen && <KeyboardShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
      <ThemePicker />
      {syncConfig.managed && (
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="header-text-button"
          aria-label="История"
          title="История снимков доски"
        >
          <History size={17} />
          <span>История</span>
        </button>
      )}
      {historyOpen && <BoardHistory readOnly={readOnly} onClose={() => setHistoryOpen(false)} />}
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
