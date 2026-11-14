import { Check, Palette, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { THEMES } from '../lib/themes.js';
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
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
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
      {createPortal(
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          className="theme-dialog"
          onClose={() => setOpen(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) dialog.current?.close();
          }}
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
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
            </header>
            <ThemeGallery />
            <footer>
              <button
                type="button"
                className="button-primary"
                onClick={() => dialog.current?.close()}
              >
                Готово
              </button>
            </footer>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
