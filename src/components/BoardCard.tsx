import { ArrowUpRight, Star } from 'lucide-react';
import type { BoardListItem } from '../lib/api';
import { BoardCover } from './BoardCover';

export function BoardCard({
  board,
  favoritePending,
  onToggleFavorite,
}: {
  board: BoardListItem;
  favoritePending: boolean;
  onToggleFavorite: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <article className="board-card">
      <a href={`/?board=${encodeURIComponent(board.id)}`} className="board-card-link">
        <BoardCover boardId={board.id} updatedAt={board.updatedAt} />
        <div className="board-card-info">
          <div>
            <h3>{board.title}</h3>
            <p>
              {board.updatedAt
                ? 'Обновлено ' + new Date(board.updatedAt).toLocaleDateString('ru-RU')
                : 'Новая доска'}
            </p>
          </div>
          <ArrowUpRight size={17} aria-hidden="true" />
        </div>
      </a>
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
    </article>
  );
}
