import { useId, useState } from 'react';
import { api } from '../lib/api';
import { ModalDialog } from './ModalDialog';

export function ArchiveBoardDialog({
  boardId,
  title,
  action,
  checkBeforeSaving,
  onClose,
  onSaved,
}: {
  boardId: string;
  title: string;
  action: 'archive' | 'restore' | 'delete';
  checkBeforeSaving?: () => string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const permanent = action === 'delete';
  const confirmed = !permanent || confirmation.trim().toLocaleUpperCase('ru-RU') === 'УДАЛИТЬ';
  const path = `/api/boards/${encodeURIComponent(boardId)}`;
  const labels = {
    archive: [
      'Удалить доску?',
      `«${title}» переместится в архив. Владелец или редактор сможет восстановить её из списка досок.`,
      'Удалить в архив',
    ],
    restore: [
      'Восстановить доску?',
      `«${title}» снова появится в списке досок этого пространства.`,
      'Восстановить',
    ],
    delete: [
      'Удалить доску навсегда?',
      `Холст «${title}», его обсуждения и снимки будут удалены без возможности восстановления.`,
      'Удалить навсегда',
    ],
  }[action];

  async function save() {
    if (!confirmed || busy) return;
    const validationError = checkBeforeSaving?.();
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (permanent) await api(path, { method: 'DELETE' });
      else
        await api(`${path}/archive`, {
          method: 'PATCH',
          body: JSON.stringify({ archived: action === 'archive' }),
        });
      onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось изменить состояние доски.');
      setBusy(false);
    }
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog max-w-[440px]"
      busy={busy}
      onClose={onClose}
    >
      <form
        className="theme-dialog-content"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 id={titleId}>{labels[0]}</h2>
        <p className="break-words">{labels[1]}</p>
        {permanent && (
          <label className="mt-4 block text-sm">
            Введите «УДАЛИТЬ» для подтверждения
            <input
              className="field mt-2 w-full"
              value={confirmation}
              disabled={busy}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
        )}
        {error && (
          <div role="alert" className="form-error mt-3">
            {error}
          </div>
        )}
        <footer className="gap-2">
          <button type="button" className="button-secondary" disabled={busy} onClick={onClose}>
            Отмена
          </button>
          <button
            type="submit"
            className={permanent ? 'button-secondary button-danger' : 'button-primary'}
            disabled={busy || !confirmed}
          >
            {busy ? 'Сохранение…' : labels[2]}
          </button>
        </footer>
      </form>
    </ModalDialog>
  );
}
