import { Check, Palette, X } from 'lucide-react';
import { useId, useState, type CSSProperties } from 'react';
import { THEMES } from '../lib/themes.js';
import { ModalDialog } from './ModalDialog';
import { useTheme } from './ThemeProvider';

export function ThemeGallery() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="theme-grid">
      {THEMES.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => setTheme(option.id)}
          aria-pressed={theme.id === option.id}
          className="theme-option"
          style={
            {
              '--preview-bg': option.background,
              '--preview-surface': option.surface,
              '--preview-accent': option.accent,
            } as CSSProperties
          }
        >
          <span className="theme-sample" aria-hidden="true">
            <span className="sample-sidebar" />
            <span className="sample-note" />
            <span className="sample-line" />
            {option.decoration && (
              <span className="sample-decoration">
                {option.decoration === 'snow' ? '❄' : option.decoration === 'stars' ? '✦' : '✧'}
              </span>
            )}
          </span>
          <span className="theme-option-label">
            {option.name}
            {theme.id === option.id && <Check size={14} />}
          </span>
        </button>
      ))}
    </div>
  );
}
export function ThemePicker() {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="icon-button"
        title="Оформление"
        aria-label="Оформление"
        onClick={() => setOpen(true)}
      >
        <Palette size={18} />
      </button>
      {open && (
        <ModalDialog
          labelledBy={titleId}
          className="theme-dialog"
          closeOnBackdrop
          onClose={() => setOpen(false)}
        >
          <div className="theme-dialog-content">
            <header>
              <div>
                <h2 id={titleId}>Ваше настроение. Ваша Amartu.</h2>
                <p>Выберите оформление — оно сохранится в этом браузере.</p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Закрыть оформление"
                onClick={() => setOpen(false)}
              >
                <X size={20} />
              </button>
            </header>
            <ThemeGallery />
            <footer>
              <button type="button" className="button-primary" onClick={() => setOpen(false)}>
                Готово
              </button>
            </footer>
          </div>
        </ModalDialog>
      )}
    </>
  );
}
