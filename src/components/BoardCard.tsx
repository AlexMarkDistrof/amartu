import { ArrowUpRight, Star } from 'lucide-react';
import type { BoardListItem } from '../lib/api';
import { BoardCover } from './BoardCover';
import { BoardActions, useBoardActions } from './BoardActions';

export type BoardCardAction = 'rename' | 'archive' | 'restore' | 'delete';

export function BoardCard({
  board,
  showLastOpened,
  favoritePending,
  onToggleFavorite,
  onManage,
  canDelete,
}: {
  board: BoardListItem;
  showLastOpened: boolean;
  favoritePending: boolean;
  onToggleFavorite: (trigger: HTMLButtonElement) => void;
  onManage?: (action: BoardCardAction) => void;
  canDelete: boolean;
}) {
  const menu = useBoardActions();
  const date = board.archivedAt ?? (showLastOpened ? board.lastOpenedAt : board.updatedAt);
  const info = (
    <div className="board-card-info">
      <div>
        <h3>{board.title}</h3>
        <p>
          {date
            ? (board.archivedAt ? 'В архиве с ' : showLastOpened ? 'Открыто ' : 'Обновлено ') +
              new Date(date).toLocaleDateString('ru-RU')
            : 'Новая доска'}
        </p>
      </div>
      {!board.archivedAt && <ArrowUpRight size={17} aria-hidden="true" />}
    </div>
  );
  return (
    <article className="board-card" onContextMenu={onManage ? menu.openContext : undefined}>
      {board.archivedAt ? (
        <>
          <div className="board-thumbnail" aria-hidden="true" />
          {info}
        </>
      ) : (
        <a href={`/?board=${encodeURIComponent(board.id)}`} className="board-card-link">
          <BoardCover boardId={board.id} updatedAt={board.updatedAt} />
          {info}
        </a>
      )}
      {!board.archivedAt && (
        <button
          type="button"
          className="board-favorite"
          aria-label={`Избранное: ${board.title}`}
          aria-pressed={board.favorite}
          aria-disabled={favoritePending}
          title={board.favorite ? 'Убрать из избранного' : 'Добавить в избранное'}
          onClick={(event) => onToggleFavorite(event.currentTarget)}
        >
          <Star size={16} aria-hidden="true" />
        </button>
      )}
      {onManage && (
        <BoardActions
          menu={menu}
          title={board.title}
          className={board.archivedAt ? 'board-favorite' : 'board-favorite board-card-actions'}
          actions={
            board.archivedAt
              ? [
                  { label: 'Восстановить доску', run: () => onManage('restore') },
                  ...(canDelete
                    ? [{ label: 'Удалить навсегда', danger: true, run: () => onManage('delete') }]
                    : []),
                ]
              : [
                  { label: 'Переименовать', run: () => onManage('rename') },
                  { label: 'Удалить доску', danger: true, run: () => onManage('archive') },
                ]
          }
        />
      )}
    </article>
  );
}
