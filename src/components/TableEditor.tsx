import { useId, useState, type FormEvent } from 'react';
import { Redo2, Undo2, X } from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { searchMatchProps } from '../lib/board-search';
import {
  MAX_CELL_LENGTH,
  tableLayout,
  type TableAxis,
  type TableLayout,
  type TableStructureAction,
} from '../lib/board-table.js';
import { tables, undoManager, updateTableCell, updateTableStructure } from '../lib/yjs';
import { useCanvasStore } from '../stores/canvasStore';
import { generateUUID } from '../utils/uuid';
import type { TableData } from '../types';
import { ModalDialog } from './ModalDialog';

const PAGE_SIZE = 20;
const columnLabel = (index: number) =>
  `${index >= 26 ? 'A' : ''}${String.fromCharCode(65 + (index % 26))}`;
type Edit = { row: string; column: string; initial: string; draft: string };
type Selection = { axis: TableAxis; id: string };
const headerButton =
  'w-full rounded px-2 py-1 hover:bg-indigo-50 hover:text-slate-900 aria-pressed:bg-indigo-100 aria-pressed:text-slate-900';

export function TableEditor({ readOnly }: { readOnly: boolean }) {
  const id = useCanvasStore((state) => state.editingId);
  const close = useCanvasStore((state) => state.setEditingId);
  const object = useCanvasObjects().find((item) => item.id === id && item.type === 'table');
  const map = object && tables.get(object.id);
  if (!object?.table || !map) return null;
  return (
    <TableDialog
      key={`${object.id}/${readOnly || Boolean(object.isLocked)}`}
      id={object.id}
      table={object.table}
      layout={tableLayout(map)}
      readOnly={readOnly || Boolean(object.isLocked)}
      onClose={() => close(null)}
    />
  );
}

function TableDialog({
  id,
  table,
  layout,
  readOnly,
  onClose,
}: {
  id: string;
  table: TableData;
  layout: TableLayout;
  readOnly: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const searchMatch = useCanvasStore((state) => state.searchMatch);
  const [match] = useState(() =>
    searchMatch?.kind === 'cell'
      ? { row: layout.row[searchMatch.row]?.id, column: layout.column[searchMatch.column]?.id }
      : undefined,
  );
  const [page, setPage] = useState(() =>
    searchMatch?.kind === 'cell' ? Math.floor(searchMatch.row / PAGE_SIZE) : 0,
  );
  const [edit, setEdit] = useState<Edit>();
  const [error, setError] = useState('');
  const [selection, setSelection] = useState<Selection>();
  const [keepHeader, setKeepHeader] = useState(false);
  const { rows } = table;
  const pageCount = Math.ceil(rows.length / PAGE_SIZE);
  const first = Math.min(page, pageCount - 1) * PAGE_SIZE;
  const last = Math.min(first + PAGE_SIZE, rows.length);
  const selectedIndex = selection
    ? layout[selection.axis].findIndex(({ id }) => id === selection.id)
    : -1;
  const selected = selectedIndex >= 0 ? selection : undefined;
  const editRow = edit ? layout.row.findIndex(({ id }) => id === edit.row) : -1;
  const editColumn = edit ? layout.column.findIndex(({ id }) => id === edit.column) : -1;
  const pendingAxes = Boolean(layout.overflow.row || layout.overflow.column);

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

  function change(action: TableStructureAction) {
    if (readOnly) return;
    try {
      updateTableStructure(id, action);
      setError('');
      if (action.kind === 'insert') {
        setSelection({ axis: action.axis, id: action.id });
        if (action.axis === 'row')
          setPage(Math.floor((selectedIndex + Number(action.side === 'after')) / PAGE_SIZE));
      } else if (action.kind === 'remove') {
        setSelection(undefined);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось изменить таблицу.');
    }
  }

  function selectAxis(axis: TableAxis, id: string) {
    setError('');
    setSelection((value) => (value?.axis === axis && value.id === id ? undefined : { axis, id }));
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
        <div className="flex shrink-0 items-center gap-1">
          {!readOnly && (
            <>
              <button
                type="button"
                aria-label="Отменить действие на доске"
                title="Отменить"
                className="rounded-md p-2 hover:bg-gray-100"
                onClick={() => {
                  undoManager.undo();
                  setError('');
                }}
              >
                <Undo2 size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Повторить действие на доске"
                title="Повторить"
                className="rounded-md p-2 hover:bg-gray-100"
                onClick={() => {
                  undoManager.redo();
                  setError('');
                }}
              >
                <Redo2 size={18} aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть таблицу"
            className="shrink-0 rounded-md p-2 hover:bg-gray-100"
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>
      </header>
      {pendingAxes && (
        <p role="status" className="!m-0 border-b border-[var(--border)] px-4 py-2 text-sm">
          Одновременные вставки превысили лимит. Освободите место, чтобы увидеть добавленные строки
          или столбцы.
        </p>
      )}
      {!readOnly && selected && (
        <div
          role="group"
          aria-label={selected.axis === 'row' ? 'Действия со строкой' : 'Действия со столбцом'}
          className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-2 text-sm"
        >
          <strong className="mr-1">
            {selected.axis === 'row'
              ? `Строка ${selectedIndex + 1}`
              : `Столбец ${columnLabel(selectedIndex)}`}
          </strong>
          {(['before', 'after'] as const).map((side) => (
            <button
              key={side}
              type="button"
              className="button-secondary"
              disabled={pendingAxes}
              onClick={() =>
                change({
                  kind: 'insert',
                  axis: selected.axis,
                  target: selected.id,
                  side,
                  id: generateUUID(),
                })
              }
            >
              {selected.axis === 'row'
                ? side === 'before'
                  ? 'Вставить выше'
                  : 'Вставить ниже'
                : side === 'before'
                  ? 'Вставить слева'
                  : 'Вставить справа'}
            </button>
          ))}
          <button
            type="button"
            className="button-secondary"
            disabled={layout[selected.axis].length <= 1}
            onClick={() => change({ kind: 'remove', axis: selected.axis, target: selected.id })}
          >
            {selected.axis === 'row' ? 'Удалить строку' : 'Удалить столбец'}
          </button>
          {selected.axis === 'column' && (
            <>
              <button
                type="button"
                className="button-secondary"
                onClick={() =>
                  change({ kind: 'sort', column: selected.id, direction: 'ascending', keepHeader })
                }
              >
                По возрастанию
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() =>
                  change({ kind: 'sort', column: selected.id, direction: 'descending', keepHeader })
                }
              >
                По убыванию
              </button>
              <label className="flex items-center gap-2 px-1">
                <input
                  type="checkbox"
                  checked={keepHeader}
                  onChange={(event) => setKeepHeader(event.target.checked)}
                />
                Сохранить первую строку
              </label>
            </>
          )}
        </div>
      )}
      {edit && (
        <form onSubmit={save} className="grid gap-2 border-b border-[var(--border)] p-4">
          <label className="grid gap-1">
            <span>
              {editRow < 0 || editColumn < 0
                ? 'Ячейка удалена'
                : `Ячейка ${columnLabel(editColumn)}${editRow + 1}`}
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
            <button
              type="submit"
              className="button-primary"
              disabled={editRow < 0 || editColumn < 0}
            >
              Сохранить ячейку
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="form-error !m-0 px-4 py-2">
          {error}
        </p>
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
              {layout.column.map(({ id }, index) => (
                <th
                  key={id}
                  scope="col"
                  className="min-w-32 border-b border-r border-[var(--border)] px-2 py-2"
                >
                  {readOnly ? (
                    columnLabel(index)
                  ) : (
                    <button
                      type="button"
                      className={headerButton}
                      aria-label={`Действия со столбцом ${columnLabel(index)}`}
                      aria-pressed={selected?.axis === 'column' && selected.id === id}
                      onClick={() => selectAxis('column', id)}
                    >
                      {columnLabel(index)}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(first, last).map((row, index) => (
              <tr key={layout.row[first + index].id}>
                <th
                  scope="row"
                  className="border-b border-r border-[var(--border)] px-3 py-2 text-right font-medium"
                >
                  {readOnly ? (
                    first + index + 1
                  ) : (
                    <button
                      type="button"
                      className={headerButton}
                      aria-label={`Действия со строкой ${first + index + 1}`}
                      aria-pressed={
                        selected?.axis === 'row' && selected.id === layout.row[first + index].id
                      }
                      onClick={() => selectAxis('row', layout.row[first + index].id)}
                    >
                      {first + index + 1}
                    </button>
                  )}
                </th>
                {row.map((cell, column) => (
                  <td
                    key={layout.column[column].id}
                    className="border-b border-r border-[var(--border)] p-0 align-top"
                    {...searchMatchProps(
                      match?.row === layout.row[first + index].id &&
                        match?.column === layout.column[column].id,
                    )}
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
                          setEdit({
                            row: layout.row[first + index].id,
                            column: layout.column[column].id,
                            initial: cell,
                            draft: cell,
                          });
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
