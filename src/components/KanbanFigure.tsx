import { Group, Rect, Text } from 'react-konva';
import type { CanvasObject } from '../types';
import {
  cardsByColumn,
  createKanban,
  KANBAN_COLUMN_WIDTH,
  KANBAN_GAP,
  kanbanSize,
  MAX_KANBAN_DRAWN_CARDS,
} from '../lib/kanban.js';

export function KanbanFigure({ object, accent }: { object: CanvasObject; accent?: string }) {
  const kanban = object.kanban ?? createKanban();
  const byColumn = cardsByColumn(kanban);
  const { height } = kanbanSize(kanban);
  return (
    <Group id={object.id} x={object.x} y={object.y}>
      {kanban.columns.map((column, index) => {
        const cards = byColumn.get(column.id) ?? [];
        const overLimit = column.limit !== null && cards.length > column.limit;
        return (
          <Group key={column.id} x={index * (KANBAN_COLUMN_WIDTH + KANBAN_GAP)}>
            <Rect
              width={KANBAN_COLUMN_WIDTH}
              height={height}
              cornerRadius={12}
              fill={overLimit ? '#fff7ed' : '#f1f5f9'}
              stroke={accent ?? (overLimit ? '#c2410c' : '#cbd5e1')}
              strokeWidth={accent ? 2 : 1}
            />
            <Text
              x={12}
              y={14}
              width={KANBAN_COLUMN_WIDTH - 24}
              text={column.title}
              wrap="none"
              ellipsis
              fontSize={16}
              fontStyle="bold"
              fill="#1e293b"
              listening={false}
            />
            <Text
              x={12}
              y={38}
              text={
                column.limit === null
                  ? `Задач — ${cards.length}`
                  : `${cards.length} / ${column.limit}`
              }
              fontSize={12}
              fill={overLimit ? '#9a3412' : '#475569'}
              listening={false}
            />
            {cards.slice(0, MAX_KANBAN_DRAWN_CARDS).map((card, indice) => (
              <Group key={card.id} x={10} y={62 + indice * 48} listening={false}>
                <Rect
                  width={KANBAN_COLUMN_WIDTH - 20}
                  height={40}
                  cornerRadius={7}
                  fill="#ffffff"
                  stroke="#cbd5e1"
                  strokeWidth={1}
                />
                <Text
                  x={9}
                  y={4}
                  width={KANBAN_COLUMN_WIDTH - 38}
                  height={34}
                  verticalAlign="middle"
                  text={card.title}
                  wrap="word"
                  ellipsis
                  fontSize={13}
                  fill="#334155"
                />
              </Group>
            ))}
            {cards.length > MAX_KANBAN_DRAWN_CARDS && (
              <Text
                x={12}
                y={62 + MAX_KANBAN_DRAWN_CARDS * 48}
                text={`Ещё ${cards.length - MAX_KANBAN_DRAWN_CARDS}`}
                fontSize={12}
                fill="#475569"
                listening={false}
              />
            )}
          </Group>
        );
      })}
    </Group>
  );
}
