import { useId } from 'react';
import {
  boardShortcuts,
  shortcutActions,
  shortcutKeys,
  useBoardShortcuts,
} from '../lib/board-keyboard';
import { ModalDialog } from './ModalDialog';

export function KeyboardShortcutsDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const { enabled, bindings, setEnabled, assign, reset } = useBoardShortcuts();
  const taken = new Set(Object.values(bindings));

  return (
    <ModalDialog labelledBy={titleId} className="theme-dialog max-w-[500px]" onClose={onClose}>
      <div className="theme-dialog-content">
        <h2 id={titleId}>Горячие клавиши</h2>
        <p>Настройки сохраняются в этом браузере.</p>
        <label className="my-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Буквенные клавиши на доске
        </label>
        <fieldset disabled={!enabled} className="space-y-2 disabled:opacity-60">
          <legend className="sr-only">Сочетания для команд</legend>
          {shortcutActions.map((action) => (
            <div key={action} className="flex items-center justify-between gap-4 text-sm">
              <label htmlFor={`${titleId}-${action}`}>{boardShortcuts[action].label}</label>
              <select
                id={`${titleId}-${action}`}
                className="field min-w-28"
                value={bindings[action]}
                onChange={(event) => assign(action, event.target.value)}
              >
                <option value="">Отключено</option>
                {shortcutKeys.map((key) => (
                  <option
                    key={key}
                    value={key}
                    disabled={taken.has(key) && key !== bindings[action]}
                  >
                    {key}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </fieldset>
        <div className="mt-4 space-y-2 border-t border-gray-400/30 pt-4 text-sm">
          <div className="flex justify-between gap-4">
            <span>Отменить</span>
            <kbd>Ctrl+Z / ⌘Z</kbd>
          </div>
          <div className="flex justify-between gap-4">
            <span>Повторить</span>
            <kbd>Ctrl+Shift+Z / ⌘⇧Z</kbd>
          </div>
        </div>
        <footer className="flex-wrap gap-2">
          <button type="button" className="button-secondary" onClick={reset}>
            Сбросить настройки
          </button>
          <button type="button" className="button-primary" onClick={onClose}>
            Готово
          </button>
        </footer>
      </div>
    </ModalDialog>
  );
}
