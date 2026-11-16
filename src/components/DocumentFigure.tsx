import { memo, useMemo } from 'react';
import { Group, Rect, Text } from 'react-konva';
import { DOCUMENT_SIZE, previewDocument } from '../lib/board-document.js';
import type { CanvasObject } from '../types';

export const DocumentFigure = memo(function DocumentFigure({
  object,
  accent,
}: {
  object: CanvasObject;
  accent?: string;
}) {
  const { document, documentPreview } = object;
  const preview = useMemo(
    () => (document ? previewDocument(document) : documentPreview),
    [document, documentPreview],
  );
  if (!preview) return null;
  const { width, height } = DOCUMENT_SIZE;
  return (
    <Group id={object.id} x={object.x} y={object.y} rotation={object.rotation}>
      <Rect
        width={width}
        height={height}
        fill="#fff"
        stroke={accent || '#cbd5e1'}
        strokeWidth={accent ? 2 : 1}
        cornerRadius={10}
      />
      <Rect
        x={1}
        y={1}
        width={width - 2}
        height={46}
        fill="#eef2ff"
        cornerRadius={9}
        listening={false}
      />
      <Text
        x={16}
        y={15}
        width={width - 32}
        height={22}
        text={preview.title}
        fontSize={18}
        fontStyle="bold"
        wrap="none"
        ellipsis
        fill="#273358"
        listening={false}
      />
      {preview.lines.map(({ kind, text }, index) => (
        <Text
          key={index}
          x={kind.endsWith('-list') ? 23 : 16}
          y={56 + index * 24}
          width={width - 40}
          height={23}
          text={text}
          fontSize={kind === 'heading' ? 19 : kind === 'subheading' ? 16 : 14}
          fontStyle={kind === 'heading' || kind === 'subheading' ? 'bold' : 'normal'}
          wrap="none"
          ellipsis
          fill={kind === 'link' ? '#3730a3' : '#1e293b'}
          listening={false}
        />
      ))}
      {(!preview.lines.length || preview.more) && (
        <Text
          x={16}
          y={preview.more ? 207 : 57}
          width={width - 32}
          height={20}
          text={preview.more ? 'Ещё в документе' : 'Пустой документ'}
          fontSize={13}
          fill="#475569"
          listening={false}
        />
      )}
    </Group>
  );
});
