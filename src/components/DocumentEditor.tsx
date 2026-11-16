import { useId, useState, type FormEvent } from 'react';
import { Pencil, Plus, Redo2, Trash2, Undo2, X } from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import {
  documentListItems,
  documentUrl,
  MAX_BLOCK_TEXT,
  MAX_DOCUMENT_BLOCKS,
  MAX_DOCUMENT_LINK,
  MAX_DOCUMENT_TITLE,
  readDocumentState,
  type DocumentAction,
} from '../lib/board-document.js';
import { documents, undoManager, updateDocument } from '../lib/yjs';
import { searchMatchProps } from '../lib/board-search';
import { useCanvasStore } from '../stores/canvasStore';
import type { BoardDocument, DocumentBlock } from '../types';
import { generateUUID } from '../utils/uuid';
import { ModalDialog } from './ModalDialog';

const formats = {
  paragraph: 'Абзац',
  heading: 'Заголовок 1',
  subheading: 'Заголовок 2',
  'bullet-list': 'Маркированный список',
  'numbered-list': 'Нумерованный список',
  link: 'Ссылка',
};
const actionButton = 'rounded-md p-2 hover:bg-indigo-50 hover:text-slate-900 disabled:opacity-40';
type Draft =
  | { mode: 'title'; title: string; initial: string }
  | { mode: 'block'; block: DocumentBlock; initial?: DocumentBlock; after?: string };

function BlockContent({ block }: { block: DocumentBlock }) {
  const textClass = 'whitespace-pre-wrap break-words [overflow-wrap:anywhere]';
  if (block.kind === 'heading')
    return <h3 className={`${textClass} text-2xl font-bold`}>{block.text}</h3>;
  if (block.kind === 'subheading')
    return <h4 className={`${textClass} text-lg font-semibold`}>{block.text}</h4>;
  if (block.kind === 'bullet-list' || block.kind === 'numbered-list') {
    const Tag = block.kind === 'bullet-list' ? 'ul' : 'ol';
    const style = block.kind === 'bullet-list' ? 'list-disc' : 'list-decimal';
    return (
      <Tag className={`${style} ${textClass} space-y-1 pl-6`}>
        {documentListItems(block.text).map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </Tag>
    );
  }
  if (block.kind === 'link') {
    const href = documentUrl(block.href);
    return (
      <div className="grid gap-0.5">
        <a
          className={`${textClass} w-fit font-medium underline decoration-2 underline-offset-4`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          {block.text}
        </a>
        <small className="break-all text-[var(--muted)]">{new URL(href).host}</small>
      </div>
    );
  }
  return <p className={`${textClass} !m-0 !text-[var(--fg)]`}>{block.text || 'Пустой абзац'}</p>;
}

export function DocumentEditor({ readOnly }: { readOnly: boolean }) {
  const id = useCanvasStore((state) => state.editingId);
  const close = useCanvasStore((state) => state.setEditingId);
  const object = useCanvasObjects().find((item) => item.id === id && item.type === 'document');
  const map = object && documents.get(object.id);
  if (!object?.document || !map) return null;
  const { pending } = readDocumentState(map);
  const editable = !readOnly && !object.isLocked;
  return (
    <DocumentDialog
      key={`${object.id}/${editable}`}
      id={object.id}
      document={object.document}
      pending={pending}
      editable={editable}
      onClose={() => close(null)}
    />
  );
}

function DocumentDialog({
  id,
  document,
  pending,
  editable,
  onClose,
}: {
  id: string;
  document: BoardDocument;
  pending: number;
  editable: boolean;
  onClose: () => void;
}) {
  const match = useCanvasStore((state) => state.searchMatch);
  const titleId = useId();
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState('');
  const canAdd = !pending && document.blocks.length < MAX_DOCUMENT_BLOCKS;

  function edit(value?: Draft) {
    setError('');
    setDraft(value);
  }

  function apply(action: DocumentAction) {
    if (!editable) return;
    try {
      updateDocument(id, action);
      edit();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось изменить документ.');
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    if (draft.mode === 'title')
      apply({ kind: 'rename', title: draft.title, initial: draft.initial });
    else if (draft.initial)
      apply({ kind: 'update', id: draft.block.id, initial: draft.initial, block: draft.block });
    else apply({ kind: 'insert', block: draft.block, after: draft.after });
  }

  function add(after?: string) {
    edit({ mode: 'block', block: { id: generateUUID(), kind: 'paragraph', text: '' }, after });
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog !w-[min(780px,calc(100vw-24px))] theme-scope"
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && draft) {
          event.preventDefault();
          edit();
        }
      }}
    >
      <header className="!m-0 items-center justify-between gap-2 border-b border-[var(--border)] p-3 sm:p-4">
        <h2 id={titleId} className="!m-0 min-w-0 break-all">
          {document.title}
        </h2>
        <div className="flex shrink-0 gap-0.5">
          {editable && (
            <>
              <button
                type="button"
                aria-label="Переименовать документ"
                title="Переименовать документ"
                className={actionButton}
                onClick={() =>
                  edit({ mode: 'title', title: document.title, initial: document.title })
                }
              >
                <Pencil size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Отменить действие на доске"
                title="Отменить"
                className={actionButton}
                onClick={() => {
                  undoManager.undo();
                  edit();
                }}
              >
                <Undo2 size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Повторить действие на доске"
                title="Повторить"
                className={actionButton}
                onClick={() => {
                  undoManager.redo();
                  edit();
                }}
              >
                <Redo2 size={17} aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Закрыть документ"
            className={actionButton}
            onClick={onClose}
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="max-h-[68dvh] overflow-auto px-4 py-3 sm:px-7">
        {pending > 0 && (
          <p role="status">
            Одновременные правки превысили лимит. Освободите место, чтобы увидеть остальные блоки.
          </p>
        )}
        {draft && (
          <form
            className="mb-3 grid gap-3 rounded-xl border border-[var(--border)] p-3"
            onSubmit={save}
          >
            {draft.mode === 'title' ? (
              <label className="grid gap-1">
                <span>Название документа</span>
                <input
                  autoFocus
                  className="field w-full"
                  maxLength={MAX_DOCUMENT_TITLE}
                  value={draft.title}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                />
              </label>
            ) : (
              <>
                <label className="grid gap-1">
                  <span>Формат блока</span>
                  <select
                    className="field w-full sm:max-w-xs"
                    value={draft.block.kind}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        block: {
                          ...draft.block,
                          kind: event.target.value as DocumentBlock['kind'],
                        },
                      })
                    }
                  >
                    {Object.entries(formats).map(([kind, label]) => (
                      <option key={kind} value={kind}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  <span>{draft.block.kind === 'link' ? 'Название ссылки' : 'Текст блока'}</span>
                  <textarea
                    key={draft.block.id}
                    autoFocus
                    className="field w-full"
                    rows={draft.block.kind === 'link' ? 2 : 4}
                    maxLength={MAX_BLOCK_TEXT}
                    value={draft.block.text}
                    onChange={(event) =>
                      setDraft({ ...draft, block: { ...draft.block, text: event.target.value } })
                    }
                  />
                </label>
                {draft.block.kind.endsWith('-list') && (
                  <p className="!m-0 text-sm">Каждый пункт списка вводите с новой строки.</p>
                )}
                {draft.block.kind === 'link' && (
                  <label className="grid gap-1">
                    <span>Адрес ссылки</span>
                    <input
                      className="field w-full"
                      inputMode="url"
                      placeholder="https://example.org/"
                      maxLength={MAX_DOCUMENT_LINK}
                      value={draft.block.href ?? ''}
                      onChange={(event) =>
                        setDraft({ ...draft, block: { ...draft.block, href: event.target.value } })
                      }
                    />
                  </label>
                )}
              </>
            )}
            {error && (
              <p role="alert" className="form-error !m-0">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="button-secondary" onClick={() => edit()}>
                Отмена
              </button>
              <button type="submit" className="button-primary">
                {draft.mode === 'title' ? 'Сохранить название' : 'Сохранить блок'}
              </button>
            </div>
          </form>
        )}
        {!draft && error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <article className="divide-y divide-[var(--border)]" aria-label="Содержимое документа">
          {document.blocks.map((block, index) => (
            <section
              key={block.id}
              className="flex items-start gap-1 py-3 sm:gap-3"
              {...searchMatchProps(match?.kind === 'block' && match.id === block.id)}
            >
              <div className="min-w-0 flex-1 py-1">
                <BlockContent block={block} />
              </div>
              {editable && (
                <div className="flex shrink-0 flex-wrap justify-end">
                  <button
                    type="button"
                    title="Изменить блок"
                    aria-label={`Изменить блок ${index + 1}`}
                    className={actionButton}
                    onClick={() => edit({ mode: 'block', block, initial: block })}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Вставить после блока"
                    aria-label={`Вставить после блока ${index + 1}`}
                    className={actionButton}
                    disabled={!canAdd}
                    onClick={() => add(block.id)}
                  >
                    <Plus size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Удалить блок"
                    aria-label={`Удалить блок ${index + 1}`}
                    className={actionButton}
                    onClick={() => apply({ kind: 'remove', id: block.id })}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              )}
            </section>
          ))}
          {!document.blocks.length && !draft && <p>Пустой документ.</p>}
        </article>
      </div>
      {editable && (
        <div className="flex justify-end border-t border-[var(--border)] p-3">
          <button type="button" className="button-primary" disabled={!canAdd} onClick={() => add()}>
            Добавить блок
          </button>
        </div>
      )}
    </ModalDialog>
  );
}
