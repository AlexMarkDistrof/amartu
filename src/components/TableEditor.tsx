import { useId, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { MAX_CELL_LENGTH } from '../lib/board-table.js';
import { updateTableCell } from '../lib/yjs';
import { useCanvasStore } from '../stores/canvasStore';
import type { TableData } from '../types';
import { ModalDialog } from './ModalDialog';

const PAGE_SIZE = 20;
const columnLabel = (index: number) =>
  `${index >= 26 ? 'A' : ''}${String.fromCharCode(65 + (index % 26))}`;
type Edit = { row: number; column: number; initial: string; draft: string };

export function TableEditor({ readOnly }: { readOnly: boolean }) {
  const id = useCanvasStore((state) => state.editingId);
  const close = useCanvasStore((state) => state.setEditingId);
  const object = useCanvasObjects().find((item) => item.id === id && item.type === 'table');
  if (!object?.table) return null;
  return (
    <TableDialog
      key={`${object.id}/${readOnly || Boolean(object.isLocked)}`}
      id={object.id}
      table={object.table}
      readOnly={readOnly || Boolean(object.isLocked)}
      onClose={() => close(null)}
    />
  );
}

function TableDialog({
  id,
  table,
  readOnly,
  onClose,
}: {
  id: string;
  table: TableData;
  readOnly: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<Edit>();
  const [error, setError] = useState('');
  const { rows } = table;
  const pageCount = Math.ceil(rows.length / PAGE_SIZE);
  const first = Math.min(page, pageCount - 1) * PAGE_SIZE;
  const last = Math.min(first + PAGE_SIZE, rows.length);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit || readOnly) return;
    try {
      updateTableCell(id, edit.row, edit.column, edit.initial, edit.draft);
      setEdit(undefined);
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось сохранить ячейку.');
    }
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog !w-[min(960px,calc(100vw-24px))] theme-scope"
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && edit) {
          event.preventDefault();
          setEdit(undefined);
          setError('');
        }
      }}
    >
      <header className="!m-0 items-center justify-between gap-3 border-b border-[var(--border)] p-4">
        <h2 id={titleId} className="!m-0 break-all">
          {table.title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть таблицу"
          className="shrink-0 rounded-md p-2 hover:bg-gray-100"
        >
          <X size={19} aria-hidden="true" />
        </button>
      </header>
      {edit && (
        <form onSubmit={save} className="grid gap-2 border-b border-[var(--border)] p-4">
          <label className="grid gap-1">
            <span>
              Ячейка {columnLabel(edit.column)}
              {edit.row + 1}
            </span>
            <textarea
              key={`${edit.row}:${edit.column}`}
              autoFocus
              className="field w-full"
              rows={2}
              maxLength={MAX_CELL_LENGTH}
              value={edit.draft}
              onChange={(event) => setEdit({ ...edit, draft: event.target.value })}
            />
          </label>
          {error && (
            <p role="alert" className="form-error !m-0">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setEdit(undefined);
                setError('');
              }}
            >
              Отмена
            </button>
            <button type="submit" className="button-primary">
              Сохранить ячейку
            </button>
          </div>
        </form>
      )}
      <div className="max-h-[52dvh] overflow-auto">
        <table
          className="w-full border-separate border-spacing-0 text-sm"
          aria-label="Ячейки таблицы"
        >
          <thead className="sticky top-0 z-10 bg-[var(--surface)]">
            <tr>
              <th scope="col" className="border-b border-r border-[var(--border)] px-3 py-2">
                <span className="sr-only">Строка</span>
              </th>
              {rows[0].map((_, index) => (
                <th
                  key={index}
                  scope="col"
                  className="min-w-32 border-b border-r border-[var(--border)] px-2 py-2"
                >
                  {columnLabel(index)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(first, last).map((row, index) => (
              <tr key={first + index}>
                <th
                  scope="row"
                  className="border-b border-r border-[var(--border)] px-3 py-2 text-right font-medium"
                >
                  {first + index + 1}
                </th>
                {row.map((cell, column) => (
                  <td
                    key={column}
                    className="border-b border-r border-[var(--border)] p-0 align-top"
                  >
                    {readOnly ? (
                      <span className="block min-h-9 whitespace-pre-wrap break-words px-2 py-2">
                        {cell}
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Изменить ${columnLabel(column)}${first + index + 1}`}
                        className="block min-h-9 w-full whitespace-pre-wrap break-words px-2 py-2 text-left hover:bg-indigo-50 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500"
                        onClick={() => {
                          setError('');
                          setEdit({ row: first + index, column, initial: cell, draft: cell });
                        }}
                      >
                        {cell}
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] p-3 text-sm">
        <span>
          Строки {first + 1}–{last} из {rows.length}
        </span>
        {pageCount > 1 && (
          <div className="flex gap-2">
            <button
              type="button"
              className="button-secondary"
              disabled={!first}
              onClick={() => setPage((value) => value - 1)}
            >
              Назад
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={last >= rows.length}
              onClick={() => setPage((value) => value + 1)}
            >
              Далее
            </button>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
