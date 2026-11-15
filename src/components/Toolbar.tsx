import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { useCanvasStore, ToolType } from '../stores/canvasStore';
import { undoManager } from '../lib/yjs';
import {
  boardShortcutForEvent,
  shortcutAttributes,
  useBoardShortcuts,
} from '../lib/board-keyboard';
import { Diamond, Frame, Network, Plus, SquareCheck } from 'lucide-react';

const COLORS = [
  '#fef08a',
  '#bbf7d0',
  '#bfdbfe',
  '#fbcfe8',
  '#e5e7eb',
  '#fecaca',
  '#fed7aa',
  '#a7f3d0',
  '#fde047',
  '#86efac',
  '#93c5fd',
  '#f9a8d4',
  '#d1d5db',
  '#fca5a5',
  '#fdba74',
  '#6ee7b7',
];

const PEN_COLORS = [
  '#1f2937',
  '#6b7280',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#ec4899',
];

const PEN_WIDTHS = [
  { label: 'Тонкая', width: 2 },
  { label: 'Средняя', width: 4 },
  { label: 'Толстая', width: 8 },
  { label: 'Маркер', width: 18 },
];

const SHAPES = [
  {
    id: 'rect',
    label: 'Прямоугольник',
    icon: <div className="h-4 w-4 rounded-sm border-2 border-current" />,
  },
  {
    id: 'circle',
    label: 'Круг',
    icon: <div className="h-4 w-4 rounded-full border-2 border-current" />,
  },
  {
    id: 'triangle',
    label: 'Треугольник',
    icon: (
      <div className="h-0 w-0 border-x-[8px] border-b-[14px] border-x-transparent border-b-current" />
    ),
  },
  { id: 'diamond', label: 'Ромб', icon: <Diamond size={18} /> },
  { id: 'checkbox', label: 'Чекбокс', icon: <SquareCheck size={18} /> },
] as const;

const Icons = {
  select: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
    </svg>
  ),
  sticky: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3z" />
      <path d="M15 3v6h6" />
    </svg>
  ),
  shape: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
    </svg>
  ),
  text: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="4 7 4 4 20 4 20 7" />
      <line x1="9" y1="20" x2="15" y2="20" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </svg>
  ),
  arrow: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="5" y1="19" x2="19" y2="5" />
      <polyline points="12 5 19 5 19 12" />
    </svg>
  ),
  pen: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 19l7-7 3 3-7 7-3-3z"></path>
      <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"></path>
      <path d="M2 2l7.586 7.586"></path>
      <circle cx="11" cy="11" r="2"></circle>
    </svg>
  ),
  templates: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  ),
  undo: (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 00-9-9 9 9 0 00-6 2.3L3 13" />
    </svg>
  ),
  redo: (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 7v6h-6" />
      <path d="M3 17a9 9 0 019-9 9 9 0 016 2.3l3 2.7" />
    </svg>
  ),
};

export function Toolbar() {
  const {
    tool,
    setTool,
    setLibraryMode,
    stickyColor,
    setStickyColor,
    shapeColor,
    setShapeColor,
    penColor,
    setPenColor,
    penWidth,
    setPenWidth,
    penOpacity,
    setPenOpacity,
  } = useCanvasStore();
  const shortcuts = useBoardShortcuts();
  const [activeFlyout, setActiveFlyout] = useState<string | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const shapesButton = useRef<HTMLButtonElement>(null);
  const shapeChoices = useRef<HTMLDivElement>(null);
  const shapeActive = SHAPES.some((shape) => shape.id === tool);
  const shapesOpen = activeFlyout === 'shapes';

  const closeShapes = useCallback(() => {
    setActiveFlyout(null);
    shapesButton.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!shapesOpen) return;
    const choices = shapeChoices.current;
    (
      choices?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ??
      choices?.querySelector('button')
    )?.focus();
  }, [shapesOpen]);

  useEffect(() => {
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setActiveFlyout(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => document.removeEventListener('pointerdown', handlePointerDownOutside);
  }, []);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      const state = useCanvasStore.getState();
      if (state.editingId) return;
      if (
        shapesOpen &&
        event.key === 'Escape' &&
        !event.isComposing &&
        !event.defaultPrevented &&
        !document.querySelector('dialog:modal')
      ) {
        event.preventDefault();
        closeShapes();
        return;
      }
      const shortcut = boardShortcutForEvent(event);
      if (!shortcut || shortcut === 'import' || shortcut === 'export') return;
      event.preventDefault();
      if (shortcut === 'shapes') {
        if (shapesOpen) closeShapes();
        else setActiveFlyout('shapes');
        return;
      }
      setActiveFlyout(null);
      if (state.tool !== shortcut) state.setTool(shortcut);
    }
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [shapesOpen, closeShapes]);

  const handleToolClick = (id: ToolType, hasFlyout: boolean) => {
    setTool(id);
    if (hasFlyout) {
      setActiveFlyout((prev) => (prev === id ? null : id));
    } else {
      setActiveFlyout(null);
    }
  };

  return (
    <div
      ref={toolbarRef}
      className="editor-toolbar absolute top-1/2 left-4 -translate-y-1/2 z-50 flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1.5 bg-white p-1.5 rounded-2xl shadow-xl border border-gray-200">
        <button
          onClick={() => handleToolClick('select', false)}
          className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all ${tool === 'select' ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
          {...shortcutAttributes('select', shortcuts)}
          aria-pressed={tool === 'select'}
        >
          {Icons.select}
        </button>

        <button
          onClick={() => handleToolClick('sticky', true)}
          className={`relative flex items-center justify-center w-12 h-12 rounded-xl transition-all ${tool === 'sticky' || activeFlyout === 'sticky' ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
          {...shortcutAttributes('sticky', shortcuts)}
          aria-pressed={tool === 'sticky'}
        >
          {Icons.sticky}
          <div className="absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-t-[4px] border-t-current border-r-[4px] border-r-transparent opacity-50"></div>
        </button>

        <button
          ref={shapesButton}
          onClick={() => (shapesOpen ? closeShapes() : setActiveFlyout('shapes'))}
          className={`relative flex items-center justify-center w-12 h-12 rounded-xl transition-all ${shapeActive || shapesOpen ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
          {...shortcutAttributes('shapes', shortcuts)}
          aria-expanded={shapesOpen}
          aria-controls={shapesOpen ? 'board-shapes' : undefined}
          aria-pressed={shapeActive}
        >
          {Icons.shape}
          <div className="absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-t-[4px] border-t-current border-r-[4px] border-r-transparent opacity-50"></div>
        </button>

        <button
          onClick={() => handleToolClick('pen', true)}
          className={`relative flex items-center justify-center w-12 h-12 rounded-xl transition-all ${tool === 'pen' || activeFlyout === 'pen' ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
          {...shortcutAttributes('pen', shortcuts)}
          aria-pressed={tool === 'pen'}
        >
          {Icons.pen}
          <div className="absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-t-[4px] border-t-current border-r-[4px] border-r-transparent opacity-50"></div>
        </button>

        <button
          onClick={() => handleToolClick('frame', false)}
          {...shortcutAttributes('frame', shortcuts)}
          aria-pressed={tool === 'frame'}
          className={`flex h-12 w-12 items-center justify-center rounded-xl ${tool === 'frame' ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
        >
          <Frame size={22} />
        </button>

        <button
          type="button"
          onClick={() => handleToolClick('mindmap', false)}
          title="Карта идей"
          aria-label="Карта идей"
          aria-pressed={tool === 'mindmap'}
          className={`flex h-12 w-12 items-center justify-center rounded-xl ${tool === 'mindmap' ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
        >
          <Network size={22} aria-hidden="true" />
        </button>

        <button
          onClick={() => handleToolClick('text', false)}
          className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all ${tool === 'text' ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
          {...shortcutAttributes('text', shortcuts)}
          aria-pressed={tool === 'text'}
        >
          {Icons.text}
        </button>

        <button
          onClick={() => handleToolClick('arrow', false)}
          className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all ${tool === 'arrow' ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'}`}
          {...shortcutAttributes('arrow', shortcuts)}
          aria-pressed={tool === 'arrow'}
        >
          {Icons.arrow}
        </button>

        <div className="w-full h-px bg-gray-200 my-0.5"></div>

        <button
          onClick={() => {
            setActiveFlyout(null);
            setLibraryMode('templates');
          }}
          className="flex items-center justify-center w-12 h-12 rounded-xl text-gray-600 hover:bg-gray-100 transition-all"
          title="Шаблоны"
        >
          {Icons.templates}
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveFlyout(null);
            setLibraryMode('tools');
          }}
          className="flex h-12 w-12 items-center justify-center rounded-xl text-gray-600 transition-all hover:bg-gray-100"
          title="Библиотека инструментов"
        >
          <Plus size={22} aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col gap-1 bg-white p-1.5 rounded-2xl shadow-xl border border-gray-200">
        <button
          onClick={() => undoManager.undo()}
          className="flex items-center justify-center w-10 h-10 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
          title="Отменить (Ctrl+Z)"
          aria-keyshortcuts="Control+Z Meta+Z"
        >
          {Icons.undo}
        </button>
        <button
          onClick={() => undoManager.redo()}
          className="flex items-center justify-center w-10 h-10 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
          title="Повторить (Ctrl+Shift+Z)"
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
        >
          {Icons.redo}
        </button>
      </div>

      {activeFlyout === 'sticky' && (
        <div className="absolute left-16 top-12 ml-2 bg-white p-3 rounded-xl shadow-2xl border border-gray-200 w-56 animate-in slide-in-from-left-2 duration-200">
          <div className="text-xs font-semibold text-gray-500 mb-2 uppercase">Цвет стикера</div>
          <div className="grid grid-cols-4 gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Цвет стикера ${c}`}
                aria-pressed={stickyColor === c}
                onClick={() => setStickyColor(c)}
                className={`w-10 h-10 rounded-lg border border-gray-200 hover:scale-110 transition-transform ${stickyColor === c ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
      )}

      {activeFlyout === 'pen' && (
        <div className="absolute left-16 top-36 ml-2 w-64 rounded-xl border border-gray-200 bg-white p-3 shadow-2xl animate-in slide-in-from-left-2 duration-200">
          <div className="mb-2 text-xs font-semibold uppercase text-gray-500">Цвет линии</div>
          <div className="grid grid-cols-5 gap-2">
            {PEN_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Выбрать цвет ${color}`}
                aria-pressed={penColor === color}
                onClick={() => setPenColor(color)}
                className={`h-9 w-9 rounded-full border border-gray-200 transition-transform hover:scale-110 ${penColor === color ? 'ring-2 ring-blue-500 ring-offset-2' : ''}`}
                style={{ backgroundColor: color }}
              />
            ))}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <span className="text-xs text-gray-500">Свой цвет</span>
            <input
              type="color"
              value={penColor}
              onChange={(event) => setPenColor(event.target.value)}
              className="h-8 w-8 cursor-pointer rounded border-0 p-0"
              aria-label="Свой цвет линии"
            />
          </div>

          <div className="my-3 h-px bg-gray-200" />

          <div className="mb-2 text-xs font-semibold uppercase text-gray-500">Толщина</div>
          <div className="flex gap-2">
            {PEN_WIDTHS.map(({ label, width }) => (
              <button
                key={width}
                type="button"
                title={label}
                aria-pressed={penWidth === width}
                onClick={() => setPenWidth(width)}
                className={`flex h-10 flex-1 items-center justify-center rounded-lg border transition-colors ${penWidth === width ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'}`}
              >
                <span className="rounded-full bg-current" style={{ width: 22, height: width }} />
              </button>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="pen-opacity" className="text-xs text-gray-500">
              Непрозрачность
            </label>
            <input
              id="pen-opacity"
              type="range"
              min="0.1"
              max="1"
              step="0.1"
              value={penOpacity}
              onChange={(event) => setPenOpacity(Number(event.target.value))}
              className="min-w-0 flex-1 accent-blue-600"
            />
            <span className="w-8 text-right text-xs tabular-nums text-gray-600">
              {Math.round(penOpacity * 100)}%
            </span>
          </div>
        </div>
      )}

      {shapesOpen && (
        <section
          id="board-shapes"
          aria-label="Выбор фигуры"
          className="absolute left-16 top-24 ml-2 bg-white p-3 rounded-xl shadow-2xl border border-gray-200 w-60 animate-in slide-in-from-left-2 duration-200 flex flex-col gap-3"
        >
          <div ref={shapeChoices} className="flex flex-col gap-1">
            {SHAPES.map((shape) => (
              <button
                key={shape.id}
                aria-pressed={tool === shape.id}
                onClick={() => {
                  setTool(shape.id);
                  closeShapes();
                }}
                className="flex items-center gap-3 px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-100 rounded-lg text-left"
              >
                <div className="w-5 h-5 flex items-center justify-center">{shape.icon}</div>
                {shape.label}
              </button>
            ))}
          </div>

          <div className="w-full h-px bg-gray-200"></div>

          <div>
            <div className="text-xs font-semibold text-gray-500 mb-2 uppercase">Цвет фигуры</div>
            <div className="grid grid-cols-4 gap-2 mb-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  aria-label={`Цвет фигуры ${c}`}
                  aria-pressed={shapeColor === c}
                  onClick={() => setShapeColor(c)}
                  className={`w-9 h-9 rounded-lg border border-gray-200 hover:scale-110 transition-transform ${shapeColor === c ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <label className="mt-2 flex items-center gap-2">
              <span className="text-xs text-gray-500">Свой цвет фигуры</span>
              <input
                type="color"
                value={shapeColor}
                onChange={(e) => setShapeColor(e.target.value)}
                className="w-8 h-8 p-0 border-0 rounded cursor-pointer"
              />
            </label>
          </div>
        </section>
      )}
    </div>
  );
}
