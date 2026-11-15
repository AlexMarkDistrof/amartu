import { Group, Rect, Text } from 'react-konva';
import {
  TABLE_FOOTER_HEIGHT,
  TABLE_HEADER_HEIGHT,
  TABLE_PREVIEW_COLUMNS,
  TABLE_PREVIEW_ROWS,
  TABLE_ROW_HEIGHT,
  tableSize,
} from '../lib/board-table.js';
import type { CanvasObject } from '../types';

export function TableFigure({ object, accent }: { object: CanvasObject; accent?: string }) {
  const table = object.table;
  if (!table) return null;
  const { width, height } = tableSize(table);
  const visibleColumns = Math.min(table.rows[0].length, TABLE_PREVIEW_COLUMNS);
  const columnWidth = width / visibleColumns;
  return (
    <Group id={object.id} x={object.x} y={object.y} rotation={object.rotation}>
      <Rect
        width={width}
        height={height}
        fill="#fff"
        cornerRadius={8}
        stroke={accent || '#cbd5e1'}
        strokeWidth={accent ? 2 : 1}
      />
      <Rect
        x={1}
        y={1}
        width={width - 2}
        height={TABLE_HEADER_HEIGHT - 1}
        fill="#eef2ff"
        cornerRadius={7}
        listening={false}
      />
      <Text
        x={12}
        y={13}
        width={width - 24}
        height={20}
        text={table.title}
        fontSize={16}
        fontStyle="bold"
        wrap="none"
        ellipsis
        fill="#273358"
        listening={false}
      />
      {table.rows.slice(0, TABLE_PREVIEW_ROWS).map((row, r) =>
        row.slice(0, visibleColumns).map((cell, c) => (
          <Group
            key={`${r}:${c}`}
            x={c * columnWidth}
            y={TABLE_HEADER_HEIGHT + r * TABLE_ROW_HEIGHT}
            listening={false}
          >
            <Rect
              width={columnWidth}
              height={TABLE_ROW_HEIGHT}
              fill={r % 2 ? '#f8fafc' : '#fff'}
              stroke="#e2e8f0"
              strokeWidth={0.5}
            />
            <Text
              x={8}
              y={8}
              width={columnWidth - 16}
              height={17}
              text={cell.replace(/\s+/g, ' ')}
              fontSize={13}
              wrap="none"
              ellipsis
              fill="#1e293b"
            />
          </Group>
        )),
      )}
      <Text
        x={12}
        y={height - TABLE_FOOTER_HEIGHT + 9}
        width={width - 24}
        text={`${table.rows.length} строк × ${table.rows[0].length} столбцов`}
        fontSize={12}
        fill="#475569"
        listening={false}
      />
    </Group>
  );
}
