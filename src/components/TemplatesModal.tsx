import {
  ArrowLeft,
  ArrowUpRight,
  LayoutTemplate,
  MousePointer2,
  Pin,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TEMPLATE_CATEGORIES, TEMPLATES, type Template } from '../lib/templates';
import { TOOL_CATEGORIES, TOOL_EXAMPLES } from '../lib/tool-examples';
import { useCanvasStore, type LibraryMode } from '../stores/canvasStore';
import { objectsMap, undoManager, ydoc } from '../lib/yjs';
import { toolShortcuts } from '../lib/board-keyboard';
import { objectBounds } from '../lib/board-align';
import { connectorPoints } from '../lib/connectors.js';
import type { CanvasObject } from '../types';
import { CanvasPreview } from './BoardCover';
import { ModalDialog } from './ModalDialog';

type LibraryEntry = Template | (typeof TOOL_EXAMPLES)[number];
const PINNED_TOOLS_KEY = 'amartu-pinned-tools';
const PINNED = 'Закреплённые';

function readPinnedTools(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PINNED_TOOLS_KEY) || '[]');
    return Array.isArray(saved)
      ? TOOL_EXAMPLES.filter((tool) => saved.includes(tool.id)).map((tool) => tool.id)
      : [];
  } catch {
    return [];
  }
}

function bounds(objects: CanvasObject[]) {
  const byId = new Map(objects.map((object) => [object.id, object]));
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const object of objects) {
    const points = object.type === 'arrow' ? connectorPoints(object, byId) : object.points;
    if (points?.length) {
      for (let i = 0; i < points.length; i += 2) {
        left = Math.min(left, object.x + points[i]);
        right = Math.max(right, object.x + points[i]);
        top = Math.min(top, object.y + points[i + 1]);
        bottom = Math.max(bottom, object.y + points[i + 1]);
      }
      continue;
    }
    const box = objectBounds(object);
    left = Math.min(left, box.left);
    right = Math.max(right, box.right);
    top = Math.min(top, box.top - (object.type === 'frame' ? 28 : 0));
    bottom = Math.max(bottom, box.bottom);
  }
  return { left, right, top, bottom };
}

function insertTemplate(template: Template, example: boolean) {
  const objects = template.create(0, 0, example);
  const { scale, stagePos, setTool, select } = useCanvasStore.getState();
  const { left, right, top, bottom } = bounds(objects);
  const width = right - left;
  const height = bottom - top;
  const screenLeft = 90;
  const screenTop = 98;
  const screenRight = window.innerWidth - 26;
  const screenBottom = window.innerHeight - 82;
  const screenX = (screenLeft + screenRight) / 2;
  const screenY = (screenTop + screenBottom) / 2;
  let worldX = (screenX - stagePos.x) / scale;
  const worldY = (screenY - stagePos.y) / scale;
  const existing = [...objectsMap.values()];
  const occupied = bounds(existing);
  if (
    existing.length &&
    worldX + width / 2 >= occupied.left &&
    worldX - width / 2 <= occupied.right &&
    worldY + height / 2 >= occupied.top &&
    worldY - height / 2 <= occupied.bottom
  )
    worldX = occupied.right + 72 + width / 2;

  const dx = worldX - (left + right) / 2;
  const dy = worldY - (top + bottom) / 2;
  const fit = Math.max(
    0.1,
    Math.min(scale, (screenRight - screenLeft) / width, (screenBottom - screenTop) / height),
  );
  let nextZ = 0;
  for (const object of existing) nextZ = Math.max(nextZ, object.zIndex + 1);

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

function GalleryPreview({ entry }: { entry: LibraryEntry }) {
  const image = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = image.current;
    if (!element) return;
    const observer = new IntersectionObserver(([item]) => {
      setVisible(item.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const objects = useMemo(() => ('create' in entry ? entry.create(0, 0) : entry.preview), [entry]);
  return (
    <span ref={image} className="board-library-image" aria-hidden="true">
      {visible && <CanvasPreview objects={objects} />}
    </span>
  );
}

function searchWords(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/ё/g, 'е')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

export function TemplatesModal({
  initialMode,
  onClose,
}: {
  initialMode: LibraryMode;
  onClose: () => void;
}) {
  const titleId = useId();
  const [mode, setMode] = useState(initialMode);
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<LibraryEntry | null>(null);
  const [example, setExample] = useState(true);
  const [pinned, setPinned] = useState(readPinnedTools);
  const library = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const cardToFocus = useRef<string>();
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const preview = useMemo(
    () => selected && ('create' in selected ? selected.create(0, 0, example) : selected.preview),
    [selected, example],
  );
  const categories = mode === 'templates' ? TEMPLATE_CATEGORIES : TOOL_CATEGORIES;
  const entries: LibraryEntry[] = mode === 'templates' ? TEMPLATES : TOOL_EXAMPLES;
  const terms = searchWords(query);
  const filtered = entries.filter((entry) => {
    if (category === PINNED ? !pinned.includes(entry.id) : category && entry.category !== category)
      return false;
    const words = searchWords(
      [entry.name, entry.category, entry.keywords, entry.description].join(' '),
    );
    return terms.every((term) => words.some((word) => word.startsWith(term)));
  });
  if (mode === 'tools') {
    filtered.sort(
      (left, right) => Number(pinned.includes(right.id)) - Number(pinned.includes(left.id)),
    );
  }

  function switchMode(next: LibraryMode) {
    if (next === mode) return;
    setMode(next);
    setCategory('');
    setQuery('');
  }

  function togglePin(id: string) {
    const next = pinned.includes(id) ? pinned.filter((item) => item !== id) : [...pinned, id];
    setPinned(next);
    try {
      localStorage.setItem(PINNED_TOOLS_KEY, JSON.stringify(next));
    } catch {
      // #ENG The pin remains available for the current dialog if browser storage is disabled.
      // #RU Если браузер отключил хранилище, отметка остаётся доступной в открытом окне.
    }
  }

  function apply(entry: LibraryEntry) {
    if ('create' in entry) insertTemplate(entry, example);
    else {
      useCanvasStore.getState().setTool(entry.tool);
      if (entry.preset) useCanvasStore.setState(entry.preset);
    }
    onClose();
  }

  useLayoutEffect(() => {
    if (selected) {
      library.current?.closest('dialog')?.scrollTo(0, 0);
      detailTitle.current?.focus({ preventScroll: true });
    } else if (cardToFocus.current) {
      const card = library.current?.querySelector<HTMLButtonElement>(
        `[data-library-entry="${cardToFocus.current}"]`,
      );
      (card ?? searchInput.current)?.focus();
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
          <h2 id={titleId}>
            {mode === 'templates' ? 'Библиотека шаблонов' : 'Библиотека инструментов'}
          </h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Закрыть библиотеку"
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
                {preview && <CanvasPreview objects={preview} />}
              </div>
              <div className="board-library-detail-info">
                <h3 ref={detailTitle} tabIndex={-1}>
                  {selected.name}
                  {'tool' in selected && selected.id === selected.tool && (
                    <kbd aria-hidden="true">{toolShortcuts[selected.tool]}</kbd>
                  )}
                </h3>
                <p>{selected.description}</p>
                <ul>
                  {selected.instructions.map((instruction) => (
                    <li key={instruction}>{instruction}</li>
                  ))}
                </ul>
                {'create' in selected && (
                  <fieldset className="board-library-variants">
                    <legend>Содержимое шаблона</legend>
                    <label>
                      <input
                        type="radio"
                        name={titleId}
                        checked={example}
                        onChange={() => setExample(true)}
                      />{' '}
                      С примером
                    </label>
                    <label>
                      <input
                        type="radio"
                        name={titleId}
                        checked={!example}
                        onChange={() => setExample(false)}
                      />{' '}
                      Пустой
                    </label>
                  </fieldset>
                )}
                <div className="board-library-actions">
                  <button type="button" className="button-primary" onClick={() => apply(selected)}>
                    {'create' in selected ? (
                      <Plus size={17} aria-hidden="true" />
                    ) : (
                      <MousePointer2 size={17} aria-hidden="true" />
                    )}
                    {'create' in selected ? 'Добавить на доску' : 'Выбрать инструмент'}
                  </button>
                  {'tool' in selected && (
                    <button
                      type="button"
                      className="button-quiet"
                      aria-pressed={pinned.includes(selected.id)}
                      onClick={() => togglePin(selected.id)}
                    >
                      <Pin size={16} aria-hidden="true" /> Закрепить
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="board-library-controls">
              <div className="board-library-nav" role="group" aria-label="Раздел библиотеки">
                <button
                  type="button"
                  aria-pressed={mode === 'templates'}
                  onClick={() => switchMode('templates')}
                >
                  <LayoutTemplate size={16} aria-hidden="true" /> Шаблоны
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'tools'}
                  onClick={() => switchMode('tools')}
                >
                  <MousePointer2 size={16} aria-hidden="true" /> Инструменты
                </button>
              </div>
              <label className="board-library-search">
                <Search size={16} aria-hidden="true" />
                <input
                  ref={searchInput}
                  type="search"
                  aria-label="Поиск по библиотеке"
                  placeholder={mode === 'templates' ? 'Найти шаблон' : 'Найти инструмент'}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
            </div>
            <div className="board-library-catalog">
              <div className="board-library-categories" role="group" aria-label="Категории">
                {['', ...categories, ...(mode === 'tools' ? [PINNED] : [])].map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={category === item}
                    onClick={() => setCategory(item)}
                  >
                    {item || 'Все категории'}
                  </button>
                ))}
              </div>
              {filtered.length === 0 ? (
                <p className="board-library-empty" role="status">
                  {category === PINNED && !query.trim()
                    ? 'Закрепите нужный инструмент из его карточки.'
                    : 'По этому запросу ничего не найдено.'}
                </p>
              ) : (
                <div className="board-library-grid">
                  {filtered.map((entry) => (
                    <button
                      type="button"
                      key={entry.id}
                      data-library-entry={entry.id}
                      aria-label={entry.name}
                      className="board-library-card"
                      onClick={() => {
                        cardToFocus.current = entry.id;
                        setExample(true);
                        setSelected(entry);
                      }}
                    >
                      <GalleryPreview entry={entry} />
                      <span className="board-library-card-label">
                        {entry.name}
                        {mode === 'tools' && pinned.includes(entry.id) ? (
                          <Pin size={15} aria-hidden="true" />
                        ) : (
                          <ArrowUpRight size={15} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </ModalDialog>
  );
}
