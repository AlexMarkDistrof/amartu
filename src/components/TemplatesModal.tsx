import { ArrowLeft, ArrowUpRight, LayoutTemplate, MousePointer2, Plus, X } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TEMPLATES, type Template } from '../lib/templates';
import { TOOL_EXAMPLES } from '../lib/tool-examples';
import { useCanvasStore } from '../stores/canvasStore';
import { objectsMap, undoManager, ydoc } from '../lib/yjs';
import type { CanvasObject } from '../types';
import { CanvasPreview } from './BoardCover';
import { ModalDialog } from './ModalDialog';

type LibraryEntry = {
  id: string;
  name: string;
  description: string;
  instructions: string[];
  preview: CanvasObject[];
  apply: () => void;
};

function insertTemplate(template: Template) {
  const objects = template.create(0, 0);
  const { scale, stagePos, setTool, select } = useCanvasStore.getState();
  const left = Math.min(...objects.map((object) => object.x));
  const right = Math.max(...objects.map((object) => object.x + object.width));
  const top = Math.min(...objects.map((object) => object.y));
  const bottom = Math.max(...objects.map((object) => object.y + object.height));
  const screenX = window.innerWidth / 2;
  const screenY = window.innerHeight / 2;
  const worldX = (screenX - stagePos.x) / scale;
  const worldY = (screenY - stagePos.y) / scale;
  const dx = worldX - (left + right) / 2;
  const dy = worldY - (top + bottom) / 2;
  const fit = Math.max(
    0.1,
    Math.min(scale, (screenX * 1.6) / (right - left), (screenY * 1.5) / (bottom - top)),
  );
  let nextZ = 0;
  for (const object of objectsMap.values()) nextZ = Math.max(nextZ, object.zIndex + 1);

  undoManager.stopCapturing();
  ydoc.transact(() => {
    for (const object of objects) {
      objectsMap.set(object.id, { ...object, x: object.x + dx, y: object.y + dy, zIndex: nextZ++ });
    }
  });
  undoManager.stopCapturing();
  setTool('select');
  select(objects.map((object) => object.id));
  useCanvasStore.setState({
    scale: fit,
    stagePos: { x: screenX - worldX * fit, y: screenY - worldY * fit },
  });
}

export function TemplatesModal({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const [mode, setMode] = useState<'templates' | 'tools'>('templates');
  const [selected, setSelected] = useState<LibraryEntry | null>(null);
  const library = useRef<HTMLDivElement>(null);
  const cardToFocus = useRef<string>();
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const templates = useMemo<LibraryEntry[]>(
    () =>
      TEMPLATES.map((template) => ({
        ...template,
        preview: template.create(0, 0),
        apply: () => insertTemplate(template),
      })),
    [],
  );
  const tools = useMemo<LibraryEntry[]>(
    () =>
      TOOL_EXAMPLES.map((tool) => ({
        ...tool,
        apply: () => useCanvasStore.getState().setTool(tool.id),
      })),
    [],
  );

  useLayoutEffect(() => {
    if (selected) {
      library.current?.closest('dialog')?.scrollTo(0, 0);
      detailTitle.current?.focus({ preventScroll: true });
    } else if (cardToFocus.current) {
      library.current
        ?.querySelector<HTMLButtonElement>(`[data-library-entry="${cardToFocus.current}"]`)
        ?.focus();
      cardToFocus.current = undefined;
    }
  }, [selected]);

  return (
    <ModalDialog
      className="theme-dialog board-library"
      labelledBy={titleId}
      onClose={onClose}
      closeOnBackdrop
    >
      <div ref={library} className="board-library-content">
        <div className="board-library-heading">
          <h2 id={titleId}>Библиотека шаблонов</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Закрыть шаблоны"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {selected ? (
          <>
            <button
              type="button"
              className="board-library-back button-quiet"
              onClick={() => setSelected(null)}
            >
              <ArrowLeft size={15} aria-hidden="true" />{' '}
              {mode === 'templates' ? 'Все шаблоны' : 'Все инструменты'}
            </button>
            <div className="board-library-detail">
              <div className="board-library-image" aria-hidden="true">
                <CanvasPreview objects={selected.preview} />
              </div>
              <div className="board-library-detail-info">
                <h3 ref={detailTitle} tabIndex={-1}>
                  {selected.name}
                </h3>
                <p>{selected.description}</p>
                <ul>
                  {selected.instructions.map((instruction) => (
                    <li key={instruction}>{instruction}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => {
                    selected.apply();
                    onClose();
                  }}
                >
                  {mode === 'templates' ? (
                    <Plus size={17} aria-hidden="true" />
                  ) : (
                    <MousePointer2 size={17} aria-hidden="true" />
                  )}
                  {mode === 'templates' ? 'Добавить на доску' : 'Выбрать инструмент'}
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="board-library-nav" aria-label="Раздел библиотеки">
              <button
                type="button"
                aria-pressed={mode === 'templates'}
                onClick={() => setMode('templates')}
              >
                <LayoutTemplate size={16} aria-hidden="true" /> Шаблоны
              </button>
              <button
                type="button"
                aria-pressed={mode === 'tools'}
                onClick={() => setMode('tools')}
              >
                <MousePointer2 size={16} aria-hidden="true" /> Инструменты
              </button>
            </div>
            <div className="board-library-grid">
              {(mode === 'templates' ? templates : tools).map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  data-library-entry={entry.id}
                  aria-label={entry.name}
                  className="board-library-card"
                  onClick={() => {
                    cardToFocus.current = entry.id;
                    setSelected(entry);
                  }}
                >
                  <span className="board-library-image" aria-hidden="true">
                    <CanvasPreview objects={entry.preview} />
                  </span>
                  <span className="board-library-card-label">
                    {entry.name}
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </ModalDialog>
  );
}
