import { useMemo } from 'react';
import { Group, Path, Rect, Text } from 'react-konva';
import type { CanvasObject } from '../types';
import { layoutMindMap, MIND_MAP_ROOT } from '../lib/mind-map.js';

export function MindMapFigure({
  object,
  selected,
  accent,
  onBranchClick,
}: {
  object: CanvasObject;
  selected?: string;
  accent?: string;
  onBranchClick?: (id: string) => void;
}) {
  const layout = useMemo(() => layoutMindMap(object.mindMapNodes), [object.mindMapNodes]);
  return (
    <Group id={object.id} x={object.x} y={object.y}>
      {layout.paths.map(({ id, points: [x1, y1, cx1, cy1, cx2, cy2, x2, y2] }) => (
        <Path
          key={id}
          data={`M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`}
          stroke="#8677b4"
          strokeWidth={2}
          listening={false}
        />
      ))}
      {layout.nodes.map(({ node, x, y, width, height, label, hasChildren }) => {
        const root = node.id === MIND_MAP_ROOT;
        const plain = node.style === 'plain';
        const active = node.id === selected;
        const color = root && !plain ? '#ffffff' : '#2b2541';
        return (
          <Group
            key={node.id}
            name="mindmap-branch"
            id={`${object.id}:branch:${node.id}`}
            x={x}
            y={y}
            onClick={onBranchClick ? () => onBranchClick(node.id) : undefined}
            onTap={onBranchClick ? () => onBranchClick(node.id) : undefined}
          >
            <Rect
              width={width}
              height={height}
              cornerRadius={node.style === 'round' ? 12 : 0}
              fill={plain ? 'transparent' : root ? '#55448e' : '#f1edf9'}
              stroke={active ? (accent ?? '#6551a3') : plain ? undefined : '#a698c7'}
              strokeWidth={active ? 2 : 1}
            />
            <Text
              text={label}
              width={width}
              height={height}
              padding={10}
              verticalAlign="middle"
              wrap="none"
              lineHeight={1.2}
              fontSize={root ? 16 : 14}
              fontStyle={root ? 'bold' : 'normal'}
              fontFamily="Inter, sans-serif"
              fill={color}
              listening={false}
            />
            {hasChildren && node.collapsed && (
              <Text
                text="…"
                width={20}
                height={height}
                x={width - 23}
                verticalAlign="middle"
                fontSize={14}
                fill={color}
                listening={false}
              />
            )}
          </Group>
        );
      })}
    </Group>
  );
}
