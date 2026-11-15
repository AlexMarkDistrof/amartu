import { Arrow, Ellipse, Group, Line, Rect, Text } from 'react-konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { connectorPoints } from '../lib/connectors.js';
import type { CanvasObject } from '../types';

export function BoardObject({
  object: obj,
  objects,
  scale = 1,
  accent,
  editing = false,
  onTransformEnd,
}: {
  object: CanvasObject;
  objects: Pick<ReadonlyMap<string, CanvasObject>, 'get'>;
  scale?: number;
  accent?: string;
  editing?: boolean;
  onTransformEnd?: (event: KonvaEventObject<Event>) => void;
}) {
  const isSelected = Boolean(accent);
  if (obj.type === 'arrow') {
    return (
      <Arrow
        id={obj.id}
        x={obj.x}
        y={obj.y}
        points={connectorPoints(obj, objects)}
        stroke={isSelected ? accent : obj.color}
        fill={isSelected ? accent : obj.color}
        strokeWidth={3}
        pointerLength={10}
        pointerWidth={10}
      />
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
          cornerRadius={4}
          stroke={isSelected ? accent : undefined}
          strokeWidth={isSelected ? 2 : 0}
        />
      )}
      {(obj.type === 'rect' || obj.type === 'shape') && (
        <Rect
          width={obj.width}
          height={obj.height}
          fill={obj.isTransparent ? 'transparent' : obj.color}
          cornerRadius={8}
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
      {obj.type === 'triangle' && (
        <Line
          points={[obj.width / 2, 0, obj.width, obj.height, 0, obj.height]}
          closed
          fill={obj.isTransparent ? 'transparent' : obj.color}
          stroke={
            isSelected ? accent : obj.isTransparent ? obj.strokeColor || '#94a3b8' : 'transparent'
          }
          strokeWidth={obj.isTransparent ? obj.strokeWidth || 2 : isSelected ? 2 : 0}
        />
      )}

      {obj.type !== 'frame' && (obj.text || obj.type === 'text') && !editing && (
        <Text
          text={obj.text ?? ''}
          width={obj.width}
          height={obj.height}
          padding={obj.type === 'text' ? 0 : 12}
          align={obj.align || (obj.type === 'text' ? 'left' : 'center')}
          verticalAlign={obj.type === 'text' ? 'top' : 'middle'}
          fontSize={obj.fontSize || (obj.type === 'text' ? 24 : 16)}
          fontFamily={obj.fontFamily || 'Inter, sans-serif'}
          fontStyle={obj.isBold ? 'bold' : 'normal'}
          fill={obj.textColor || (obj.type === 'text' ? '#1f2937' : '#000000')}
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
