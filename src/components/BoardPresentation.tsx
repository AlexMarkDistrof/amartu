import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { frameViewport, presentationFrames } from '../lib/board-presentation';
import { useCanvasStore } from '../stores/canvasStore';
import { ModalDialog } from './ModalDialog';

export function BoardPresentation({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const objects = useCanvasObjects();
  const frames = presentationFrames(objects);
  const [frameId, setFrameId] = useState(() => {
    const selected = new Set(useCanvasStore.getState().selectedIds);
    return (frames.find((frame) => selected.has(frame.id)) ?? frames[0])?.id;
  });
  const index = Math.max(
    0,
    frames.findIndex((frame) => frame.id === frameId),
  );
  const frame = frames[index];
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const previous = useRef(useCanvasStore.getState());
  const camera = frame ? frameViewport(frame, viewport.width, viewport.height) : undefined;

  useLayoutEffect(() => {
    const { scale, stagePos, selectedIds, mindMapBranch } = previous.current;
    useCanvasStore.setState({ selectedIds: [], mindMapBranch: null });
    return () => useCanvasStore.setState({ scale, stagePos, selectedIds, mindMapBranch });
  }, []);

  useLayoutEffect(() => {
    function resize() {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    }
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useLayoutEffect(() => {
    if (frame) useCanvasStore.setState(frameViewport(frame, viewport.width, viewport.height));
  }, [frame?.id, frame?.x, frame?.y, frame?.width, frame?.height, viewport.width, viewport.height]);

  function go(next: number) {
    const target = frames[Math.max(0, Math.min(frames.length - 1, next))];
    if (target) setFrameId(target.id);
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="board-presentation theme-scope"
      onClose={onClose}
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.nativeEvent.isComposing
        )
          return;
        if (event.target instanceof HTMLSelectElement && event.key !== 'Escape') return;
        const destinations: Record<string, number> = {
          ArrowRight: index + 1,
          ArrowDown: index + 1,
          PageDown: index + 1,
          ArrowLeft: index - 1,
          ArrowUp: index - 1,
          PageUp: index - 1,
          Home: 0,
          End: frames.length - 1,
        };
        if (Object.prototype.hasOwnProperty.call(destinations, event.key)) {
          event.preventDefault();
          event.stopPropagation();
          go(destinations[event.key]);
        }
      }}
    >
      {frame && camera ? (
        <div
          className="presentation-mask"
          aria-hidden="true"
          style={{
            left: camera.stagePos.x + frame.x * camera.scale,
            top: camera.stagePos.y + frame.y * camera.scale,
            width: frame.width * camera.scale,
            height: frame.height * camera.scale,
          }}
        />
      ) : (
        <div className="presentation-empty" role="status">
          На доске больше нет фреймов.
        </div>
      )}
      <header className="presentation-header">
        <h2 id={titleId} className="sr-only">
          Презентация фреймов
        </h2>
        <p className="presentation-title" aria-live="polite" aria-atomic="true">
          {frame
            ? `${index + 1} / ${frames.length} · ${frame.text || 'Без названия'}`
            : 'Презентация завершена'}
        </p>
        <button
          type="button"
          className="icon-button"
          aria-label="Завершить презентацию"
          title="Завершить презентацию (Esc)"
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      {frame && (
        <nav className="presentation-navigation" aria-label="Навигация по фреймам">
          <button
            type="button"
            className="icon-button"
            aria-label="Предыдущий фрейм"
            title="Предыдущий фрейм (←)"
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <select
            className="field"
            aria-label="Фрейм презентации"
            value={frame.id}
            onChange={(event) => setFrameId(event.target.value)}
          >
            {frames.map((item, i) => (
              <option key={item.id} value={item.id}>
                {i + 1}. {item.text || 'Без названия'}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-button"
            aria-label="Следующий фрейм"
            title="Следующий фрейм (→)"
            disabled={index === frames.length - 1}
            onClick={() => go(index + 1)}
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </nav>
      )}
    </ModalDialog>
  );
}
