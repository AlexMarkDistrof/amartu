import { useState } from 'react';
import { TEMPLATES } from '../lib/templates';
import { useCanvasStore } from '../stores/canvasStore';
import { objectsMap, undoManager, ydoc } from '../lib/yjs';

export function TemplatesModal({ onClose }: { onClose: () => void }) {
  const { stagePos, scale } = useCanvasStore();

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
    <div
      className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-[600px] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b flex justify-between items-center bg-gray-50">
          <h2 className="text-xl font-bold text-gray-800">Библиотека шаблонов</h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-red-500 text-2xl leading-none"
          >
            &times;
          </button>
        </div>

        <div className="p-6 grid grid-cols-2 gap-4">
          {TEMPLATES.map((t) => (
            <div
              key={t.id}
              onClick={() => handleUseTemplate(t.id)}
              className="flex flex-col items-center p-4 border rounded-xl hover:border-blue-500 hover:shadow-md cursor-pointer transition-all"
            >
              <span className="text-4xl mb-2">{t.icon}</span>
              <h3 className="font-semibold text-gray-800">{t.name}</h3>
              <p className="text-xs text-gray-500 text-center mt-1">{t.description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
