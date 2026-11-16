import { useId, useRef } from 'react';
import { Map } from 'lucide-react';
import { useCanvasStore } from '../stores/canvasStore';
import { BoardMinimap } from './BoardMinimap';

export function ZoomControls({
  showMinimap,
  onMinimapChange,
}: {
  showMinimap: boolean;
  onMinimapChange: (open: boolean) => void;
}) {
  const scale = useCanvasStore((state) => state.scale);
  const toggle = useRef<HTMLButtonElement>(null);
  const minimapId = useId();

  const zoomIn = () => useCanvasStore.getState().setScale(Math.min(scale * 1.2, 5));
  const zoomOut = () => useCanvasStore.getState().setScale(Math.max(scale / 1.2, 0.1));

  const resetZoom = () => {
    useCanvasStore.setState({ scale: 1, stagePos: { x: 0, y: 0 } });
  };

  return (
    <div
      className="absolute bottom-6 right-6 z-50 flex items-center bg-white rounded-xl shadow-lg border border-gray-200 p-1 max-[480px]:right-3"
      onKeyDown={(event) => {
        if (!showMinimap || event.key !== 'Escape') return;
        event.preventDefault();
        onMinimapChange(false);
        toggle.current?.focus();
      }}
    >
      {showMinimap && <BoardMinimap id={minimapId} />}
      <button
        onClick={zoomOut}
        aria-label="Уменьшить масштаб"
        className="w-10 h-10 flex items-center justify-center text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
      </button>

      <button
        onClick={resetZoom}
        className="px-3 h-10 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
        title="Сбросить масштаб"
      >
        {Math.round(scale * 100)}%
      </button>

      <button
        onClick={zoomIn}
        aria-label="Увеличить масштаб"
        className="w-10 h-10 flex items-center justify-center text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <line x1="12" y1="5" x2="12" y2="19"></line>
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
      </button>
      <button
        ref={toggle}
        type="button"
        aria-label="Миникарта"
        aria-expanded={showMinimap}
        aria-controls={showMinimap ? minimapId : undefined}
        title={showMinimap ? 'Свернуть миникарту' : 'Открыть миникарту'}
        className="grid h-10 w-10 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--accent-soft)] aria-expanded:bg-[var(--accent-soft)] aria-expanded:text-[var(--accent)]"
        onClick={() => onMinimapChange(!showMinimap)}
      >
        <Map size={17} aria-hidden="true" />
      </button>
    </div>
  );
}
