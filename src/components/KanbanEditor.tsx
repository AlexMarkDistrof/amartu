import { useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Plus,
  Redo2,
  Settings2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { useCanvasStore } from '../stores/canvasStore';
import {
  cardsByColumn,
  MAX_CARD_TITLE,
  MAX_COLUMN_TITLE,
  MAX_KANBAN_CARDS,
  MAX_KANBAN_COLUMNS,
  type KanbanAction,
} from '../lib/kanban.js';
import { applyKanbanAction, undoManager } from '../lib/yjs';
import { searchMatchProps } from '../lib/board-search';
import { generateUUID } from '../utils/uuid';
import type { KanbanCard, KanbanColumn, KanbanData } from '../types';
import { ModalDialog } from './ModalDialog';

const iconButton = 'rounded-md p-1.5 hover:bg-gray-100 disabled:opacity-40';
type Edit =
  | { kind: 'column'; id: string }
  | { kind: 'card'; id: string }
  | { kind: 'newCard'; id: string }
  | { kind: 'newColumn' };

export function KanbanEditor({ readOnly }: { readOnly: boolean }) {
  const id = useCanvasStore((state) => state.editingId);
  const setEditingId = useCanvasStore((state) => state.setEditingId);
  const board = useCanvasObjects().find((object) => object.id === id && object.type === 'kanban');
  if (!board?.kanban) return null;
  if (readOnly || board.isLocked)
    return <ReadOnlyKanban data={board.kanban} onClose={() => setEditingId(null)} />;
  return (
    <KanbanDialog
      key={board.id}
      id={board.id}
      data={board.kanban}
      onClose={() => setEditingId(null)}
    />
  );
}

function ReadOnlyKanban({ data, onClose }: { data: KanbanData; onClose: () => void }) {
  const match = useCanvasStore((state) => state.searchMatch);
  const titleId = useId();
  const byColumn = cardsByColumn(data);
  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog kanban-dialog theme-scope"
      onClose={onClose}
    >
      <header className="!m-0 items-center border-b border-gray-200 p-4">
        <h2 id={titleId} className="!m-0">
          Канбан
        </h2>
        <button type="button" aria-label="Закрыть Канбан" className={iconButton} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="flex max-h-[65dvh] items-start gap-3 overflow-auto p-4">
        {data.columns.map((column) => (
          <section
            key={column.id}
            aria-label={`Колонка ${column.title}`}
            className="min-h-24 w-64 flex-none rounded-xl border border-gray-200 bg-gray-50 p-3"
            {...searchMatchProps(match?.kind === 'column' && match.id === column.id)}
          >
            <h3 className="mb-2 font-semibold">{column.title}</h3>
            <ul className="space-y-2" aria-label={`Карточки ${column.title}`}>
              {byColumn.get(column.id)?.map((card) => (
                <li
                  key={card.id}
                  className="break-words rounded-lg border border-gray-200 bg-white p-2 text-sm"
                  {...searchMatchProps(match?.kind === 'card' && match.id === card.id)}
                >
                  {card.title}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </ModalDialog>
  );
}

function KanbanDialog({
  id,
  data,
  onClose,
}: {
  id: string;
  data: KanbanData;
  onClose: () => void;
}) {
  const match = useCanvasStore((state) => state.searchMatch);
  const titleId = useId();
  const [edit, setEdit] = useState<Edit>();
  const [error, setError] = useState('');
  const dragging = useRef<string>();
  const [drop, setDrop] = useState<{ columnId: string; beforeId?: string }>();
  const byColumn = cardsByColumn(data);

  function run(action: KanbanAction, close = false) {
    try {
      applyKanbanAction(id, action);
      setError('');
      if (close) setEdit(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось изменить Канбан.');
    }
  }

  function dragStart(event: DragEvent, cardId: string) {
    dragging.current = cardId;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-amartu-kanban', 'task');
  }

  function dragOver(event: DragEvent, columnId: string, beforeId?: string) {
    if (!dragging.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    setDrop((current) =>
      current?.columnId === columnId && current.beforeId === beforeId
        ? current
        : { columnId, beforeId },
    );
  }

  function dragEnd() {
    dragging.current = undefined;
    setDrop(undefined);
  }

  function dropCard(event: DragEvent, columnId: string, beforeId?: string) {
    const cardId = dragging.current;
    if (!cardId) return;
    event.preventDefault();
    event.stopPropagation();
    dragEnd();
    run({ type: 'moveCard', id: cardId, columnId, beforeId });
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog kanban-dialog theme-scope"
      onClose={onClose}
      onKeyDown={(event) => {
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          (target.isContentEditable || target.closest('input, textarea, select'))
        )
          return;
        if (
          event.nativeEvent.isComposing ||
          !(event.ctrlKey || event.metaKey) ||
          event.altKey ||
          event.code !== 'KeyZ'
        )
          return;
        event.preventDefault();
        if (event.shiftKey) undoManager.redo();
        else undoManager.undo();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-4">
        <h2 id={titleId} className="!m-0">
          Канбан
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Отменить действие Канбана"
            title="Отменить"
            className={iconButton}
            onClick={() => undoManager.undo()}
          >
            <Undo2 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Повторить действие Канбана"
            title="Повторить"
            className={iconButton}
            onClick={() => undoManager.redo()}
          >
            <Redo2 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={data.columns.length >= MAX_KANBAN_COLUMNS}
            onClick={() => setEdit({ kind: 'newColumn' })}
          >
            <Plus size={16} aria-hidden="true" /> Колонка
          </button>
          <button
            type="button"
            aria-label="Закрыть Канбан"
            className={iconButton}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className="px-4 pt-2 text-sm text-red-600">
          {error}
        </div>
      )}
      {edit?.kind === 'newColumn' && (
        <div className="px-4 pt-3">
          <TitleForm
            label="Новая колонка"
            limit={MAX_COLUMN_TITLE}
            onCancel={() => setEdit(undefined)}
            onSubmit={(title) => run({ type: 'addColumn', id: generateUUID(), title }, true)}
          />
        </div>
      )}
      <div className="flex max-h-[65dvh] items-start gap-3 overflow-auto p-4">
        {data.columns.map((column, index) => {
          const cards = byColumn.get(column.id) ?? [];
          const exceeds = column.limit !== null && cards.length > column.limit;
          return (
            <section
              key={column.id}
              aria-label={`Колонка ${column.title}`}
              className={`min-h-40 w-64 flex-none rounded-xl border bg-gray-50 p-3 ${drop?.columnId === column.id && !drop.beforeId ? 'border-blue-500' : 'border-gray-200'}`}
              onDragOver={(event) => dragOver(event, column.id)}
              onDrop={(event) => dropCard(event, column.id)}
              {...searchMatchProps(match?.kind === 'column' && match.id === column.id)}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold" title={column.title}>
                    {column.title}
                  </h3>
                  <div
                    className={
                      exceeds ? 'text-sm font-semibold text-orange-600' : 'text-sm text-gray-500'
                    }
                  >
                    {column.limit === null
                      ? `Задач — ${cards.length}`
                      : `${cards.length} / ${column.limit}`}
                    {exceeds && <span className="ml-1">Лимит превышен</span>}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Настроить колонку ${column.title}`}
                  className={iconButton}
                  onClick={() =>
                    setEdit(
                      edit?.kind === 'column' && edit.id === column.id
                        ? undefined
                        : { kind: 'column', id: column.id },
                    )
                  }
                >
                  <Settings2 size={18} aria-hidden="true" />
                </button>
              </div>
              {edit?.kind === 'column' && edit.id === column.id && (
                <ColumnForm
                  key={column.id}
                  column={column}
                  close={() => setEdit(undefined)}
                  run={run}
                  index={index}
                  total={data.columns.length}
                  empty={!cards.length}
                />
              )}
              <ul className="space-y-2" aria-label={`Карточки ${column.title}`}>
                {cards.map((card, cardIndex) => {
                  const editing = edit?.kind === 'card' && edit.id === card.id;
                  return (
                    <li
                      key={card.id}
                      className={`rounded-lg border bg-white p-2 ${drop?.beforeId === card.id ? 'border-blue-500' : 'border-gray-200'}`}
                      onDragOver={(event) => dragOver(event, column.id, card.id)}
                      onDrop={(event) => dropCard(event, column.id, card.id)}
                      {...searchMatchProps(match?.kind === 'card' && match.id === card.id)}
                    >
                      {editing ? (
                        <CardForm
                          card={card}
                          data={data}
                          siblings={cards}
                          index={cardIndex}
                          close={() => setEdit(undefined)}
                          run={run}
                        />
                      ) : (
                        <button
                          type="button"
                          draggable
                          title="Перетащите или откройте карточку"
                          className="w-full cursor-grab break-words rounded p-1 text-left text-sm leading-5 hover:bg-gray-100"
                          onClick={() => setEdit({ kind: 'card', id: card.id })}
                          onDragStart={(event) => dragStart(event, card.id)}
                          onDragEnd={dragEnd}
                        >
                          {card.title}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {edit?.kind === 'newCard' && edit.id === column.id ? (
                <div className="mt-2">
                  <TitleForm
                    label="Новая карточка"
                    limit={MAX_CARD_TITLE}
                    onCancel={() => setEdit(undefined)}
                    onSubmit={(title) =>
                      run({ type: 'addCard', columnId: column.id, id: generateUUID(), title }, true)
                    }
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="mt-2 flex w-full items-center gap-2 rounded-lg p-2 text-sm hover:bg-gray-100 disabled:opacity-40"
                  disabled={data.cards.length >= MAX_KANBAN_CARDS}
                  onClick={() => setEdit({ kind: 'newCard', id: column.id })}
                >
                  <Plus size={16} aria-hidden="true" /> Добавить карточку
                </button>
              )}
            </section>
          );
        })}
      </div>
    </ModalDialog>
  );
}

function TitleForm({
  label,
  limit,
  title,
  onCancel,
  onSubmit,
}: {
  label: string;
  limit: number;
  title?: string;
  onCancel: () => void;
  onSubmit: (title: string) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const value = draft ?? title ?? '';
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim() && value.trim() !== title) onSubmit(value.trim());
      }}
    >
      <input
        className="field w-full"
        aria-label={label}
        maxLength={limit}
        value={value}
        onChange={(event) => setDraft(event.target.value)}
        autoFocus
      />
      <button
        type="submit"
        className="button-secondary !px-2"
        disabled={!value.trim() || value.trim() === title}
      >
        Сохранить
      </button>
      <button type="button" className="button-secondary !px-2" onClick={onCancel}>
        Отмена
      </button>
    </form>
  );
}

type Run = (action: KanbanAction, close?: boolean) => void;

function ColumnForm({
  column,
  index,
  total,
  empty,
  close,
  run,
}: {
  column: KanbanColumn;
  index: number;
  total: number;
  empty: boolean;
  close: () => void;
  run: Run;
}) {
  const [title, setTitle] = useState<string>();
  const [limit, setLimit] = useState<string>();
  function submit(event: FormEvent) {
    event.preventDefault();
    run(
      {
        type: 'editColumn',
        id: column.id,
        ...(title !== undefined && { title }),
        ...(limit !== undefined && { limit: limit === '' ? null : Number(limit) }),
      },
      true,
    );
  }
  return (
    <form
      className="mb-3 space-y-2 rounded-lg border border-gray-200 bg-white p-2"
      onSubmit={submit}
    >
      <label className="grid gap-1 text-sm">
        Название
        <input
          className="field w-full"
          required
          maxLength={MAX_COLUMN_TITLE}
          value={title ?? column.title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="grid gap-1 text-sm">
        Лимит задач
        <input
          className="field w-full"
          type="number"
          min={1}
          max={MAX_KANBAN_CARDS}
          value={limit ?? column.limit ?? ''}
          onChange={(event) => setLimit(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          aria-label="Колонку левее"
          className={iconButton}
          disabled={index === 0}
          onClick={() => run({ type: 'orderColumn', id: column.id, delta: -1 })}
        >
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Колонку правее"
          className={iconButton}
          disabled={index === total - 1}
          onClick={() => run({ type: 'orderColumn', id: column.id, delta: 1 })}
        >
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Удалить пустую колонку"
          className={iconButton}
          disabled={!empty || total < 2}
          onClick={() => run({ type: 'deleteColumn', id: column.id }, true)}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="flex gap-2">
        <button type="submit" className="button-secondary !px-2">
          Сохранить
        </button>
        <button type="button" className="button-secondary !px-2" onClick={close}>
          Отмена
        </button>
      </div>
    </form>
  );
}

function CardForm({
  card,
  data,
  siblings,
  index,
  close,
  run,
}: {
  card: KanbanCard;
  data: KanbanData;
  siblings: KanbanCard[];
  index: number;
  close: () => void;
  run: Run;
}) {
  return (
    <div className="space-y-2">
      <TitleForm
        label="Название карточки"
        title={card.title}
        limit={MAX_CARD_TITLE}
        onCancel={close}
        onSubmit={(title) => run({ type: 'editCard', id: card.id, title }, true)}
      />
      <label className="grid gap-1 text-sm">
        Статус
        <select
          className="field w-full"
          aria-label="Статус карточки"
          value={card.columnId}
          onChange={(event) =>
            run({ type: 'moveCard', id: card.id, columnId: event.target.value }, true)
          }
        >
          {data.columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.title}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-1">
        <button
          type="button"
          aria-label="Карточку выше"
          className={iconButton}
          disabled={index === 0}
          onClick={() =>
            run({
              type: 'moveCard',
              id: card.id,
              columnId: card.columnId,
              beforeId: siblings[index - 1]?.id,
            })
          }
        >
          <ArrowUp size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Карточку ниже"
          className={iconButton}
          disabled={index === siblings.length - 1}
          onClick={() =>
            run({
              type: 'moveCard',
              id: card.id,
              columnId: card.columnId,
              beforeId: siblings[index + 2]?.id,
            })
          }
        >
          <ArrowDown size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Удалить карточку"
          className={iconButton}
          onClick={() => run({ type: 'deleteCard', id: card.id }, true)}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
