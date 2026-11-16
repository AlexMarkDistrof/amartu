import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Link2, Plus, Trash2 } from 'lucide-react';
import { applyMindMapAction } from '../lib/yjs';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { useCanvasStore } from '../stores/canvasStore';
import { ignoresBoardShortcut } from '../lib/board-keyboard';
import {
  layoutMindMap,
  MAX_MIND_MAP_TEXT,
  mindMapBranch,
  mindMapChildren,
  MIND_MAP_ROOT,
  type MindMapAction,
} from '../lib/mind-map.js';
import { generateUUID } from '../utils/uuid';
import type { CanvasObject, MindMapStyle } from '../types';

export function MindMapControls() {
  const selectedIds = useCanvasStore((state) => state.selectedIds);
  const objects = useCanvasObjects();
  const map =
    selectedIds.length === 1
      ? objects.find((object) => object.id === selectedIds[0] && object.type === 'mindmap')
      : undefined;
  if (!map || map.isLocked) return null;
  return <SelectedMap key={map.id} map={map} />;
}

function SelectedMap({ map }: { map: CanvasObject }) {
  const { mindMapBranch: selection, selectMindMapBranch, stagePos, scale } = useCanvasStore();
  const layout = useMemo(() => layoutMindMap(map.mindMapNodes), [map.mindMapNodes]);
  const active =
    layout.nodes.find(({ node }) => selection?.mapId === map.id && node.id === selection.nodeId) ??
    layout.nodes[0];
  const [error, setError] = useState('');
  const run = useCallback(
    (action: MindMapAction) => {
      try {
        const next = applyMindMapAction(map.id, active.node.id, action);
        selectMindMapBranch(map.id, next);
        setError('');
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Не удалось изменить карту.');
      }
    },
    [active.node.id, map.id, selectMindMapBranch],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.target !== document.body ||
        ignoresBoardShortcut(event) ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      if (event.key === 'Tab' || event.key === 'Enter') {
        event.preventDefault();
        run({ type: 'add', id: generateUUID(), sibling: event.key === 'Enter' });
      } else if (
        active.node.id !== MIND_MAP_ROOT &&
        (event.key === 'Delete' || event.key === 'Backspace')
      ) {
        event.preventDefault();
        run({ type: 'remove' });
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active.node.id, run]);

  const x = stagePos.x + (map.x + active.x + active.width) * scale + 5;
  const y = stagePos.y + (map.y + active.y + active.height / 2) * scale - 14;
  return (
    <>
      {x >= 68 && x <= window.innerWidth - 30 && y >= 74 && y <= window.innerHeight - 30 && (
        <button
          type="button"
          aria-label="Добавить дочернюю ветвь на холсте"
          title="Добавить дочернюю ветвь (Tab)"
          className="absolute z-50 grid h-7 w-7 place-items-center rounded-full border border-gray-300 bg-white text-blue-600 shadow-md"
          style={{ left: x, top: y }}
          onClick={() => run({ type: 'add', id: generateUUID() })}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      )}
      <section
        aria-label="Редактирование карты идей"
        className="absolute bottom-20 right-4 z-50 w-72 max-w-[calc(100vw-24px)] space-y-2 rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-700 shadow-xl"
      >
        <label className="grid gap-1">
          Ветвь карты
          <select
            className="field w-full min-w-0"
            aria-label="Ветвь карты"
            value={active.node.id}
            onChange={(event) => selectMindMapBranch(map.id, event.target.value)}
          >
            {layout.nodes.map(({ node, depth }) => (
              <option
                key={node.id}
                value={node.id}
              >{`${'– '.repeat(Math.min(4, depth))}${node.text || 'Без названия'}`}</option>
            ))}
          </select>
        </label>
        <BranchEditor key={active.node.id} map={map} branch={active.node} run={run} />
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
      </section>
    </>
  );
}

function BranchEditor({
  map,
  branch,
  run,
}: {
  map: CanvasObject;
  branch: NonNullable<CanvasObject['mindMapNodes']>[number];
  run: (action: MindMapAction) => void;
}) {
  const setMindMapLinks = useCanvasStore((state) => state.setMindMapLinks);
  const [draft, setDraft] = useState<string>();
  const value = draft ?? branch.text;
  const nodes = map.mindMapNodes ?? [];
  const children = mindMapChildren(nodes);
  const siblings = branch.parentId ? (children.get(branch.parentId) ?? []) : [];
  const index = siblings.findIndex(({ id }) => id === branch.id);
  const descendants = new Set(mindMapBranch(children, branch.id));
  const root = branch.id === MIND_MAP_ROOT;
  const options = nodes.filter((node) => !descendants.has(node.id));
  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          run({ type: 'edit', text: value });
          setDraft(undefined);
        }}
      >
        <input
          id="mindmap-branch-title"
          className="field min-w-0 flex-1"
          aria-label="Текст ветви"
          maxLength={MAX_MIND_MAP_TEXT}
          value={value}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="submit"
          className="button-secondary px-2"
          disabled={value.trim() === branch.text}
        >
          ОК
        </button>
      </form>
      <div
        className="flex items-center justify-between gap-1"
        role="group"
        aria-label="Действия ветви"
      >
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-gray-100"
          title="Добавить дочернюю ветвь"
          aria-label="Добавить дочернюю ветвь"
          onClick={() => run({ type: 'add', id: generateUUID() })}
        >
          <Plus size={17} />
        </button>
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-gray-100 disabled:opacity-40"
          disabled={!children.has(branch.id)}
          aria-label={branch.collapsed ? 'Раскрыть ветвь' : 'Свернуть ветвь'}
          onClick={() => run({ type: 'toggle' })}
        >
          {branch.collapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
        </button>
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-gray-100 disabled:opacity-40"
          disabled={index <= 0}
          aria-label="Ветвь выше"
          onClick={() => run({ type: 'reorder', delta: -1 })}
        >
          <ArrowUp size={17} />
        </button>
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-gray-100 disabled:opacity-40"
          disabled={index < 0 || index >= siblings.length - 1}
          aria-label="Ветвь ниже"
          onClick={() => run({ type: 'reorder', delta: 1 })}
        >
          <ArrowDown size={17} />
        </button>
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-gray-100"
          title="Связи узла"
          aria-label="Связи узла"
          onClick={() => setMindMapLinks({ mapId: map.id, nodeId: branch.id })}
        >
          <Link2 size={17} />
        </button>
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-gray-100 disabled:opacity-40"
          disabled={root}
          aria-label="Удалить ветвь"
          onClick={() => run({ type: 'remove' })}
        >
          <Trash2 size={17} />
        </button>
      </div>
      <label className="grid gap-1">
        Стиль узла
        <select
          className="field w-full"
          aria-label="Стиль узла"
          value={branch.style}
          onChange={(event) => run({ type: 'style', style: event.target.value as MindMapStyle })}
        >
          <option value="plain">Без рамки</option>
          <option value="box">Прямоугольный</option>
          <option value="round">Скруглённый</option>
        </select>
      </label>
      {!root && (
        <label className="grid gap-1">
          Родительская ветвь
          <select
            className="field w-full min-w-0"
            aria-label="Родительская ветвь"
            value={branch.parentId ?? MIND_MAP_ROOT}
            onChange={(event) => run({ type: 'reparent', parentId: event.target.value })}
          >
            {options.map((node) => (
              <option key={node.id} value={node.id}>
                {node.text || 'Без названия'}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
