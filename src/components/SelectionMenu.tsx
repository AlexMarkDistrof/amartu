import { useState, useEffect, useRef } from 'react';
import {
  StickyNote,
  Type,
  Bold,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Users,
  Tag,
  SmilePlus,
  MessageCircle,
  Lock,
  Unlock,
  MoreVertical,
  ChevronDown,
  Copy,
  Trash2,
  CircleSlash,
  X,
  Square,
  Check,
  SlidersHorizontal,
  Layers,
  PaintBucket,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
} from 'lucide-react';
import { useCanvasStore } from '../stores/canvasStore';
import {
  alignSelection,
  changeSelectionFill,
  objectsMap,
  nextBoardZIndex,
  awareness,
  readBoardObject,
  putBoardObject,
  removeBoardObject,
  toggleCheckbox,
  undoManager,
} from '../lib/yjs';
import { generateUUID } from '../utils/uuid';
import { syncConfig } from '../lib/config';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import type { CanvasObject } from '../types';
import { connectorGeometry } from '../lib/connectors.js';
import { ConnectorFormatting } from './ConnectorFormatting';
import { canChangeFill, objectColors, objectTextColor } from '../lib/board-appearance';
import {
  alignmentActions,
  alignmentTargets,
  objectBounds,
  selectionBounds,
} from '../lib/board-align';
import { groupSelection } from '../lib/board-groups.js';

const corners = [0, 4, 8, 16, 24, 32];
const objectSizes = [120, 150, 220, 320];
const alignmentIcons = {
  left: AlignHorizontalJustifyStart,
  'center-x': AlignHorizontalJustifyCenter,
  right: AlignHorizontalJustifyEnd,
  top: AlignVerticalJustifyStart,
  'center-y': AlignVerticalJustifyCenter,
  bottom: AlignVerticalJustifyEnd,
};
const FONT_SIZES = [12, 14, 16, 18, 24, 32, 48, 64];
const FONT_FAMILIES = ['Inter', 'Arial', 'Times New Roman', 'Courier New', 'Georgia'];
const EMOJIS = ['👍', '❤️', '🔥', '👏', '😊', '💡', '✅', '🚀', '👀', '🎉', '😮', '🤔'];

type PopoverType =
  | 'fontFamily'
  | 'fontSize'
  | 'textColor'
  | 'fillColor'
  | 'selectionFill'
  | 'appearance'
  | 'tags'
  | 'emoji'
  | 'comment'
  | 'users'
  | 'more'
  | null;

export function SelectionMenu({ onOpenArrangement }: { onOpenArrangement: () => void }) {
  const objects = useCanvasObjects();
  const { selectedIds, select, scale, stagePos, contextMenu, setEditingId } = useCanvasStore();
  const [activePopover, setActivePopover] = useState<PopoverType>(null);
  const [tagInput, setTagInput] = useState('');
  const [commentInput, setCommentInput] = useState('');
  const [onlineUsers, setOnlineUsers] = useState<any[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActivePopover(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => document.removeEventListener('pointerdown', handlePointerDownOutside);
  }, []);

  useEffect(() => {
    const updateUsers = () => {
      const users: any[] = [];
      awareness.getStates().forEach((state) => {
        if (state.user) users.push(state.user);
      });
      setOnlineUsers(users);
    };
    awareness.on('change', updateUsers);
    updateUsers();
    return () => awareness.off('change', updateUsers);
  }, []);

  if (selectedIds.length > 1 && !contextMenu) {
    const ids = new Set(groupSelection(selectedIds, objects));
    const selected = objects.filter((object) => ids.has(object.id));
    if (selected.length < 2) return null;
    const bounds = selectionBounds(selected.map(objectBounds));
    const showAlignment = alignmentTargets(selected).length >= 2;
    const showFill = selected.every(canChangeFill);
    const paletteOpen = activePopover === 'selectionFill';
    const centerX = stagePos.x + ((bounds.left + bounds.right) / 2) * scale;
    const top = Math.max(
      82,
      Math.min(window.innerHeight - 54, stagePos.y + bounds.top * scale - 52),
    );
    const controlStyle =
      'flex h-9 w-8 items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100';
    return (
      <div
        ref={menuRef}
        role="group"
        aria-label="Действия с выделением"
        className="absolute z-50 flex -translate-x-1/2 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg"
        style={{
          left: Math.max(142, Math.min(window.innerWidth - 142, centerX)),
          top,
        }}
      >
        {showAlignment && (
          <div
            role="group"
            aria-label="Выравнивание объектов"
            className="flex border-r border-gray-200 pr-1"
          >
            {alignmentActions.map(([action, label]) => {
              const Icon = alignmentIcons[action];
              return (
                <button
                  type="button"
                  key={action}
                  title={label}
                  aria-label={label}
                  onClick={() => alignSelection(selectedIds, action)}
                  className={controlStyle}
                >
                  <Icon size={17} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
        {showFill && (
          <button
            type="button"
            title="Цвет заливки выделения"
            aria-label="Цвет заливки выделения"
            aria-expanded={paletteOpen}
            className={controlStyle}
            onClick={() => setActivePopover(paletteOpen ? null : 'selectionFill')}
          >
            <PaintBucket size={17} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          title="Группы и слои"
          aria-label="Группы и слои"
          className={controlStyle}
          onClick={() => {
            setActivePopover(null);
            onOpenArrangement();
          }}
        >
          <Layers size={17} aria-hidden="true" />
        </button>
        {showFill && paletteOpen && (
          <div
            role="group"
            aria-label="Палитра заливки выделения"
            className={`absolute left-1/2 grid w-[266px] -translate-x-1/2 grid-cols-7 gap-1 rounded-xl border border-gray-200 bg-white p-2 shadow-xl ${top > window.innerHeight - 230 ? 'bottom-full mb-2' : 'top-full mt-2'}`}
          >
            {objectColors.map((color) => (
              <button
                type="button"
                key={color}
                aria-label={`Цвет заливки ${color}`}
                aria-pressed={selected.every(
                  (object) => !object.isTransparent && object.color === color,
                )}
                className="h-8 w-8 rounded-md border border-gray-200 hover:border-blue-500 aria-pressed:ring-2 aria-pressed:ring-blue-500"
                style={{ backgroundColor: color }}
                onClick={() => {
                  changeSelectionFill(selectedIds, color);
                  setActivePopover(null);
                }}
              />
            ))}
          </div>
        )}
      </div>
    );
  }
  if (selectedIds.length !== 1) return null;

  const obj = objects.find((object) => object.id === selectedIds[0]);
  if (!obj || obj.type === 'pen' || obj.type === 'mindmap') return null;

  const handleUpdate = (updates: Partial<CanvasObject>, separateUndo = false) => {
    const current = objectsMap.get(obj.id);
    if (!current) return;
    if (current.isLocked && updates.isLocked !== false) return;
    if (separateUndo) {
      const keys = Object.keys(updates) as (keyof CanvasObject)[];
      if (keys.every((key) => updates[key] === current[key])) return;
      undoManager.stopCapturing();
    }
    objectsMap.set(obj.id, { ...current, ...updates });
    if (separateUndo) undoManager.stopCapturing();
  };
  const handleDelete = () => {
    selectedIds.forEach((id) => {
      const o = objectsMap.get(id);
      if (o && !o.isLocked) removeBoardObject(id);
    });
    select([]);
    setActivePopover(null);
  };

  const handleDuplicate = () => {
    const newObj = {
      ...obj,
      id: generateUUID(),
      x: obj.x + 20,
      y: obj.y + 20,
      zIndex: nextBoardZIndex(1),
      isLocked: false,
      groupId: undefined,
    };
    putBoardObject(newObj);
    select([newObj.id]);
    setActivePopover(null);
  };

  const addTag = () => {
    if (!tagInput.trim()) return;
    const newTags = [...(obj.tags || []), tagInput.trim()];
    handleUpdate({ tags: newTags });
    setTagInput('');
  };

  const removeTag = (tag: string) => {
    handleUpdate({ tags: obj.tags?.filter((t) => t !== tag) });
  };

  const addEmoji = (emoji: string) => {
    handleUpdate({ text: (obj.text || '') + ' ' + emoji });
    setActivePopover(null);
  };

  const addComment = () => {
    if (!commentInput.trim()) return;
    const newComments = [...(obj.comments || []), commentInput.trim()];
    handleUpdate({ comments: newComments });
    setCommentInput('');
  };

  const connectorAnchor =
    obj.type === 'arrow' ? connectorGeometry(obj, { get: readBoardObject }).label : null;
  const screenX = stagePos.x + (obj.x + (connectorAnchor?.x ?? 0)) * scale;
  const screenY = stagePos.y + (obj.y + (connectorAnchor?.y ?? 0)) * scale;
  const objWidth = obj.width * scale;

  const menuStyle: React.CSSProperties = {
    position: 'absolute',
    top: Math.max(82, screenY - 65),
    left:
      window.innerWidth < 760
        ? window.innerWidth / 2
        : Math.max(330, Math.min(window.innerWidth - 330, screenX + objWidth / 2)),
    transform: 'translateX(-50%)',
  };

  if (obj.type === 'kanban' || obj.type === 'table' || obj.type === 'document') {
    const labels = {
      table: 'Открыть таблицу',
      kanban: 'Открыть Канбан',
      document: 'Открыть документ',
    };
    return (
      <button
        type="button"
        className="z-50 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-lg hover:bg-gray-100"
        style={menuStyle}
        disabled={obj.type === 'kanban' && obj.isLocked}
        onClick={() => setEditingId(obj.id)}
      >
        {labels[obj.type]}
      </button>
    );
  }

  if (connectorAnchor) {
    return (
      <ConnectorFormatting
        key={obj.id}
        object={obj}
        style={{
          ...menuStyle,
          top: Math.max(82, Math.min(window.innerHeight - 310, screenY - 65)),
          left: Math.max(154, Math.min(window.innerWidth - 154, screenX)),
        }}
        onChange={(updates) => handleUpdate(updates, true)}
      />
    );
  }

  // #ENG Shapes and sticky notes share the text-formatting controls.
  // #RU Фигуры и стикеры используют общие настройки форматирования текста.
  const isShape = ['rect', 'circle', 'triangle', 'diamond', 'shape'].includes(obj.type);
  const hasText = ['text', 'sticky', 'checkbox'].includes(obj.type) || isShape;
  const canRound = ['sticky', 'rect', 'shape'].includes(obj.type);
  const radius = obj.cornerRadius ?? (obj.type === 'sticky' ? 4 : 8);

  const currentFontSize = obj.fontSize || (obj.type === 'text' ? 24 : 16);
  const currentFontFamily = obj.fontFamily || 'Inter';
  const currentTextColor = objectTextColor(obj);
  const isAutoSize = !obj.fontSize;

  const checkerboardStyle = {
    backgroundColor: 'transparent',
    backgroundImage:
      'linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%)',
    backgroundSize: '8px 8px',
    backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0px',
  };

  return (
    <div
      ref={menuRef}
      style={menuStyle}
      className="selection-menu z-50 flex items-center bg-white px-1.5 py-1.5 rounded-xl shadow-[0_2px_10px_rgba(0,0,0,0.08)] border border-gray-200"
    >
      <div className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-gray-100 cursor-default text-gray-700">
        {hasText ? (
          <StickyNote size={18} strokeWidth={1.5} />
        ) : (
          <Square size={18} strokeWidth={1.5} />
        )}
      </div>

      <div className="w-px h-5 bg-gray-200 mx-1" />

      {obj.type === 'checkbox' && (
        <button
          type="button"
          aria-label="Отметить выполнение"
          aria-pressed={Boolean(obj.checked)}
          disabled={obj.isLocked}
          onClick={() => toggleCheckbox(obj.id)}
          className={`flex h-8 w-8 items-center justify-center rounded-md ${obj.checked ? 'bg-blue-50 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
        >
          <Check size={18} aria-hidden="true" />
        </button>
      )}

      {hasText && (
        <div className="relative">
          <button
            onClick={() => setActivePopover(activePopover === 'fontFamily' ? null : 'fontFamily')}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors ${activePopover === 'fontFamily' ? 'bg-blue-50 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
          >
            <Type size={18} strokeWidth={1.5} />
            <span className="text-sm font-medium truncate max-w-[60px]">{currentFontFamily}</span>
          </button>
          {activePopover === 'fontFamily' && (
            <div className="absolute top-full mt-2 left-0 bg-white py-1 rounded-lg shadow-xl border border-gray-200 w-40 z-50">
              {FONT_FAMILIES.map((font) => (
                <button
                  key={font}
                  onClick={() => {
                    handleUpdate({ fontFamily: font });
                    setActivePopover(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 ${currentFontFamily === font ? 'text-blue-600 font-medium' : 'text-gray-700'}`}
                  style={{ fontFamily: font }}
                >
                  {font}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {hasText && (
        <div className="relative">
          <button
            onClick={() => setActivePopover(activePopover === 'fontSize' ? null : 'fontSize')}
            className={`flex items-center gap-1 px-2 py-1 rounded-md transition-colors ${activePopover === 'fontSize' ? 'bg-blue-50 text-blue-600' : 'text-gray-500 hover:bg-gray-100'}`}
          >
            <span className="text-sm">{isAutoSize ? 'Auto' : currentFontSize}</span>
            <ChevronDown size={14} strokeWidth={2} />
          </button>
          {activePopover === 'fontSize' && (
            <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-white py-1 rounded-lg shadow-xl border border-gray-200 w-24 z-50 max-h-60 overflow-y-auto">
              <button
                onClick={() => {
                  handleUpdate({ fontSize: undefined });
                  setActivePopover(null);
                }}
                className={`w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 ${isAutoSize ? 'text-blue-600 font-medium' : 'text-gray-700'}`}
              >
                Auto
              </button>
              {FONT_SIZES.map((size) => (
                <button
                  key={size}
                  onClick={() => {
                    handleUpdate({ fontSize: size });
                    setActivePopover(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 ${currentFontSize === size && !isAutoSize ? 'text-blue-600 font-medium' : 'text-gray-700'}`}
                >
                  {size}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {hasText && <div className="w-px h-5 bg-gray-200 mx-1" />}

      {hasText && (
        <>
          <button
            onClick={() => handleUpdate({ isBold: !obj.isBold })}
            className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${obj.isBold ? 'bg-blue-100 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
            title="Жирный"
          >
            <Bold size={18} strokeWidth={obj.isBold ? 3 : 2} />
          </button>
          {(
            [
              { value: 'left', label: 'По левому краю', Icon: AlignLeft },
              { value: 'center', label: 'По центру', Icon: AlignCenter },
              { value: 'right', label: 'По правому краю', Icon: AlignRight },
            ] as const
          ).map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={(obj.align || (obj.type === 'text' ? 'left' : 'center')) === value}
              onClick={() => {
                undoManager.stopCapturing();
                handleUpdate({ align: value });
                undoManager.stopCapturing();
              }}
              className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${(obj.align || (obj.type === 'text' ? 'left' : 'center')) === value ? 'bg-blue-100 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
            >
              <Icon size={17} strokeWidth={1.5} />
            </button>
          ))}
        </>
      )}

      <div className="w-px h-5 bg-gray-200 mx-1" />

      {hasText && (
        <div className="relative">
          <button
            onClick={() => setActivePopover(activePopover === 'textColor' ? null : 'textColor')}
            className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-gray-100 text-gray-700 font-serif font-bold text-lg"
            title="Цвет текста"
            aria-label="Цвет текста"
          >
            M
          </button>
          {activePopover === 'textColor' && (
            <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-white p-3 rounded-xl shadow-xl border border-gray-200 w-[260px] z-50">
              <div className="text-xs font-semibold text-gray-500 mb-2 uppercase">Цвет текста</div>
              <div className="grid grid-cols-6 gap-2">
                {objectColors.map((c) => (
                  <button
                    key={c}
                    aria-label={`Цвет текста ${c}`}
                    aria-pressed={obj.textColor === c}
                    onClick={() => {
                      handleUpdate({ textColor: c });
                      setActivePopover(null);
                    }}
                    className={`w-7 h-7 rounded-md border border-gray-200 hover:scale-110 transition-transform ${currentTextColor === c ? 'ring-2 ring-blue-500' : ''}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {(hasText || isShape) && (
        <div className="relative">
          <button
            onClick={() => setActivePopover(activePopover === 'fillColor' ? null : 'fillColor')}
            className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-gray-100 transition-colors"
            title="Цвет фона"
          >
            <div
              className="w-[18px] h-[18px] rounded-full border border-gray-300"
              style={obj.isTransparent ? checkerboardStyle : { backgroundColor: obj.color }}
            />
          </button>
          {activePopover === 'fillColor' && (
            <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-white p-3 rounded-xl shadow-xl border border-gray-200 w-[260px] z-50">
              <div className="grid grid-cols-6 gap-2 mb-3">
                {objectColors.map((c) => (
                  <button
                    key={c}
                    aria-label={`Цвет фона ${c}`}
                    aria-pressed={!obj.isTransparent && obj.color === c}
                    onClick={() => {
                      handleUpdate({ color: c, isTransparent: false });
                      setActivePopover(null);
                    }}
                    className={`w-7 h-7 rounded-md border border-gray-200 hover:scale-110 transition-transform ${obj.color === c && !obj.isTransparent ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2 pt-3 border-t">
                <button
                  onClick={() => {
                    handleUpdate({ isTransparent: true });
                    setActivePopover(null);
                  }}
                  className="flex-1 py-1.5 text-xs font-medium rounded border border-gray-200 text-gray-700 bg-gray-50 hover:bg-gray-100 transition-colors flex items-center justify-center gap-1"
                >
                  <CircleSlash size={12} /> Без заливки
                </button>
                <div className="relative w-7 h-7 rounded border border-gray-300 overflow-hidden cursor-pointer flex-shrink-0">
                  <input
                    type="color"
                    aria-label="Свой цвет фона"
                    value={obj.color === 'transparent' ? '#ffffff' : obj.color}
                    onChange={(e) => {
                      handleUpdate({ color: e.target.value, isTransparent: false });
                      setActivePopover(null);
                    }}
                    className="absolute inset-[-10px] w-[200%] h-[200%] cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {(obj.type === 'sticky' || isShape) && (
        <div className="relative">
          <button
            type="button"
            aria-label="Форма и размер"
            aria-expanded={activePopover === 'appearance'}
            disabled={obj.isLocked}
            onClick={() => setActivePopover(activePopover === 'appearance' ? null : 'appearance')}
            className="flex h-8 w-8 items-center justify-center rounded-md text-gray-700 hover:bg-gray-100"
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
          </button>
          {activePopover === 'appearance' && !obj.isLocked && (
            <div className="absolute left-1/2 top-full mt-2 w-44 -translate-x-1/2 space-y-2 rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-700 shadow-xl">
              <label className="grid gap-1">
                Ширина объекта
                <select
                  aria-label="Ширина объекта"
                  className="field w-full"
                  value={obj.width}
                  onChange={(event) => {
                    const width = Number(event.target.value);
                    const ratio = obj.width > 0 ? obj.height / obj.width : 1;
                    handleUpdate(
                      { width, height: Math.max(20, Math.min(10_000_000, width * ratio)) },
                      true,
                    );
                  }}
                >
                  {!objectSizes.includes(obj.width) && (
                    <option value={obj.width}>{Math.round(obj.width)} px</option>
                  )}
                  {objectSizes.map((size) => (
                    <option key={size} value={size}>
                      {size} px
                    </option>
                  ))}
                </select>
              </label>
              {canRound && (
                <label className="grid gap-1">
                  Скругление
                  <select
                    aria-label="Скругление"
                    className="field w-full"
                    value={radius}
                    onChange={(event) =>
                      handleUpdate({ cornerRadius: Number(event.target.value) }, true)
                    }
                  >
                    {!corners.includes(radius) && <option value={radius}>{radius} px</option>}
                    {corners.map((corner) => (
                      <option key={corner} value={corner}>
                        {corner} px
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>
      )}

      <div className="w-px h-5 bg-gray-200 mx-1" />

      <div className="relative">
        <button
          onClick={() => setActivePopover(activePopover === 'users' ? null : 'users')}
          className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${activePopover === 'users' ? 'bg-blue-50 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
          title="Кто на доске"
        >
          <Users size={18} strokeWidth={1.5} />
        </button>
        {activePopover === 'users' && (
          <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-white py-2 px-3 rounded-lg shadow-xl border border-gray-200 w-48 z-50">
            <div className="text-xs font-semibold text-gray-500 mb-2 uppercase">На доске</div>
            <div className="flex flex-col gap-2">
              {onlineUsers.map((u, i) => (
                <div key={i} className="flex items-center gap-2">
                  <div
                    className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] text-white font-bold"
                    style={{ backgroundColor: u.color }}
                  >
                    {u.name.charAt(0)}
                  </div>
                  <span className="text-sm text-gray-700 truncate">{u.name}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="relative">
        <button
          onClick={() => setActivePopover(activePopover === 'tags' ? null : 'tags')}
          className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${activePopover === 'tags' ? 'bg-blue-50 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
          title="Теги"
        >
          <Tag size={18} strokeWidth={1.5} />
        </button>
        {activePopover === 'tags' && (
          <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-white p-3 rounded-lg shadow-xl border border-gray-200 w-64 z-50">
            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTag()}
                placeholder="Новый тег..."
                className="flex-1 border rounded px-2 py-1 text-sm outline-none focus:border-blue-500"
              />
              <button
                onClick={addTag}
                className="bg-blue-500 text-white px-2 py-1 rounded text-sm hover:bg-blue-600"
              >
                +
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {obj.tags?.map((t) => (
                <span
                  key={t}
                  className="flex items-center gap-1 bg-gray-100 text-gray-700 px-2 py-0.5 rounded text-xs"
                >
                  {t}{' '}
                  <button onClick={() => removeTag(t)} className="text-gray-400 hover:text-red-500">
                    <X size={10} />
                  </button>
                </span>
              ))}
              {(!obj.tags || obj.tags.length === 0) && (
                <span className="text-xs text-gray-400">Нет тегов</span>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="relative">
        <button
          onClick={() => setActivePopover(activePopover === 'emoji' ? null : 'emoji')}
          className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${activePopover === 'emoji' ? 'bg-blue-50 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
          title="Реакция"
        >
          <SmilePlus size={18} strokeWidth={1.5} />
        </button>
        {activePopover === 'emoji' && (
          <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-white p-2 rounded-lg shadow-xl border border-gray-200 w-48 z-50 grid grid-cols-4 gap-1">
            {EMOJIS.map((e) => (
              <button
                key={e}
                onClick={() => addEmoji(e)}
                className="text-xl hover:bg-gray-100 rounded p-1 transition-colors"
              >
                {e}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="relative">
        <button
          onClick={() =>
            syncConfig.managed
              ? useCanvasStore.getState().setCommentsOpen(true)
              : setActivePopover(activePopover === 'comment' ? null : 'comment')
          }
          className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${activePopover === 'comment' ? 'bg-blue-50 text-blue-600' : 'text-gray-700 hover:bg-gray-100'}`}
          title="Комментарии"
        >
          <MessageCircle size={18} strokeWidth={1.5} />
        </button>
        {activePopover === 'comment' && (
          <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-white p-3 rounded-lg shadow-xl border border-gray-200 w-64 z-50">
            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addComment()}
                placeholder="Написать..."
                className="flex-1 border rounded px-2 py-1 text-sm outline-none focus:border-blue-500"
              />
              <button
                onClick={addComment}
                className="bg-blue-500 text-white px-2 py-1 rounded text-sm hover:bg-blue-600"
              >
                ОК
              </button>
            </div>
            <div className="flex flex-col gap-1 max-h-32 overflow-y-auto">
              {obj.comments?.map((c, i) => (
                <div key={i} className="text-xs bg-gray-50 p-1.5 rounded text-gray-700">
                  {c}
                </div>
              ))}
              {(!obj.comments || obj.comments.length === 0) && (
                <span className="text-xs text-gray-400">Пока нет комментариев</span>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="w-px h-5 bg-gray-200 mx-1" />

      <button
        onClick={() => handleUpdate({ isLocked: !obj.isLocked })}
        className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${obj.isLocked ? 'bg-orange-100 text-orange-600' : 'text-gray-700 hover:bg-gray-100'}`}
        title={obj.isLocked ? 'Разблокировать' : 'Заблокировать'}
      >
        {obj.isLocked ? (
          <Lock size={18} strokeWidth={1.5} />
        ) : (
          <Unlock size={18} strokeWidth={1.5} />
        )}
      </button>

      <div className="relative">
        <button
          onClick={() => setActivePopover(activePopover === 'more' ? null : 'more')}
          className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${activePopover === 'more' ? 'bg-gray-100 text-gray-800' : 'text-gray-700 hover:bg-gray-100'}`}
          title="Ещё"
        >
          <MoreVertical size={18} strokeWidth={1.5} />
        </button>
        {activePopover === 'more' && (
          <div className="absolute top-full mt-2 right-0 bg-white py-1.5 rounded-lg shadow-xl border border-gray-200 w-40 z-50">
            <button
              onClick={handleDuplicate}
              className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-2 transition-colors"
            >
              <Copy size={14} /> Дублировать
            </button>
            <div className="h-px bg-gray-100 my-1"></div>
            <button
              onClick={handleDelete}
              className="w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2 transition-colors"
            >
              <Trash2 size={14} /> Удалить
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
