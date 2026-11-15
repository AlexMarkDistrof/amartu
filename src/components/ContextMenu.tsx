import { useEffect } from 'react';
import { useCanvasStore } from '../stores/canvasStore';
import { objectsMap, undoManager, ydoc } from '../lib/yjs';

interface Props {
  x: number;
  y: number;
  onClose: () => void;
  onOpenTemplates: () => void;
}

export function ContextMenu({ x, y, onClose, onOpenTemplates }: Props) {
  const { selectedIds, select } = useCanvasStore();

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

  return (
    <div
      className="absolute z-[90] bg-white rounded-lg shadow-xl border border-gray-200 py-1 w-48 text-sm animate-in fade-in zoom-in duration-150"
      style={{ top: y, left: x }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {selectedIds.length > 0 ? (
        <>
          <div className="px-3 py-1.5 text-xs text-gray-400 font-semibold uppercase tracking-wider">
            Действия
          </div>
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
