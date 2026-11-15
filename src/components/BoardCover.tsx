import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Layer, Stage } from 'react-konva';
import type { Layer as LayerNode } from 'konva/lib/Layer';
import { api } from '../lib/api';
import type { CanvasObject } from '../types';
import { BoardObject } from './BoardObject';

function CoverCanvas({ objects }: { objects: CanvasObject[] }) {
  const container = useRef<HTMLDivElement>(null);
  const layer = useRef<LayerNode>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const byId = useMemo(() => new Map(objects.map((object) => [object.id, object])), [objects]);
  const renderOrder = useMemo(
    () => [...objects].sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame')),
    [objects],
  );

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const content = layer.current;
    if (!content) return;
    const bounds = content.getClientRect({ skipTransform: true });
    const scale = Math.min(
      1,
      Math.max(1, size.width - 32) / Math.max(1, bounds.width),
      Math.max(1, size.height - 24) / Math.max(1, bounds.height),
    );
    content.scale({ x: scale, y: scale });
    content.position({
      x: (size.width - bounds.width * scale) / 2 - bounds.x * scale,
      y: (size.height - bounds.height * scale) / 2 - bounds.y * scale,
    });
    content.batchDraw();
  }, [size, objects]);

  return (
    <div ref={container} className="board-thumbnail-content">
      {size.width > 0 && size.height > 0 && (
        <Stage width={size.width} height={size.height} listening={false}>
          <Layer ref={layer} listening={false}>
            {renderOrder.map((object) => (
              <BoardObject key={object.id} object={object} objects={byId} />
            ))}
          </Layer>
        </Stage>
      )}
    </div>
  );
}

export function BoardCover({ boardId, updatedAt }: { boardId: string; updatedAt?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [objects, setObjects] = useState<CanvasObject[]>([]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        void api<{ objects: CanvasObject[] }>(`/api/boards/${encodeURIComponent(boardId)}/cover`, {
          signal: controller.signal,
        })
          .then(({ objects }) => {
            if (!controller.signal.aborted) setObjects(objects);
          })
          .catch(() => {
            if (!controller.signal.aborted) setObjects([]);
          });
      },
      { rootMargin: '100px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [boardId, updatedAt]);

  return (
    <div ref={container} className="board-thumbnail" aria-hidden="true">
      {objects.length > 0 && <CoverCanvas objects={objects} />}
    </div>
  );
}
