import { useId } from 'react';
import { TEMPLATES } from '../lib/templates';
import { useCanvasStore } from '../stores/canvasStore';
import { objectsMap, undoManager, ydoc } from '../lib/yjs';
import { ModalDialog } from './ModalDialog';

export function TemplatesModal({ onClose }: { onClose: () => void }) {
  const { stagePos, scale } = useCanvasStore();
  const titleId = useId();

  const handleUseTemplate = (templateId: string) => {
    const template = TEMPLATES.find((t) => t.id === templateId);
    if (!template) return;

    // #ENG Insert the template into the current viewport.
    // #RU Вставляем шаблон в текущую видимую область.
    const centerX = (window.innerWidth / 2 - stagePos.x) / scale - 100;
    const centerY = (window.innerHeight / 2 - stagePos.y) / scale - 100;

    const newObjects = template.create(centerX, centerY);

    // #ENG Place imported objects above existing content.
    // #RU Размещаем новые объекты поверх существующего содержимого.
    const maxZ =
      objectsMap.size > 0 ? Math.max(...Array.from(objectsMap.values()).map((o) => o.zIndex)) : 0;

    undoManager.stopCapturing();
    ydoc.transact(() =>
      newObjects.forEach((obj, i) => {
        objectsMap.set(obj.id, { ...obj, zIndex: maxZ + i + 1 });
      }),
    );
    undoManager.stopCapturing();

    onClose();
  };

  return (
    <ModalDialog
      className="editor-dialog theme-scope m-auto max-h-[80vh] w-[calc(100%-2.5rem)] max-w-[600px] rounded-2xl bg-transparent p-0 shadow-2xl backdrop:bg-black/50"
      labelledBy={titleId}
      onClose={onClose}
      closeOnBackdrop
    >
      <div className="bg-white">
        <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-gray-50">
          <h2 id={titleId} className="text-xl font-bold text-gray-800">
            Библиотека шаблонов
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть шаблоны"
            className="text-gray-500 hover:text-red-500 text-2xl leading-none"
          >
            &times;
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleUseTemplate(t.id)}
              className="flex flex-col items-center p-4 border rounded-xl hover:border-blue-500 hover:shadow-md cursor-pointer transition-all"
            >
              <span aria-hidden="true" className="text-4xl mb-2">
                {t.icon}
              </span>
              <span className="font-semibold text-gray-800">{t.name}</span>
              <span className="text-xs text-gray-500 text-center mt-1">{t.description}</span>
            </button>
          ))}
        </div>
      </div>
    </ModalDialog>
  );
}
