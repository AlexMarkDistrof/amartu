import { useId, useState } from 'react';
import { Group, Layers, Ungroup, X } from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import {
  groupSelection,
  layerActions,
  layerChanges,
  type LayerDirection,
} from '../lib/board-groups.js';
import { arrangeObjects } from '../lib/yjs';
import { useCanvasStore } from '../stores/canvasStore';
import { ModalDialog } from './ModalDialog';

export function ObjectArrangement({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const selected = useCanvasStore((state) => state.selectedIds);
  const select = useCanvasStore((state) => state.select);
  const objects = useCanvasObjects();
  const wholeSelection = groupSelection(selected, objects);
  const ids = new Set(wholeSelection);
  const targets = objects.filter((object) => ids.has(object.id));
  const group = targets[0]?.groupId;
  const oneGroup = Boolean(group && targets.every((target) => target.groupId === group));
  const disabled = !targets.length || targets.some((target) => target.isLocked);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  function run(action: 'group' | 'ungroup' | LayerDirection, label: string) {
    try {
      select(arrangeObjects(wholeSelection, action));
      setError('');
      setNotice(label);
    } catch (problem) {
      setNotice('');
      setError(problem instanceof Error ? problem.message : 'Не удалось изменить объекты.');
    }
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog theme-scope !w-[min(410px,calc(100vw-24px))]"
      onClose={onClose}
    >
      <header className="!m-0 items-center justify-between border-b border-[var(--border)] p-4">
        <h2 id={titleId} className="!m-0">
          Группы и слои
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Закрыть группы и слои"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="space-y-3 p-4">
        <p className="!m-0 text-sm">
          {targets.length
            ? `Выбрано объектов — ${targets.length}${oneGroup ? ' в одной группе' : ''}.`
            : 'Выберите объекты на доске.'}
        </p>
        {disabled && targets.length > 0 && (
          <p className="text-sm">Снимите блокировку с выбранных объектов.</p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="button-secondary"
            disabled={disabled || oneGroup || targets.length < 2}
            onClick={() => run('group', 'Группа создана.')}
          >
            <Group size={16} aria-hidden="true" /> Сгруппировать
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={disabled || !targets.some((target) => target.groupId)}
            onClick={() => run('ungroup', 'Группа разобрана.')}
          >
            <Ungroup size={16} aria-hidden="true" /> Разгруппировать
          </button>
        </div>
        <div
          role="group"
          aria-label="Порядок слоёв"
          className="grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3"
        >
          {layerActions.map(([action, label]) => (
            <button
              key={action}
              type="button"
              className="button-secondary"
              disabled={disabled || !layerChanges(objects, wholeSelection, action).size}
              onClick={() => run(action, 'Порядок слоёв обновлён.')}
            >
              <Layers size={16} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm">
            {error}
          </p>
        )}
      </div>
    </ModalDialog>
  );
}
