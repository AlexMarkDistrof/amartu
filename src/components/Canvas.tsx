// #ENG Keep drawing previews local and commit completed gestures to Yjs.
// #RU Превью рисования остаётся локальным, завершённые действия записываются в Yjs.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Arrow as ArrowNode } from 'konva/lib/shapes/Arrow';
import type { Layer as LayerNode } from 'konva/lib/Layer';
import type { KonvaEventObject, Node } from 'konva/lib/Node';
import type { Stage as StageNode } from 'konva/lib/Stage';
import type { Transformer as TransformerNode } from 'konva/lib/shapes/Transformer';
import {
  Stage,
  Layer,
  Rect,
  Text,
  Group,
  Shape,
  Transformer,
  Arrow,
  Line,
  Ellipse,
} from 'react-konva';
import { useCanvasStore } from '../stores/canvasStore';
import type { CanvasObject } from '../types';
import { generateUUID } from '../utils/uuid';
import { objectsMap, undoManager, awareness, ydoc } from '../lib/yjs';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import {
  useCanvasPointers,
  zoomAt,
  type CanvasPointer,
  type Point,
} from '../hooks/useCanvasPointers';
import { connectorPoints } from '../lib/connectors.js';
import { moveObjects, moveSelection, type MoveSelection } from '../lib/board-move.js';
import { ignoresBoardShortcut } from '../lib/board-keyboard';
import { useTheme } from './ThemeProvider';

const CURSOR_SYNC_INTERVAL = 50;
const DRAG_THRESHOLD = 5;

type DragGesture = MoveSelection & { anchorId: string; delta: Point };
type ShapeTool = 'rect' | 'circle' | 'triangle' | 'frame';
type Gesture =
  | { kind: 'pan'; origin: Point; moved: boolean; contextMenu: boolean }
  | { kind: 'select' }
  | { kind: 'move'; id: string; drag: DragGesture | null }
  | { kind: 'note'; tool: 'sticky' | 'text'; moved: boolean }
  | { kind: 'pen'; points: number[] }
  | { kind: 'arrow'; startId?: string }
  | { kind: 'shape'; tool: ShapeTool };

type CanvasGesture = Gesture & { screenStart: Point; start: Point };

function boundsBetween(start: Point, end: Point) {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    w: Math.abs(end.x - start.x),
    h: Math.abs(end.y - start.y),
  };
}

function canvasPoint(point: Point) {
  const { scale, stagePos } = useCanvasStore.getState();
  return { x: (point.x - stagePos.x) / scale, y: (point.y - stagePos.y) / scale };
}

function movement(gesture: CanvasGesture, point: Point) {
  return Math.hypot(point.x - gesture.screenStart.x, point.y - gesture.screenStart.y);
}

const BackgroundGrid = ({ width, height }: { width: number; height: number }) => {
  const { theme } = useTheme();
  const { scale, stagePos } = useCanvasStore();
  return (
    <Layer listening={false}>
      <Shape
        sceneFunc={(ctx) => {
          const step = 20 * Math.max(1, Math.ceil(0.5 / scale));
          const startX = -stagePos.x / scale;
          const startY = -stagePos.y / scale;
          const endX = startX + width / scale;
          const endY = startY + height / scale;
          const firstX = Math.floor(startX / step) * step;
          const firstY = Math.floor(startY / step) * step;
          ctx.beginPath();
          ctx.fillStyle = theme.grid;
          for (let x = firstX; x < endX; x += step) {
            for (let y = firstY; y < endY; y += step) {
              ctx.moveTo(x, y);
              ctx.arc(x, y, 1.5 / scale, 0, Math.PI * 2);
            }
          }
          ctx.fill();
        }}
      />
    </Layer>
  );
};

export function Canvas({ readOnly = false }: { readOnly?: boolean }) {
  const { theme } = useTheme();
  const objects = useCanvasObjects();
  const renderOrder = useMemo(
    () => [...objects].sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame')),
    [objects],
  );
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const [drawingArrow, setDrawingArrow] = useState<number[] | null>(null);
  const [drawingPen, setDrawingPen] = useState<number[] | null>(null);
  const [drawingShape, setDrawingShape] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    type: ShapeTool;
  } | null>(null);
  const [selectionRect, setSelectionRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const stageRef = useRef<StageNode>(null);
  const objectLayerRef = useRef<LayerNode>(null);
  const transformerRef = useRef<TransformerNode>(null);
  const gestureRef = useRef<CanvasGesture | null>(null);
  const previousTap = useRef<{ id: string; type: string; time: number; point: Point } | null>(null);

  function targetObject(target: Node | null) {
    for (let node = target; node && node !== stageRef.current; node = node.getParent()) {
      const object = objectsMap.get(node.id());
      if (object) return object;
    }
  }

  function bindingAt(point: Point) {
    const object = targetObject(stageRef.current?.getIntersection(point) ?? null);
    if (object && object.type !== 'arrow' && object.type !== 'pen') return object.id;
  }

  const pendingCursor = useRef<{ x: number; y: number } | null>(null);
  const cursorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    scale,
    stagePos,
    tool,
    selectedIds,
    select,
    editingId,
    setEditingId,
    clipboard,
    setClipboard,
    setContextMenu,
    shapeColor,
    penColor,
    penWidth,
    penOpacity,
  } = useCanvasStore();

  useEffect(() => {
    const handleResize = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(
    () => () => {
      if (cursorTimer.current) clearTimeout(cursorTimer.current);
      awareness.setLocalStateField('cursor', null);
    },
    [],
  );

  useEffect(() => {
    if (transformerRef.current && stageRef.current) {
      if (selectedIds.length === 1) {
        const node = stageRef.current.findOne('#' + selectedIds[0]);
        const className = node?.getClassName();
        const obj = objectsMap.get(selectedIds[0]);

        if (
          node &&
          !readOnly &&
          tool === 'select' &&
          className !== 'Arrow' &&
          className !== 'Line' &&
          !obj?.isLocked
        ) {
          transformerRef.current.nodes([node]);
        } else {
          transformerRef.current.nodes([]);
        }
      } else {
        transformerRef.current.nodes([]);
      }
      transformerRef.current.getLayer()?.batchDraw();
    }
  }, [selectedIds, objects, tool, readOnly]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (readOnly || editingId || ignoresBoardShortcut(e) || gestureRef.current) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length > 0) {
        selectedIds.forEach((id) => {
          const obj = objectsMap.get(id);
          if (obj && !obj.isLocked) objectsMap.delete(id);
        });
        select([]);
      }

      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) undoManager.redo();
          else undoManager.undo();
        }
        if (e.code === 'KeyC' && selectedIds.length === 1) {
          const obj = objectsMap.get(selectedIds[0]);
          if (obj && !obj.isLocked) setClipboard(obj);
        }
        if (e.code === 'KeyV' && clipboard) {
          const maxZ = objects.length > 0 ? Math.max(...objects.map((o) => o.zIndex)) : 0;
          const newObj = {
            ...clipboard,
            id: generateUUID(),
            x: clipboard.x + 20,
            y: clipboard.y + 20,
            zIndex: maxZ + 1,
            isLocked: false,
          };
          objectsMap.set(newObj.id, newObj);
          select([newObj.id]);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedIds, select, editingId, clipboard, setClipboard, objects, readOnly]);

  function publishCursor(screen: Point) {
    pendingCursor.current = canvasPoint(screen);
    if (!cursorTimer.current) {
      cursorTimer.current = setTimeout(() => {
        if (pendingCursor.current) awareness.setLocalStateField('cursor', pendingCursor.current);
        pendingCursor.current = null;
        cursorTimer.current = null;
      }, CURSOR_SYNC_INTERVAL);
    }
  }

  function clearCursor() {
    if (cursorTimer.current) clearTimeout(cursorTimer.current);
    cursorTimer.current = null;
    pendingCursor.current = null;
    awareness.setLocalStateField('cursor', null);
  }

  function beginGesture(event: CanvasPointer, screenStart: Point): 'canvas' | 'transform' {
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body)
      document.activeElement.blur();
    const state = useCanvasStore.getState();
    const target = stageRef.current?.getIntersection(screenStart) ?? null;
    const transformer = transformerRef.current;
    if (
      !readOnly &&
      tool === 'select' &&
      event.button === 0 &&
      transformer &&
      target?.hasName('_anchor') &&
      transformer.isAncestorOf(target)
    ) {
      previousTap.current = null;
      return 'transform';
    }

    const object = targetObject(target);
    const start = canvasPoint(screenStart);
    let gesture: Gesture | undefined;
    if (event.button === 2 || (readOnly && event.pointerType !== 'mouse')) {
      gesture = {
        kind: 'pan',
        origin: state.stagePos,
        moved: false,
        contextMenu: event.button === 2,
      };
    } else if (!readOnly) {
      if (tool === 'select') {
        if (object) gesture = { kind: 'move', id: object.id, drag: null };
        else if (event.pointerType === 'touch')
          gesture = { kind: 'pan', origin: state.stagePos, moved: false, contextMenu: false };
        else {
          select([]);
          gesture = { kind: 'select' };
        }
      } else if (tool === 'pen') {
        gesture = { kind: 'pen', points: [start.x, start.y] };
      } else if (tool === 'arrow') {
        gesture = { kind: 'arrow', startId: bindingAt(screenStart) };
      } else if (!target || object?.type === 'frame') {
        if (tool === 'sticky' || tool === 'text') gesture = { kind: 'note', tool, moved: false };
        if (tool === 'rect' || tool === 'circle' || tool === 'triangle' || tool === 'frame')
          gesture = { kind: 'shape', tool };
      }
    }

    if (gesture?.kind !== 'move') previousTap.current = null;
    gestureRef.current = gesture ? { ...gesture, screenStart, start } : null;
    return 'canvas';
  }

  function moveGesture(event: CanvasPointer, screen: Point) {
    publishCursor(screen);
    const gesture = gestureRef.current;
    if (!gesture) return;
    const point = canvasPoint(screen);
    const dx = point.x - gesture.start.x;
    const dy = point.y - gesture.start.y;

    switch (gesture.kind) {
      case 'pan':
        gesture.moved ||= movement(gesture, screen) >= DRAG_THRESHOLD;
        if (gesture.moved) {
          useCanvasStore.getState().setStagePos({
            x: gesture.origin.x + screen.x - gesture.screenStart.x,
            y: gesture.origin.y + screen.y - gesture.screenStart.y,
          });
        }
        break;
      case 'select':
        setSelectionRect(boundsBetween(gesture.start, point));
        break;
      case 'move': {
        if (!gesture.drag && movement(gesture, screen) < DRAG_THRESHOLD) break;
        previousTap.current = null;
        const object = objectsMap.get(gesture.id);
        if (!object || object.isLocked) break;
        gesture.drag ??= {
          ...moveSelection(gesture.id, useCanvasStore.getState().selectedIds, objectsMap),
          anchorId: gesture.id,
          delta: { x: 0, y: 0 },
        };
        gesture.drag.delta = { x: dx, y: dy };
        previewDrag(gesture.drag, moveObjects(gesture.drag, objectsMap, gesture.drag.delta));
        break;
      }
      case 'note':
        gesture.moved ||= movement(gesture, screen) >= DRAG_THRESHOLD;
        break;
      case 'pen': {
        const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const sample of samples) {
          const position = canvasPoint({
            x: screen.x + sample.clientX - event.clientX,
            y: screen.y + sample.clientY - event.clientY,
          });
          appendPenPoint(gesture.points, position);
        }
        appendPenPoint(gesture.points, point);
        setDrawingPen(gesture.points.slice());
        break;
      }
      case 'arrow':
        setDrawingArrow([gesture.start.x, gesture.start.y, point.x, point.y]);
        break;
      case 'shape':
        setDrawingShape({ ...gesture.start, w: dx, h: dy, type: gesture.tool });
        break;
    }
  }

  function appendPenPoint(points: number[], point: Point) {
    const lastX = points[points.length - 2];
    const lastY = points[points.length - 1];
    if (points.length < 200000 && (point.x !== lastX || point.y !== lastY))
      points.push(point.x, point.y);
  }

  function clearPreview() {
    setSelectionRect(null);
    setDrawingPen(null);
    setDrawingArrow(null);
    setDrawingShape(null);
  }

  function cancelGesture() {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    previousTap.current = null;
    if (gesture?.kind === 'move' && gesture.drag) previewDrag(gesture.drag, new Map());
    transformerRef.current?.stopTransform();
    clearPreview();
  }

  function tapObject(id: string, event: CanvasPointer, screen: Point) {
    const object = objectsMap.get(id);
    if (!object) return;
    const previous = previousTap.current;
    if (
      !event.shiftKey &&
      !object.isLocked &&
      object.type !== 'arrow' &&
      object.type !== 'pen' &&
      previous?.id === id &&
      previous.type === event.pointerType &&
      event.timeStamp - previous.time < 450 &&
      Math.hypot(previous.point.x - screen.x, previous.point.y - screen.y) < 24
    ) {
      previousTap.current = null;
      // #ENG Focus the editor within the tap so mobile browsers can open the software keyboard.
      // #RU Поле получает фокус в обработчике касания, чтобы браузер мог открыть экранную клавиатуру.
      flushSync(() => {
        select([id]);
        setEditingId(id);
      });
      return;
    }
    previousTap.current = event.shiftKey
      ? null
      : { id, type: event.pointerType, time: event.timeStamp, point: screen };
    const ids = useCanvasStore.getState().selectedIds;
    select(
      event.shiftKey ? (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]) : [id],
    );
  }

  function completeGesture(event: CanvasPointer, screen: Point) {
    const gesture = gestureRef.current;
    if (!gesture) return;
    gestureRef.current = null;
    clearPreview();

    const { start } = gesture;
    const point = canvasPoint(screen);
    const distance = movement(gesture, screen);
    const state = useCanvasStore.getState();

    if (gesture.kind === 'pan') {
      const moved = gesture.moved || distance >= DRAG_THRESHOLD;
      if (moved) {
        state.setStagePos({
          x: gesture.origin.x + screen.x - gesture.screenStart.x,
          y: gesture.origin.y + screen.y - gesture.screenStart.y,
        });
      } else if (!readOnly && gesture.contextMenu) {
        const target = targetObject(stageRef.current?.getIntersection(screen) ?? null);
        if (!target) select([]);
        else if (!state.selectedIds.includes(target.id)) select([target.id]);
        setContextMenu({ x: event.clientX, y: event.clientY });
      } else if (!readOnly) {
        select([]);
      }
      return;
    }

    if (readOnly) return;
    if (gesture.kind === 'select') {
      if (distance < DRAG_THRESHOLD) return;
      const region = boundsBetween(start, point);
      select(
        objects
          .filter(
            (object) =>
              !(
                object.x > region.x + region.w ||
                object.x + object.width < region.x ||
                object.y > region.y + region.h ||
                object.y + object.height < region.y
              ),
          )
          .map((object) => object.id),
      );
      return;
    }

    if (gesture.kind === 'move') {
      if (gesture.drag) {
        gesture.drag.delta = { x: point.x - start.x, y: point.y - start.y };
        commitDrag(gesture.drag);
      } else if (distance < DRAG_THRESHOLD) {
        tapObject(gesture.id, event, screen);
      }
      return;
    }

    let shape: Omit<CanvasObject, 'id' | 'zIndex'>;
    switch (gesture.kind) {
      case 'note':
        if (gesture.moved || distance >= DRAG_THRESHOLD) return;
        shape = {
          ...start,
          type: gesture.tool,
          width: gesture.tool === 'sticky' ? 150 : 200,
          height: gesture.tool === 'sticky' ? 150 : 50,
          text: gesture.tool === 'sticky' ? 'Заметка' : 'Текст',
          color: gesture.tool === 'sticky' ? state.stickyColor : 'transparent',
        };
        break;
      case 'shape': {
        const region = boundsBetween(start, point);
        const isDrag = distance > 10;
        shape = {
          x: isDrag ? region.x : start.x,
          y: isDrag ? region.y : start.y,
          type: gesture.tool,
          width: isDrag ? region.w : gesture.tool === 'frame' ? 600 : 120,
          height: isDrag ? region.h : gesture.tool === 'frame' ? 400 : 120,
          color: gesture.tool === 'frame' ? '#ffffff' : state.shapeColor,
          ...(gesture.tool === 'frame' && { text: 'Фрейм' }),
        };
        break;
      }
      case 'pen':
        appendPenPoint(gesture.points, point);
        if (gesture.points.length < 4) return;
        shape = {
          ...start,
          type: 'pen',
          width: 0,
          height: 0,
          color: state.penColor,
          strokeWidth: state.penWidth,
          opacity: state.penOpacity,
          points: gesture.points.map((value, index) => value - (index % 2 ? start.y : start.x)),
        };
        break;
      case 'arrow': {
        if (distance <= 10) return;
        const endId = bindingAt(screen);
        shape = {
          ...start,
          type: 'arrow',
          width: 0,
          height: 0,
          color: '#3b82f6',
          points: [0, 0, point.x - start.x, point.y - start.y],
          ...(gesture.startId &&
            objectsMap.has(gesture.startId) && { startObjectId: gesture.startId }),
          ...(endId && endId !== gesture.startId && { endObjectId: endId }),
        };
        break;
      }
    }

    const id = generateUUID();
    let zIndex = -1;
    for (const object of objectsMap.values()) zIndex = Math.max(zIndex, object.zIndex);
    undoManager.stopCapturing();
    objectsMap.set(id, { ...shape, id, zIndex: zIndex + 1 });
    undoManager.stopCapturing();
  }

  const pointerHandlers = useCanvasPointers({
    begin: beginGesture,
    move: moveGesture,
    end: completeGesture,
    cancel: cancelGesture,
    hover: publishCursor,
    leave: clearCursor,
  });

  function previewDrag(gesture: DragGesture, updates: Map<string, CanvasObject>) {
    const layer = objectLayerRef.current;
    if (!layer) return;
    const previewObjects = { get: (id: string) => updates.get(id) ?? objectsMap.get(id) };
    for (const node of layer.getChildren()) {
      const object = previewObjects.get(node.id());
      if (!object) continue;
      const isMoving = gesture.movingIds.has(object.id);
      if (isMoving) node.position({ x: object.x, y: object.y });
      if (
        object.type === 'arrow' &&
        (isMoving ||
          (object.startObjectId && gesture.movingIds.has(object.startObjectId)) ||
          (object.endObjectId && gesture.movingIds.has(object.endObjectId)))
      ) {
        (node as ArrowNode).points(connectorPoints(object, previewObjects));
      }
    }
  }

  function canMove(gesture: DragGesture) {
    const anchor = objectsMap.get(gesture.anchorId);
    return anchor && !anchor.isLocked && !readOnly && tool === 'select';
  }

  useLayoutEffect(() => {
    const gesture = gestureRef.current;
    if (gesture?.kind !== 'move' || !gesture.drag) return;
    if (canMove(gesture.drag)) {
      previewDrag(gesture.drag, moveObjects(gesture.drag, objectsMap, gesture.drag.delta));
    } else {
      cancelGesture();
    }
  }, [objects, readOnly, tool]);

  useLayoutEffect(() => {
    cancelGesture();
  }, [tool, readOnly]);

  function commitDrag(gesture: DragGesture) {
    if (!canMove(gesture)) {
      previewDrag(gesture, new Map());
      return;
    }
    const updates = moveObjects(gesture, objectsMap, gesture.delta);
    previewDrag(gesture, updates);
    if (!updates.size) return;
    // #ENG One completed gesture is one history entry and one shared update.
    // #RU Завершённое перемещение создаёт одну запись истории и одно общее обновление.
    undoManager.stopCapturing();
    ydoc.transact(() => updates.forEach((object, id) => objectsMap.set(id, object)));
    undoManager.stopCapturing();
  }

  const handleTransformEnd = (id: string, e: KonvaEventObject<Event>) => {
    const node = e.target;
    const obj = objectsMap.get(id);
    if (!obj) return;

    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);

    if (!e.evt || readOnly || obj.isLocked) {
      node.position({ x: obj.x, y: obj.y });
      node.rotation(obj.rotation || 0);
      return;
    }

    undoManager.stopCapturing();
    objectsMap.set(id, {
      ...obj,
      x: node.x(),
      y: node.y(),
      rotation: obj.type === 'frame' ? 0 : node.rotation(),
      width: Math.max(20, obj.width * scaleX),
      height: Math.max(20, obj.height * scaleY),
    });
    undoManager.stopCapturing();
  };

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    if (gestureRef.current || transformerRef.current?.isTransforming()) return;
    const point = stageRef.current?.getPointerPosition();
    if (!point) return;
    const { scale, stagePos } = useCanvasStore.getState();
    const factor = e.evt.deltaY > 0 ? 1 / 1.05 : 1.05;
    useCanvasStore.setState(zoomAt(scale, stagePos, point, point, scale * factor));
  };

  return (
    <div {...pointerHandlers} style={{ touchAction: 'none' }}>
      <Stage
        ref={stageRef}
        width={viewport.width}
        height={viewport.height}
        scaleX={scale}
        scaleY={scale}
        x={stagePos.x}
        y={stagePos.y}
        onWheel={handleWheel}
        onContextMenu={(e) => e.evt.preventDefault()}
        style={{ background: theme.canvas, cursor: tool === 'select' ? 'default' : 'crosshair' }}
      >
        <BackgroundGrid width={viewport.width} height={viewport.height} />

        <Layer ref={objectLayerRef}>
          {renderOrder.map((obj) => {
            const isSelected = selectedIds.includes(obj.id);

            if (obj.type === 'arrow') {
              return (
                <Arrow
                  key={obj.id}
                  id={obj.id}
                  x={obj.x}
                  y={obj.y}
                  points={connectorPoints(obj, objectsMap)}
                  stroke={isSelected ? theme.canvasAccent : obj.color}
                  fill={isSelected ? theme.canvasAccent : obj.color}
                  strokeWidth={3}
                  pointerLength={10}
                  pointerWidth={10}
                />
              );
            }

            if (obj.type === 'pen') {
              return (
                <Line
                  key={obj.id}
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
              <Group
                key={obj.id}
                id={obj.id}
                x={obj.x}
                y={obj.y}
                rotation={obj.rotation}
                onTransformEnd={(e) => handleTransformEnd(obj.id, e)}
              >
                {obj.type === 'frame' && (
                  <>
                    <Rect
                      width={obj.width}
                      height={obj.height}
                      fill={obj.color}
                      stroke={isSelected ? theme.canvasAccent : '#94a3b8'}
                      strokeWidth={1 / scale}
                      cornerRadius={4}
                    />
                    <Text
                      y={-28}
                      width={obj.width}
                      text={editingId === obj.id ? '' : obj.text || 'Фрейм'}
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
                    stroke={isSelected ? theme.canvasAccent : undefined}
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
                      isSelected
                        ? theme.canvasAccent
                        : obj.isTransparent
                          ? obj.strokeColor || '#94a3b8'
                          : 'transparent'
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
                      isSelected
                        ? theme.canvasAccent
                        : obj.isTransparent
                          ? obj.strokeColor || '#94a3b8'
                          : 'transparent'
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
                      isSelected
                        ? theme.canvasAccent
                        : obj.isTransparent
                          ? obj.strokeColor || '#94a3b8'
                          : 'transparent'
                    }
                    strokeWidth={obj.isTransparent ? obj.strokeWidth || 2 : isSelected ? 2 : 0}
                  />
                )}

                {obj.type !== 'frame' &&
                  (obj.text || obj.type === 'text') &&
                  editingId !== obj.id && (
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
                      <Rect
                        key={tag}
                        x={i * 50}
                        width={45}
                        height={16}
                        fill="#e5e7eb"
                        cornerRadius={8}
                      />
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
          })}

          {drawingShape && (
            <Rect
              listening={false}
              x={Math.min(drawingShape.x, drawingShape.x + drawingShape.w)}
              y={Math.min(drawingShape.y, drawingShape.y + drawingShape.h)}
              width={Math.abs(drawingShape.w)}
              height={Math.abs(drawingShape.h)}
              fill={shapeColor}
              opacity={0.5}
              stroke={theme.canvasAccent}
              strokeWidth={1 / scale}
              cornerRadius={drawingShape.type === 'circle' ? 999 : 8}
            />
          )}

          {selectionRect && (
            <Rect
              x={selectionRect.x}
              y={selectionRect.y}
              width={selectionRect.w}
              height={selectionRect.h}
              fill="rgba(59, 130, 246, 0.1)"
              stroke={theme.canvasAccent}
              strokeWidth={1 / scale}
              listening={false}
            />
          )}

          {drawingArrow && (
            <Arrow
              listening={false}
              points={drawingArrow}
              stroke={theme.canvasAccent}
              fill={theme.canvasAccent}
              strokeWidth={3}
              pointerLength={10}
              pointerWidth={10}
              dash={[5, 5]}
            />
          )}
          {drawingPen && (
            <Line
              listening={false}
              points={drawingPen}
              stroke={penColor}
              strokeWidth={penWidth}
              opacity={penOpacity}
              tension={0.5}
              lineCap="round"
              lineJoin="round"
            />
          )}

          <Transformer
            ref={transformerRef}
            boundBoxFunc={(oldBox, newBox) =>
              newBox.width < 20 || newBox.height < 20 ? oldBox : newBox
            }
            rotateEnabled={objectsMap.get(selectedIds[0])?.type !== 'frame'}
            borderStroke={theme.canvasAccent}
            anchorStroke={theme.canvasAccent}
            anchorFill="#ffffff"
          />
        </Layer>
      </Stage>
    </div>
  );
}
