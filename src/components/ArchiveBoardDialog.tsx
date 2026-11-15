import { useId, useState } from 'react';
import { api } from '../lib/api';
import { ModalDialog } from './ModalDialog';

export function ArchiveBoardDialog({
  boardId,
  title,
  archive,
  checkBeforeSaving,
  onClose,
  onSaved,
}: {
  boardId: string;
  title: string;
  archive: boolean;
  checkBeforeSaving?: () => string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    const validationError = checkBeforeSaving?.();
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(`/api/boards/${encodeURIComponent(boardId)}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: archive }),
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
      <div className="theme-dialog-content">
        <h2 id={titleId}>{archive ? 'Удалить доску?' : 'Восстановить доску?'}</h2>
        <p className="break-words">
          {archive
            ? `«${title}» переместится в архив. Владелец или редактор сможет восстановить её из списка досок.`
            : `«${title}» снова появится в списке досок этого пространства.`}
        </p>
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
            type="button"
            className="button-primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? 'Сохранение…' : archive ? 'Удалить в архив' : 'Восстановить'}
          </button>
        </footer>
      </div>
    </ModalDialog>
  );
}
