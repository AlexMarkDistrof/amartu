import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import {
  boardOverview,
  MINIMAP_HEIGHT,
  MINIMAP_WIDTH,
  minimapProjection,
  visibleBoardArea,
} from '../lib/board-minimap';
import { useCanvasStore } from '../stores/canvasStore';
import { useTheme } from './ThemeProvider';

const readViewport = () => ({ width: window.innerWidth, height: window.innerHeight });
const directions: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function BoardMinimap({ id }: { id: string }) {
  const objects = useCanvasObjects();
  const overview = useMemo(() => boardOverview(objects), [objects]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { theme } = useTheme();
  const zoom = useCanvasStore((state) => state.scale);
  const position = useCanvasStore((state) => state.stagePos);
  const [viewport, setViewport] = useState(readViewport);
  const visible = visibleBoardArea(position, zoom, viewport.width, viewport.height);
  const { left, top, scale } = minimapProjection(overview.bounds, visible);

  useEffect(() => {
    function resize() {
      setViewport(readViewport());
    }
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useLayoutEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.round(MINIMAP_WIDTH * ratio);
    element.height = Math.round(MINIMAP_HEIGHT * ratio);
    ctx.scale(ratio, ratio);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (const mark of overview.marks) {
      const color = mark.color ?? theme.muted;
      ctx.globalAlpha = mark.kind === 'frame' ? 0.72 : 0.85;
      if (mark.kind === 'line') {
        const { origin, points } = mark;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo((origin.x + points[0] - left) * scale, (origin.y + points[1] - top) * scale);
        for (let i = 2; i < points.length; i += 2)
          ctx.lineTo(
            (origin.x + points[i] - left) * scale,
            (origin.y + points[i + 1] - top) * scale,
          );
        ctx.stroke();
      } else {
        const bounds = mark.bounds;
        const x = (bounds.left - left) * scale;
        const y = (bounds.top - top) * scale;
        const width = Math.max(1.5, (bounds.right - bounds.left) * scale);
        const height = Math.max(1.5, (bounds.bottom - bounds.top) * scale);
        if (mark.kind === 'frame') {
          ctx.strokeStyle = color;
          ctx.strokeRect(x, y, width, height);
        } else {
          ctx.fillStyle = color;
          ctx.fillRect(x, y, width, height);
        }
      }
    }
  }, [left, top, scale, overview.marks, theme.muted]);

  function center(x: number, y: number) {
    const state = useCanvasStore.getState();
    state.setStagePos({
      x: viewport.width / 2 - x * state.scale,
      y: viewport.height / 2 - y * state.scale,
    });
  }

  return (
    <section
      id={id}
      aria-label="Миникарта доски"
      className="absolute bottom-full right-0 mb-2 w-[234px] max-w-[calc(100vw-24px)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-xl"
    >
      <button
        type="button"
        aria-label="Навигация по миникарте"
        title="Клик или касание перемещает доску. Стрелки сдвигают область, Enter показывает центр."
        className="relative block aspect-[216/132] w-full cursor-crosshair touch-manipulation overflow-hidden rounded-lg bg-[var(--canvas)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        onClick={(event) => {
          if (event.detail === 0) {
            const bounds = overview.bounds ?? visible;
            center((bounds.left + bounds.right) / 2, (bounds.top + bounds.bottom) / 2);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          center(
            left + ((event.clientX - rect.left) / rect.width) * (MINIMAP_WIDTH / scale),
            top + ((event.clientY - rect.top) / rect.height) * (MINIMAP_HEIGHT / scale),
          );
        }}
        onKeyDown={(event) => {
          const direction = directions[event.key];
          if (!Array.isArray(direction) || event.ctrlKey || event.altKey || event.metaKey) return;
          event.preventDefault();
          const [dx, dy] = direction;
          center(
            (visible.left + visible.right + dx * (visible.right - visible.left)) / 2,
            (visible.top + visible.bottom + dy * (visible.bottom - visible.top)) / 2,
          );
        }}
      >
        <canvas
          ref={canvas}
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        />
        <span
          aria-hidden="true"
          className="minimap-viewport pointer-events-none absolute min-h-[3px] min-w-[3px] rounded-sm border-2 border-[var(--accent)] bg-[var(--accent-soft)]"
          style={{
            left: `${((visible.left - left) * scale * 100) / MINIMAP_WIDTH}%`,
            top: `${((visible.top - top) * scale * 100) / MINIMAP_HEIGHT}%`,
            width: `${((visible.right - visible.left) * scale * 100) / MINIMAP_WIDTH}%`,
            height: `${((visible.bottom - visible.top) * scale * 100) / MINIMAP_HEIGHT}%`,
          }}
        />
      </button>
    </section>
  );
}
