import { useEffect } from 'react';
import { useCanvasStore } from '../stores/canvasStore';
import { objectsMap, undoManager, ydoc } from '../lib/yjs';
import { alignObjects, canAlign, type Alignment } from '../lib/board-align';
import { useCanvasObjects } from '../hooks/useCanvasObjects';

interface Props {
  x: number;
  y: number;
  onClose: () => void;
  onOpenTemplates: () => void;
}

const alignments: [Alignment, string][] = [
  ['left', 'По левому краю'],
  ['center-x', 'По центру по горизонтали'],
  ['right', 'По правому краю'],
  ['top', 'По верхнему краю'],
  ['center-y', 'По центру по вертикали'],
  ['bottom', 'По нижнему краю'],
];

export function ContextMenu({ x, y, onClose, onOpenTemplates }: Props) {
  const { selectedIds, select } = useCanvasStore();
  const objects = useCanvasObjects();
  const selected = new Set(selectedIds);
  const alignable = objects.filter((object) => selected.has(object.id) && canAlign(object));

  useEffect(() => {
    const handleClick = () => onClose();
    window.addEventListener('pointerdown', handleClick);
    return () => window.removeEventListener('pointerdown', handleClick);
  }, [onClose]);

  const handleDelete = () => {
    undoManager.stopCapturing();
    ydoc.transact(() =>
      selectedIds.forEach((id) => {
        if (!objectsMap.get(id)?.isLocked) objectsMap.delete(id);
      }),
    );
    undoManager.stopCapturing();
    select([]);
    onClose();
  };

  const handleClearAll = () => {
    if (window.confirm('Вы уверены, что хотите удалить всё с холста?')) {
      undoManager.stopCapturing();
      objectsMap.clear();
      undoManager.stopCapturing();
      select([]);
    }
    onClose();
  };

  function align(alignment: Alignment) {
    const current = selectedIds.map((id) => objectsMap.get(id)).filter(canAlign);
    if (current.length >= 2) {
      const updated = alignObjects(current, alignment).filter(
        (object, index) => object.x !== current[index].x || object.y !== current[index].y,
      );
      undoManager.stopCapturing();
      ydoc.transact(() => updated.forEach((object) => objectsMap.set(object.id, object)));
      undoManager.stopCapturing();
    }
    onClose();
  }

  return (
    <div
      className="absolute z-[90] bg-white rounded-lg shadow-xl border border-gray-200 py-1 w-52 max-w-[calc(100vw-16px)] overflow-auto text-sm animate-in fade-in zoom-in duration-150"
      style={{
        top: Math.max(8, Math.min(y, window.innerHeight - (alignable.length >= 2 ? 298 : 122))),
        left: Math.max(8, Math.min(x, window.innerWidth - 216)),
        maxHeight: 'calc(100dvh - 16px)',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {selectedIds.length > 0 ? (
        <>
          <div className="px-3 py-1.5 text-xs text-gray-400 font-semibold uppercase tracking-wider">
            Действия
          </div>
          {alignable.length >= 2 && (
            <details className="border-b border-gray-200">
              <summary className="cursor-pointer px-3 py-2 text-gray-700">Выровнять</summary>
              {alignments.map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => align(key)}
                  className="block w-full text-left px-3 py-1.5 text-gray-700 hover:bg-gray-50"
                >
                  {label}
                </button>
              ))}
            </details>
          )}
          <button
            onClick={handleDelete}
            className="w-full text-left px-3 py-2 hover:bg-red-50 text-red-600 transition-colors"
          >
            Удалить ({selectedIds.length}) (Del)
          </button>
        </>
      ) : (
        <>
          <button
            onClick={() => {
              onOpenTemplates();
              onClose();
            }}
            className="w-full text-left px-3 py-2 hover:bg-blue-50 text-blue-600 transition-colors"
          >
            📋 Вставить шаблон
          </button>
          <div className="border-t my-1"></div>
          <button
            onClick={handleClearAll}
            className="w-full text-left px-3 py-2 hover:bg-red-50 text-red-600 transition-colors"
          >
            🗑️ Очистить холст
          </button>
        </>
      )}
    </div>
  );
}
