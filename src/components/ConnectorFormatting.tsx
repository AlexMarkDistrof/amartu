import { useId, useState, type CSSProperties } from 'react';
import { Lock, SlidersHorizontal, Unlock } from 'lucide-react';
import type { CanvasObject } from '../types';
import { MAX_CONNECTOR_LABEL_LENGTH } from '../lib/board-file.js';

const lineColors = ['#334155', '#3b82f6', '#0f766e', '#b45309', '#be123c', '#7c3aed'];
const lineWidths = [1, 2, 3, 5, 8, 12];

export function ConnectorFormatting({
  object,
  style,
  onChange,
}: {
  object: CanvasObject;
  style: CSSProperties;
  onChange: (update: Partial<CanvasObject>) => void;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string>();
  const label =
    typeof object.connectorLabel === 'string'
      ? object.connectorLabel.slice(0, MAX_CONNECTOR_LABEL_LENGTH)
      : '';
  const value = draft ?? label;
  const width = Math.min(12, Math.max(1, object.strokeWidth || 3));

  return (
    <div
      style={style}
      className="z-50 flex items-center gap-1 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg"
    >
      <button
        type="button"
        className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-100"
        aria-expanded={open && !object.isLocked}
        aria-controls={open && !object.isLocked ? panelId : undefined}
        disabled={object.isLocked}
        onClick={() => {
          setOpen(!open);
          setDraft(undefined);
        }}
      >
        <SlidersHorizontal size={16} aria-hidden="true" /> Оформление связи
      </button>
      <button
        type="button"
        aria-label={object.isLocked ? 'Разблокировать связь' : 'Заблокировать связь'}
        className="rounded-lg p-2 text-gray-700 hover:bg-gray-100"
        onClick={() => {
          setOpen(false);
          setDraft(undefined);
          onChange({ isLocked: !object.isLocked });
        }}
      >
        {object.isLocked ? <Lock size={16} /> : <Unlock size={16} />}
      </button>
      {open && !object.isLocked && (
        <div
          id={panelId}
          className="absolute left-1/2 top-full mt-2 w-72 max-w-[calc(100vw-24px)] -translate-x-1/2 space-y-3 rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-700 shadow-xl"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (value.trim() !== label) onChange({ connectorLabel: value.trim() });
              setDraft(undefined);
            }}
          >
            <label htmlFor={`${panelId}-label`}>Подпись связи</label>
            <div className="mt-1 flex gap-2">
              <input
                id={`${panelId}-label`}
                className="field w-full min-w-0"
                maxLength={MAX_CONNECTOR_LABEL_LENGTH}
                value={value}
                onChange={(event) => setDraft(event.target.value)}
              />
              <button
                className="button-secondary px-2"
                type="submit"
                disabled={value.trim() === label}
              >
                ОК
              </button>
            </div>
          </form>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1">
              Траектория
              <select
                aria-label="Траектория"
                className="field w-full"
                value={object.connectorRoute === 'elbow' ? 'elbow' : 'straight'}
                onChange={(event) =>
                  onChange({
                    connectorRoute: event.target.value === 'elbow' ? 'elbow' : 'straight',
                  })
                }
              >
                <option value="straight">Прямая</option>
                <option value="elbow">Под углом</option>
              </select>
            </label>
            <label className="grid gap-1">
              Линия
              <select
                aria-label="Линия"
                className="field w-full"
                value={object.connectorStyle === 'dashed' ? 'dashed' : 'solid'}
                onChange={(event) =>
                  onChange({ connectorStyle: event.target.value === 'dashed' ? 'dashed' : 'solid' })
                }
              >
                <option value="solid">Сплошная</option>
                <option value="dashed">Пунктирная</option>
              </select>
            </label>
            <label className="grid gap-1">
              Окончание
              <select
                aria-label="Окончание"
                className="field w-full"
                value={object.connectorEnd === 'none' ? 'none' : 'arrow'}
                onChange={(event) =>
                  onChange({ connectorEnd: event.target.value === 'none' ? 'none' : 'arrow' })
                }
              >
                <option value="arrow">Стрелка</option>
                <option value="none">Без стрелки</option>
              </select>
            </label>
            <label className="grid gap-1">
              Толщина
              <select
                aria-label="Толщина"
                className="field w-full"
                value={width}
                onChange={(event) => onChange({ strokeWidth: Number(event.target.value) })}
              >
                {!lineWidths.includes(width) && <option value={width}>{width} px</option>}
                {lineWidths.map((option) => (
                  <option key={option} value={option}>
                    {option} px
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Цвет связи">
            {lineColors.map((color) => (
              <button
                key={color}
                type="button"
                className="h-7 w-7 rounded-full border border-gray-300 aria-pressed:ring-2 aria-pressed:ring-blue-500"
                style={{ backgroundColor: color }}
                aria-label={`Цвет связи ${color}`}
                aria-pressed={object.color === color}
                onClick={() => onChange({ color })}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
