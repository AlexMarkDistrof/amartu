import { useState } from 'react';
import { X } from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { isMindMapLinkTarget, layoutMindMap, MAX_MIND_MAP_LINKS } from '../lib/mind-map.js';
import { applyMindMapAction, getBoardRole, readBoardObject } from '../lib/yjs';
import { type MindMapBranchRef, useCanvasStore } from '../stores/canvasStore';
import type { CanvasObject } from '../types';
import { ModalDialog } from './ModalDialog';

function targetLabel(object: CanvasObject) {
  return object.type === 'table'
    ? `Таблица · ${object.table?.title}`
    : `Документ · ${object.document?.title}`;
}

function visibleBranch(map: CanvasObject | undefined, nodeId: string) {
  if (map?.type !== 'mindmap') return undefined;
  return layoutMindMap(map.mindMapNodes).nodes.find(({ node }) => node.id === nodeId)?.node;
}

export function MindMapLinksDialog({ readOnly }: { readOnly: boolean }) {
  const branch = useCanvasStore((state) => state.mindMapLinks);
  return branch && <BranchLinks key={JSON.stringify(branch)} branch={branch} readOnly={readOnly} />;
}

function BranchLinks({
  branch: { mapId, nodeId },
  readOnly,
}: {
  branch: MindMapBranchRef;
  readOnly: boolean;
}) {
  const objects = useCanvasObjects();
  const map = objects.find((object) => object.id === mapId);
  const node = visibleBranch(map, nodeId);
  const links = node?.linkedObjectIds ?? [];
  const targets = objects.filter(isMindMapLinkTarget);
  const targetsById = new Map(targets.map((object) => [object.id, object]));
  const options = targets.filter((object) => !links.includes(object.id));
  const editable = !readOnly && !map?.isLocked && Boolean(node);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const close = () => useCanvasStore.getState().setMindMapLinks(null);

  function change(type: 'link' | 'unlink', objectId: string) {
    try {
      applyMindMapAction(mapId, nodeId, { type, objectId });
      setSelected('');
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось изменить связь.');
    }
  }

  function open(objectId: string) {
    const current = visibleBranch(readBoardObject(mapId), nodeId);
    if (
      getBoardRole() === null ||
      !current?.linkedObjectIds?.includes(objectId) ||
      !isMindMapLinkTarget(readBoardObject(objectId))
    ) {
      setError('Связанный объект недоступен.');
      return;
    }
    useCanvasStore.getState().setEditingId(objectId);
  }

  return (
    <ModalDialog
      labelledBy="mindmap-links-title"
      className="theme-dialog theme-scope !w-[min(460px,calc(100vw-24px))]"
      onClose={close}
    >
      <header className="!m-0 items-center justify-between gap-3 border-b border-[var(--border)] p-4">
        <h2 id="mindmap-links-title" className="!m-0">
          Связи узла
        </h2>
        <button
          type="button"
          aria-label="Закрыть связи узла"
          className="icon-button"
          onClick={close}
        >
          <X size={18} />
        </button>
      </header>
      <div className="space-y-3 p-4 text-sm">
        {node ? (
          <>
            <p className="break-words font-medium">{node.text || 'Без названия'}</p>
            {links.length ? (
              <ul aria-label="Связанные объекты" className="divide-y divide-[var(--border)]">
                {links.map((id) => {
                  const target = targetsById.get(id);
                  const label = target ? targetLabel(target) : 'Объект недоступен';
                  return (
                    <li key={id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0 break-words">{label}</span>
                      <div className="flex shrink-0 items-center gap-1">
                        {target && (
                          <button
                            type="button"
                            className="button-secondary"
                            aria-label={`Открыть ${label}`}
                            onClick={() => open(id)}
                          >
                            Открыть
                          </button>
                        )}
                        {editable && (
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Убрать связь с объектом «${label}»`}
                            title="Убрать связь"
                            onClick={() => change('unlink', id)}
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>У узла пока нет связей.</p>
            )}
          </>
        ) : (
          <p>Ветвь недоступна.</p>
        )}
        {editable &&
          (links.length >= MAX_MIND_MAP_LINKS ? (
            <p>К узлу можно привязать до {MAX_MIND_MAP_LINKS} объектов.</p>
          ) : options.length ? (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (options.some((object) => object.id === selected)) change('link', selected);
              }}
            >
              <label className="grid gap-1">
                Документ или таблица
                <select
                  className="field min-w-0"
                  value={options.some((object) => object.id === selected) ? selected : ''}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Выберите объект</option>
                  {options.map((object) => (
                    <option key={object.id} value={object.id}>
                      {targetLabel(object)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className="button-primary"
                disabled={!options.some((object) => object.id === selected)}
              >
                Добавить связь
              </button>
            </form>
          ) : (
            <p>Нет других документов или таблиц для связи.</p>
          ))}
        {error && <p role="alert">{error}</p>}
      </div>
    </ModalDialog>
  );
}
