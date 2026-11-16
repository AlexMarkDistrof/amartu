import { Arrow, Ellipse, Group, Label, Line, Rect, Tag, Text } from 'react-konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { connectorGeometry, objectCornerRadius } from '../lib/connectors.js';
import { MAX_CONNECTOR_LABEL_LENGTH } from '../lib/board-file.js';
import type { CanvasObject } from '../types';
import { objectTextColor } from '../lib/board-appearance';
import { MindMapFigure } from './MindMapFigure';
import { KanbanFigure } from './KanbanFigure';
import { BoardImageFigure } from './BoardImageFigure';
import { TableFigure } from './TableFigure';
import { DocumentFigure } from './DocumentFigure';

export function BoardObject({
  object: obj,
  objects,
  scale = 1,
  accent,
  editing = false,
  onTransformEnd,
  mindMapBranch,
  showMindMapLinks,
  onMindMapBranchClick,
  boardId,
}: {
  object: CanvasObject;
  objects: Pick<ReadonlyMap<string, CanvasObject>, 'get'>;
  scale?: number;
  accent?: string;
  editing?: boolean;
  onTransformEnd?: (event: KonvaEventObject<Event>) => void;
  mindMapBranch?: string;
  showMindMapLinks?: boolean;
  onMindMapBranchClick?: (id: string) => void;
  boardId?: string;
}) {
  const isSelected = Boolean(accent);
  if (obj.type === 'image') {
    return (
      <Group
        id={obj.id}
        x={obj.x}
        y={obj.y}
        rotation={obj.rotation}
        onTransformEnd={onTransformEnd}
      >
        <BoardImageFigure
          width={obj.width}
          height={obj.height}
          imageId={obj.imageId}
          boardId={boardId}
          accent={accent}
        />
      </Group>
    );
  }
  if (obj.type === 'kanban') return <KanbanFigure object={obj} accent={accent} />;
  if (obj.type === 'table') return <TableFigure object={obj} accent={accent} />;
  if (obj.type === 'document') return <DocumentFigure object={obj} accent={accent} />;
  if (obj.type === 'mindmap')
    return (
      <MindMapFigure
        object={obj}
        selected={mindMapBranch}
        accent={accent}
        showLinks={showMindMapLinks}
        onBranchClick={onMindMapBranchClick}
      />
    );
  if (obj.type === 'arrow') {
    const { points, label } = connectorGeometry(obj, objects);
    const text =
      typeof obj.connectorLabel === 'string'
        ? obj.connectorLabel.slice(0, MAX_CONNECTOR_LABEL_LENGTH)
        : '';
    const labelWidth = Math.min(220, Math.max(36, text.length * 8 + 16));
    const width = Math.min(12, Math.max(1, obj.strokeWidth || 3));
    return (
      <Group id={obj.id} x={obj.x} y={obj.y}>
        <Arrow
          name="connector-path"
          points={points}
          stroke={accent || obj.color}
          fill={accent || obj.color}
          strokeWidth={width}
          hitStrokeWidth={Math.max(width, 14 / scale)}
          lineJoin="round"
          lineCap="round"
          dash={obj.connectorStyle === 'dashed' ? [width * 3, width * 2] : undefined}
          pointerAtEnding={obj.connectorEnd !== 'none'}
          pointerLength={Math.max(10, width * 2.5)}
          pointerWidth={Math.max(10, width * 2.5)}
        />
        {text && (
          <Group name="connector-label" x={label.x} y={label.y}>
            <Label y={-4}>
              <Tag
                cornerRadius={6}
                pointerDirection="down"
                fill="#ffffff"
                stroke={accent || '#cbd5e1'}
                strokeWidth={1}
              />
              <Text
                width={labelWidth}
                padding={6}
                text={text}
                fontSize={13}
                fontFamily="Inter, sans-serif"
                align="center"
                wrap="word"
                fill="#1e293b"
                listening={false}
              />
            </Label>
          </Group>
        )}
      </Group>
    );
  }

  if (obj.type === 'pen') {
    return (
      <Line
        id={obj.id}
        x={obj.x}
        y={obj.y}
        points={obj.points || []}
        stroke={obj.color}
        strokeWidth={obj.strokeWidth || 3}
        opacity={obj.opacity ?? 1}
        lineCap="round"
        lineJoin="round"
        tension={0.5}
      />
    );
  }

  return (
    <Group id={obj.id} x={obj.x} y={obj.y} rotation={obj.rotation} onTransformEnd={onTransformEnd}>
      {obj.type === 'frame' && (
        <>
          <Rect
            width={obj.width}
            height={obj.height}
            fill={obj.color}
            stroke={isSelected ? accent : '#94a3b8'}
            strokeWidth={1 / scale}
            cornerRadius={4}
          />
          <Text
            y={-28}
            width={obj.width}
            text={editing ? '' : obj.text || 'Фрейм'}
            fontSize={18}
            fill="#475569"
          />
        </>
      )}
      {obj.type === 'sticky' && (
        <Rect
          width={obj.width}
          height={obj.height}
          fill={obj.color}
          shadowBlur={6}
          shadowOpacity={0.1}
          shadowOffsetY={2}
          cornerRadius={objectCornerRadius(obj)}
          stroke={isSelected ? accent : undefined}
          strokeWidth={isSelected ? 2 : 0}
        />
      )}
      {(obj.type === 'rect' || obj.type === 'shape') && (
        <Rect
          width={obj.width}
          height={obj.height}
          fill={obj.isTransparent ? 'transparent' : obj.color}
          cornerRadius={objectCornerRadius(obj)}
          stroke={
            isSelected ? accent : obj.isTransparent ? obj.strokeColor || '#94a3b8' : 'transparent'
          }
          strokeWidth={obj.isTransparent ? obj.strokeWidth || 2 : isSelected ? 2 : 0}
        />
      )}
      {obj.type === 'circle' && (
        <Ellipse
          radiusX={obj.width / 2}
          radiusY={obj.height / 2}
          x={obj.width / 2}
          y={obj.height / 2}
          fill={obj.isTransparent ? 'transparent' : obj.color}
          stroke={
            isSelected ? accent : obj.isTransparent ? obj.strokeColor || '#94a3b8' : 'transparent'
          }
          strokeWidth={obj.isTransparent ? obj.strokeWidth || 2 : isSelected ? 2 : 0}
        />
      )}
      {(obj.type === 'triangle' || obj.type === 'diamond') && (
        <Line
          points={
            obj.type === 'triangle'
              ? [obj.width / 2, 0, obj.width, obj.height, 0, obj.height]
              : [
                  obj.width / 2,
                  0,
                  obj.width,
                  obj.height / 2,
                  obj.width / 2,
                  obj.height,
                  0,
                  obj.height / 2,
                ]
          }
          closed
          fill={obj.isTransparent ? 'transparent' : obj.color}
          stroke={
            isSelected ? accent : obj.isTransparent ? obj.strokeColor || '#94a3b8' : 'transparent'
          }
          strokeWidth={obj.isTransparent ? obj.strokeWidth || 2 : isSelected ? 2 : 0}
        />
      )}

      {obj.type === 'checkbox' && (
        <>
          <Rect
            width={obj.width}
            height={obj.height}
            cornerRadius={6}
            fill="#ffffff"
            stroke={isSelected ? accent : '#d5dce5'}
            strokeWidth={1}
          />
          <Group
            x={Math.min(12, obj.width / 5)}
            y={obj.height / 2}
            scaleX={Math.min(1, obj.height / 32, obj.width / 56)}
            scaleY={Math.min(1, obj.height / 32, obj.width / 56)}
          >
            <Rect name="checkbox-hit" x={-4} y={-14} width={28} height={28} fill="transparent" />
            <Rect
              y={-9}
              width={18}
              height={18}
              cornerRadius={4}
              fill={obj.checked ? obj.color : '#f8fafc'}
              stroke={obj.checked ? obj.color : '#8190a4'}
              listening={false}
            />
            {obj.checked && (
              <Line
                points={[4, 0, 8, 4, 14, -4]}
                stroke="#ffffff"
                strokeWidth={2}
                lineCap="round"
                lineJoin="round"
                listening={false}
              />
            )}
          </Group>
        </>
      )}

      {obj.type !== 'frame' && (obj.text || obj.type === 'text') && !editing && (
        <Text
          text={obj.text ?? ''}
          x={obj.type === 'checkbox' ? Math.min(37, obj.width * 0.68) : 0}
          width={obj.type === 'checkbox' ? obj.width - Math.min(37, obj.width * 0.68) : obj.width}
          height={obj.height}
          padding={obj.type === 'text' || obj.type === 'checkbox' ? 0 : 12}
          align={obj.align || (obj.type === 'text' || obj.type === 'checkbox' ? 'left' : 'center')}
          verticalAlign={obj.type === 'text' ? 'top' : 'middle'}
          fontSize={obj.fontSize || (obj.type === 'text' ? 24 : 16)}
          fontFamily={obj.fontFamily || 'Inter, sans-serif'}
          fontStyle={obj.isBold ? 'bold' : 'normal'}
          fill={objectTextColor(obj)}
          wrap="word"
        />
      )}

      {obj.tags && obj.tags.length > 0 && (
        <Group y={obj.height + 5}>
          {obj.tags.map((tag, i) => (
            <Rect key={tag} x={i * 50} width={45} height={16} fill="#e5e7eb" cornerRadius={8} />
          ))}
          {obj.tags.map((tag, i) => (
            <Text
              key={`text-${tag}`}
              x={i * 50}
              y={3}
              width={45}
              text={tag}
              fontSize={10}
              align="center"
              fill="#4b5563"
            />
          ))}
        </Group>
      )}
    </Group>
  );
}
