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
  ImagePlus,
  FileSpreadsheet,
  Presentation,
} from 'lucide-react';
import { useState, useRef, useEffect, type RefObject } from 'react';
import { syncConfig } from '../lib/config';
import {
  getBoardRole,
  getSaveStatus,
  nextBoardZIndex,
  ydoc,
  undoManager,
  boardObjects,
  putBoardObject,
} from '../lib/yjs';
import {
  MAX_BOARD_FILE_BYTES,
  parseBoardFileContent,
  serializeBoardFile,
  type BoardFileImages,
} from '../lib/board-file.js';
import {
  fetchBoardImage,
  getImageAccess,
  imageDataUrl,
  uploadBoardImage,
} from '../lib/board-assets';
import { IMAGE_TYPES } from '../lib/image-formats.js';
import { generateUUID } from '../utils/uuid';
import { useCanvasStore } from '../stores/canvasStore';
import { BoardHistory } from './BoardHistory';
import { ThemePicker } from './ThemePicker';
import { RenameBoardDialog } from './RenameBoardDialog';
import { ArchiveBoardDialog } from './ArchiveBoardDialog';
import { BoardActions, useBoardActions } from './BoardActions';
import { BoardSearch } from './BoardSearch';
import {
  boardShortcutForEvent,
  shortcutAttributes,
  useBoardShortcuts,
} from '../lib/board-keyboard';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { BoardImageExportDialog } from './BoardImageExportDialog';
import { TableImportDialog } from './TableImportDialog';
import { emptyTable, tableSize } from '../lib/board-table.js';
import { DOCUMENT_SIZE, emptyDocument } from '../lib/board-document.js';
import { isMindMapLinkTarget } from '../lib/mind-map.js';
import { remapGroupIds } from '../lib/board-groups.js';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { presentationFrames } from '../lib/board-presentation';
import type { CanvasObject, TableData } from '../types';

export function BoardHeader({
  readOnly = false,
  title = 'Amartu Board',
  workspaceId,
  onTitleChanged,
  onOpenArrangement,
  onPresent,
  presentationRef,
}: {
  readOnly?: boolean;
  title?: string;
  workspaceId?: string;
  onTitleChanged?: (title: string) => void;
  onOpenArrangement: () => void;
  onPresent: () => void;
  presentationRef: RefObject<HTMLButtonElement>;
}) {
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [imageExportOpen, setImageExportOpen] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [tableImportOpen, setTableImportOpen] = useState(false);
  const shortcuts = useBoardShortcuts();
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();
  const { boardId } = syncConfig;
  const canRename = syncConfig.managed && !readOnly && onTitleChanged;
  const boardMenu = useBoardActions();
  const hasSelection = useCanvasStore((state) => state.selectedIds.length > 0);
  const hasFrames = presentationFrames(useCanvasObjects()).length > 0;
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

  const exportBoard = async () => {
    if (getBoardRole() === null) return;
    try {
      const objects = boardObjects();
      let contents = serializeBoardFile(boardId, objects);
      const ids = new Set(
        objects.flatMap(({ imageId, type }) => (type === 'image' && imageId ? [imageId] : [])),
      );
      if (ids.size) {
        const images: BoardFileImages = {};
        let byteLength = new TextEncoder().encode(contents).length;
        for (const id of ids) {
          const image = await fetchBoardImage(boardId, id);
          byteLength += Math.ceil(image.size / 3) * 4;
          if (byteLength > MAX_BOARD_FILE_BYTES)
            throw new Error('Доска с изображениями превышает лимит JSON в 10 МиБ.');
          const data = await imageDataUrl(image);
          images[id] = { type: image.type, data: data.slice(data.indexOf(',') + 1) };
        }
        contents = serializeBoardFile(boardId, objects, images);
      }
      if (getBoardRole() === null) return;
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
      const { objects, images } = parseBoardFileContent(await file.text());
      const imageIds = new Map<string, string>();
      for (const object of objects) {
        const id = object.type === 'image' ? object.imageId : undefined;
        if (!id || imageIds.has(id)) continue;
        if (!syncConfig.managed)
          throw new Error('Изображения можно импортировать на доску пространства.');
        const asset = images[id];
        if (asset) {
          const bytes = Uint8Array.from(atob(asset.data), (char) => char.charCodeAt(0));
          const uploaded = await uploadBoardImage(boardId, new Blob([bytes], { type: asset.type }));
          imageIds.set(id, uploaded.id);
        } else {
          await getImageAccess(boardId, id);
          imageIds.set(id, id);
        }
      }
      const role = getBoardRole();
      if (role !== undefined && role !== 'owner' && role !== 'editor')
        throw new Error('Для импорта нужны права редактирования доски.');
      let nextZ = nextBoardZIndex(1);
      const importedIds = new Map(objects.map((object) => [object.id, generateUUID()]));
      const groupIds = remapGroupIds(objects, generateUUID);
      const linkedIds = new Map(
        objects.filter(isMindMapLinkTarget).map(({ id }) => [id, importedIds.get(id)!]),
      );
      const imported = objects
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((object) => {
          const { startObjectId, endObjectId, groupId, ...value } = object;
          return {
            ...value,
            id: importedIds.get(object.id)!,
            zIndex: nextZ++,
            groupId: groupId ? groupIds.get(groupId) : undefined,
            ...(value.mindMapNodes && {
              mindMapNodes: value.mindMapNodes.map((node) => ({
                ...node,
                linkedObjectIds: node.linkedObjectIds?.flatMap((id) => linkedIds.get(id) ?? []),
              })),
            }),
            ...(value.imageId && { imageId: imageIds.get(value.imageId) }),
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

  async function addImage(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file || readOnly || imageUploading) return;
    setImageUploading(true);
    setMessage('Загружаем и проверяем изображение…');
    try {
      const image = await uploadBoardImage(boardId, file);
      const role = getBoardRole();
      if (role !== undefined && role !== 'owner' && role !== 'editor')
        throw new Error('Для загрузки нужны права редактирования доски.');
      const { scale, stagePos, setTool, select, setEditingId } = useCanvasStore.getState();
      const factor = Math.min(
        1,
        480 / image.width,
        360 / image.height,
        (window.innerWidth * 0.75) / scale / image.width,
        (window.innerHeight * 0.65) / scale / image.height,
      );
      const width = image.width * factor;
      const height = image.height * factor;
      const id = generateUUID();
      const zIndex = nextBoardZIndex();
      undoManager.stopCapturing();
      ydoc.transact(() =>
        putBoardObject({
          id,
          type: 'image',
          imageId: image.id,
          color: '#e2e8f0',
          width,
          height,
          zIndex,
          x: (window.innerWidth / 2 - stagePos.x) / scale - width / 2,
          y: (window.innerHeight / 2 - stagePos.y) / scale - height / 2,
        }),
      );
      undoManager.stopCapturing();
      setEditingId(null);
      setTool('select');
      select([id]);
      setMessage('Изображение добавлено на доску.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось загрузить изображение.');
    } finally {
      input.value = '';
      setImageUploading(false);
    }
  }

  function placeStructuredObject(
    content: Pick<CanvasObject, 'type' | 'width' | 'height' | 'table' | 'document'>,
    open: boolean,
  ) {
    const role = getBoardRole();
    if (readOnly || (role !== undefined && role !== 'owner' && role !== 'editor'))
      throw new Error('Для добавления объекта нужны права редактирования доски.');
    const { scale, stagePos, select, setTool, setEditingId } = useCanvasStore.getState();
    const { width, height } = content;
    const id = generateUUID();
    const zIndex = nextBoardZIndex();
    undoManager.stopCapturing();
    ydoc.transact(() =>
      putBoardObject({
        id,
        ...content,
        zIndex,
        color: '#eef2ff',
        x: (window.innerWidth / 2 - stagePos.x) / scale - width / 2,
        y: (window.innerHeight / 2 - stagePos.y) / scale - height / 2,
      }),
    );
    undoManager.stopCapturing();
    setTool('select');
    select([id]);
    setEditingId(open ? id : null);
  }

  function addTable(table: TableData, open = false) {
    placeStructuredObject({ type: 'table', table, ...tableSize(table) }, open);
    setTableImportOpen(false);
    setMessage('Таблица добавлена на доску.');
  }

  function createDocument() {
    try {
      placeStructuredObject(
        { type: 'document', document: emptyDocument(), ...DOCUMENT_SIZE },
        true,
      );
      setMessage('Документ добавлен на доску.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось создать документ.');
    }
  }

  function createEmptyTable() {
    try {
      addTable(emptyTable(), true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось создать таблицу.');
    }
  }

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
    <div className="editor-header" onContextMenu={readOnly ? undefined : boardMenu.openContext}>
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
      <BoardSearch />
      {hasFrames && (
        <button
          ref={presentationRef}
          type="button"
          className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
          aria-label="Презентация фреймов"
          aria-haspopup="dialog"
          title="Презентация фреймов"
          onClick={onPresent}
        >
          <Presentation size={17} aria-hidden="true" />
        </button>
      )}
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
      {!readOnly && (
        <BoardActions
          menu={boardMenu}
          title={title}
          className="header-text-button header-board-actions"
          actions={[
            ...(canRename ? [{ label: 'Переименовать', run: () => setRenameOpen(true) }] : []),
            { label: 'Создать документ', run: createDocument },
            { label: 'Импорт таблицы', run: () => setTableImportOpen(true) },
            { label: 'Создать пустую таблицу', run: createEmptyTable },
            ...(hasSelection ? [{ label: 'Группы и слои', run: onOpenArrangement }] : []),
            ...(canRename
              ? [{ label: 'Удалить доску', danger: true, run: () => setArchiveOpen(true) }]
              : []),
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
      {syncConfig.managed && !readOnly && (
        <>
          <input
            ref={imageInput}
            type="file"
            accept={IMAGE_TYPES.join(',')}
            className="hidden"
            aria-label="Файл изображения"
            onChange={(event) => void addImage(event.currentTarget)}
          />
          <button
            type="button"
            onClick={() => imageInput.current?.click()}
            disabled={imageUploading}
            aria-label="Добавить изображение"
            title="Добавить PNG, JPEG или WebP"
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-50"
          >
            <ImagePlus size={17} aria-hidden="true" />
          </button>
        </>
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
      {!readOnly && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label="Импорт таблицы"
          title="Импорт или создание таблицы"
          onClick={() => setTableImportOpen(true)}
          className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 max-[900px]:hidden"
        >
          <FileSpreadsheet size={17} aria-hidden="true" />
        </button>
      )}
      {tableImportOpen && !readOnly && (
        <TableImportDialog
          onClose={() => setTableImportOpen(false)}
          onImported={addTable}
          onCreate={createEmptyTable}
        />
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
