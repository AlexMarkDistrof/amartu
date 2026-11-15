import { useEffect, useRef, type PointerEvent } from 'react';
import { useCanvasStore } from '../stores/canvasStore';

export type Point = { x: number; y: number };
export type CanvasPointer = PointerEvent<HTMLDivElement>;

type Pinch = {
  center: Point;
  distance: number;
  scale: number;
  stagePos: Point;
};

function measure(points: Map<number, Point>) {
  const [first, second] = points.values();
  return {
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

export function zoomAt(scale: number, stagePos: Point, from: Point, to: Point, requested: number) {
  const next = Math.min(5, Math.max(0.1, requested));
  return {
    scale: next,
    stagePos: {
      x: to.x - ((from.x - stagePos.x) / scale) * next,
      y: to.y - ((from.y - stagePos.y) / scale) * next,
    },
  };
}

export function useCanvasPointers({
  begin,
  move,
  end,
  cancel,
  hover,
  leave,
}: {
  begin: (event: CanvasPointer, point: Point) => 'canvas' | 'transform';
  move: (event: CanvasPointer, point: Point) => void;
  end: (event: CanvasPointer, point: Point) => void;
  cancel: () => void;
  hover: (point: Point) => void;
  leave: () => void;
}) {
  const active = useRef<{ id: number; type: string; transform: boolean } | null>(null);
  const touches = useRef(new Map<number, Point>()).current;
  const pinching = useRef(false);
  const pinch = useRef<Pinch | null>(null);
  const cleanup = useRef({ cancel, leave });
  useEffect(() => {
    cleanup.current = { cancel, leave };
  }, [cancel, leave]);
  useEffect(() => {
    const reset = () => {
      if (active.current) cleanup.current.cancel();
      active.current = null;
      touches.clear();
      pinching.current = false;
      pinch.current = null;
      cleanup.current.leave();
    };
    window.addEventListener('blur', reset);
    return () => window.removeEventListener('blur', reset);
  }, [touches]);

  function position(event: CanvasPointer) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function startPinch() {
    const { scale, stagePos } = useCanvasStore.getState();
    pinch.current = touches.size < 2 ? null : { ...measure(touches), scale, stagePos };
  }

  function release(event: CanvasPointer, cancelled: boolean) {
    if (touches.delete(event.pointerId) && pinching.current) {
      pinching.current = touches.size > 0;
      startPinch();
      leave();
      return;
    }
    if (active.current?.id !== event.pointerId) return;
    const { transform, type } = active.current;
    active.current = null;
    if (cancelled) cancel();
    else if (!transform) end(event, position(event));
    if (type === 'touch' || cancelled) leave();
  }

  return {
    onPointerDown(event: CanvasPointer) {
      if (event.button !== 0 && event.button !== 2) return;
      if (active.current?.id === event.pointerId) return;
      const point = position(event);
      if (event.pointerType === 'touch') {
        if (active.current && active.current.type !== 'touch') return;
        touches.set(event.pointerId, point);
        if (touches.size > 1 || pinching.current) {
          if (active.current) cancel();
          active.current = null;
          pinching.current = true;
          startPinch();
          leave();
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          return;
        }
      } else if (active.current || pinching.current) {
        return;
      }

      const transform = begin(event, point) === 'transform';
      active.current = { id: event.pointerId, type: event.pointerType, transform };
      if (transform && event.target instanceof Element) {
        event.target.setPointerCapture(event.pointerId);
      } else {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    },
    onPointerMove(event: CanvasPointer) {
      const point = position(event);
      if (pinching.current) {
        if (!touches.has(event.pointerId)) return;
        touches.set(event.pointerId, point);
        const start = pinch.current;
        if (!start) return;
        const { center, distance } = measure(touches);
        useCanvasStore.setState(
          zoomAt(
            start.scale,
            start.stagePos,
            start.center,
            center,
            start.scale * (distance / Math.max(1, start.distance)),
          ),
        );
        return;
      }
      if (touches.has(event.pointerId)) touches.set(event.pointerId, point);
      if (active.current?.id === event.pointerId) {
        if (!active.current.transform) move(event, point);
      } else if (!active.current && event.pointerType !== 'touch') {
        hover(point);
      }
    },
    onPointerUp: (event: CanvasPointer) => release(event, false),
    onPointerCancel: (event: CanvasPointer) => release(event, true),
    onLostPointerCapture: (event: CanvasPointer) => release(event, true),
    onPointerLeave: () => {
      if (!active.current) leave();
    },
    onTouchStartCapture(event: React.TouchEvent<HTMLDivElement>) {
      // #ENG Konva starts a transform for each changed touch unless the gesture is already a pinch.
      // #RU Во время щипка не даём Konva начать трансформацию по новому касанию.
      if (event.touches.length > 1) event.stopPropagation();
    },
  };
}
