import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { useCanvasStore } from '../stores/canvasStore';
import { objectBounds } from '../lib/board-align';
import { ignoresBoardShortcut } from '../lib/board-keyboard';
import {
  type BoardSearchResult,
  MAX_SEARCH_QUERY,
  MAX_SEARCH_RESULTS,
  searchBoard,
} from '../lib/board-search';
import { connectorGeometry } from '../lib/connectors.js';
import { layoutMindMap } from '../lib/mind-map.js';
import { getBoardRole, readBoardObject } from '../lib/yjs';
import type { CanvasObject } from '../types';
import { ModalDialog } from './ModalDialog';

export function BoardSearch() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function find(event: KeyboardEvent) {
      if (
        event.code !== 'KeyF' ||
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.repeat ||
        ignoresBoardShortcut(event)
      )
        return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener('keydown', find);
    return () => window.removeEventListener('keydown', find);
  }, []);

  return (
    <>
      <button
        type="button"
        className="icon-button shrink-0"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+F Meta+F"
        aria-label="Поиск по доске"
        title="Поиск по доске (Ctrl+F)"
        onClick={() => setOpen(true)}
      >
        <Search size={17} aria-hidden="true" />
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function boundsFor(object: CanvasObject) {
  const points =
    object.type === 'arrow'
      ? connectorGeometry(object, { get: readBoardObject }).points
      : object.type === 'pen'
        ? object.points
        : undefined;
  if (!points?.length) return objectBounds(object);
  let left = points[0];
  let right = left;
  let top = points[1];
  let bottom = top;
  for (let i = 2; i + 1 < points.length; i += 2) {
    left = Math.min(left, points[i]);
    right = Math.max(right, points[i]);
    top = Math.min(top, points[i + 1]);
    bottom = Math.max(bottom, points[i + 1]);
  }
  return {
    left: object.x + left,
    right: object.x + right,
    top: object.y + top,
    bottom: object.y + bottom,
  };
}

function branchPosition(object: CanvasObject, id: string) {
  const visible = new Map(
    layoutMindMap(object.mindMapNodes).nodes.map((item) => [item.node.id, item]),
  );
  const parents = new Map(object.mindMapNodes?.map((node) => [node.id, node.parentId]));
  for (let current: string | null | undefined = id; current; current = parents.get(current)) {
    const found = visible.get(current);
    if (found) return found;
  }
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const objects = useCanvasObjects();
  const [query, setQuery] = useState('');
  const [error, setError] = useState(false);
  const deferred = useDeferredValue(query);
  const { results, more } = useMemo(() => searchBoard(objects, deferred), [objects, deferred]);
  const pending = query !== deferred;

  useEffect(() => input.current?.focus(), []);

  function openResult({ objectId, location }: BoardSearchResult) {
    if (getBoardRole() === null) return;
    const object = readBoardObject(objectId);
    if (!object) {
      setError(true);
      return;
    }
    const branch =
      object.type === 'mindmap' && location?.kind === 'branch'
        ? branchPosition(object, location.id)
        : undefined;
    const bounds = branch
      ? {
          left: object.x + branch.x,
          right: object.x + branch.x + branch.width,
          top: object.y + branch.y,
          bottom: object.y + branch.y + branch.height,
        }
      : boundsFor(object);
    if (!Object.values(bounds).every(Number.isFinite)) {
      setError(true);
      return;
    }
    const state = useCanvasStore.getState();
    const scale = Math.max(
      0.1,
      Math.min(
        Math.max(0.75, state.scale),
        (window.innerWidth * 0.75) / Math.max(1, bounds.right - bounds.left),
        (window.innerHeight * 0.6) / Math.max(1, bounds.bottom - bounds.top),
      ),
    );
    state.setTool('select');
    useCanvasStore.setState({
      scale,
      stagePos: {
        x: (window.innerWidth - (bounds.left + bounds.right) * scale) / 2,
        y: (window.innerHeight - (bounds.top + bounds.bottom) * scale) / 2,
      },
    });
    if (branch) state.selectMindMapBranch(objectId, branch.node.id);
    else state.select([objectId]);
    onClose();
    if (object.table || object.document || object.kanban)
      state.setEditingId(objectId, location?.kind === 'branch' ? null : location);
  }

  return (
    <ModalDialog
      labelledBy="board-search-title"
      className="theme-dialog theme-scope !w-[min(560px,calc(100vw-24px))]"
      onClose={onClose}
    >
      <header className="!m-0 items-center justify-between gap-3 border-b border-[var(--border)] p-4">
        <h2 id="board-search-title" className="!m-0">
          Поиск по доске
        </h2>
        <button type="button" className="icon-button" aria-label="Закрыть поиск" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="space-y-2 p-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!pending && results[0]) openResult(results[0]);
          }}
        >
          <input
            ref={input}
            aria-label="Текст для поиска"
            className="field w-full"
            type="search"
            placeholder="Найти на этой доске"
            maxLength={MAX_SEARCH_QUERY}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setError(false);
            }}
          />
        </form>
        {error && <p role="alert">Объект больше недоступен.</p>}
        {query.trim() && (
          <>
            <p role="status" className="!m-0 text-sm">
              {pending
                ? 'Ищем…'
                : more
                  ? `Первые ${MAX_SEARCH_RESULTS} совпадений. Уточните запрос.`
                  : results.length
                    ? `Совпадений: ${results.length}`
                    : 'Совпадений нет.'}
            </p>
            <ul
              aria-label="Результаты поиска"
              aria-busy={pending}
              className="max-h-[50dvh] divide-y divide-[var(--border)] overflow-auto"
            >
              {!pending &&
                results.map((result, index) => (
                  <li key={index}>
                    <button
                      type="button"
                      className="block w-full break-words rounded-md px-2 py-2 text-left text-sm hover:bg-[var(--accent-soft)]"
                      onClick={() => openResult(result)}
                    >
                      <span className="block text-xs text-[var(--muted)]">{result.label}</span>
                      <span>
                        {result.snippet.before}
                        <mark className="rounded bg-[var(--accent-soft)] font-semibold text-[var(--fg)]">
                          {result.snippet.match}
                        </mark>
                        {result.snippet.after}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>
    </ModalDialog>
  );
}
