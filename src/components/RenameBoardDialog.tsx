import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { api, type Board } from '../lib/api';
import { ModalDialog } from './ModalDialog';

export function RenameBoardDialog({
  boardId,
  title,
  onClose,
  onSaved,
}: {
  boardId: string;
  title: string;
  onClose: () => void;
  onSaved: (title: string, updatedAt: string | undefined) => void;
}) {
  const titleId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(title);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nextTitle = value.trim();

  useLayoutEffect(() => {
    input.current?.select();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !nextTitle || nextTitle === title) return;
    setError('');
    setBusy(true);
    try {
      const { board } = await api<{ board: Board }>(`/api/boards/${encodeURIComponent(boardId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: nextTitle }),
      });
      onSaved(board.title, board.updatedAt);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось переименовать доску.');
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog max-w-[440px]"
      busy={busy}
      onClose={onClose}
    >
      <form className="theme-dialog-content" onSubmit={save}>
        <h2 id={titleId}>Переименовать доску</h2>
        <label className="block">
          <span className="sr-only">Название доски</span>
          <input
            ref={input}
            className="field w-full"
            value={value}
            required
            maxLength={240}
            readOnly={busy}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        {error && (
          <div className="form-error mt-3" role="alert">
            {error}
          </div>
        )}
        <footer className="gap-2">
          <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button
            type="submit"
            className="button-primary"
            disabled={busy || !nextTitle || nextTitle === title}
          >
            {busy ? 'Сохранение…' : 'Сохранить'}
          </button>
        </footer>
      </form>
    </ModalDialog>
  );
}
