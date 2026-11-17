// #ENG Keep drawing previews local and commit completed gestures to Yjs.
// #RU Превью рисования остаётся локальным, завершённые действия записываются в Yjs.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Arrow as ArrowNode } from 'konva/lib/shapes/Arrow';
import type { Layer as LayerNode } from 'konva/lib/Layer';
import type { Group as GroupNode } from 'konva/lib/Group';
import type { KonvaEventObject, Node } from 'konva/lib/Node';
import type { Stage as StageNode } from 'konva/lib/Stage';
import type { Transformer as TransformerNode } from 'konva/lib/shapes/Transformer';
import { Stage, Layer, Group, Rect, Shape, Transformer, Arrow, Line } from 'react-konva';
import { useCanvasStore, useMindMapDrag } from '../stores/canvasStore';
import type { MindMapBranchRef } from '../stores/canvasStore';
import type { CanvasObject } from '../types';
import { generateUUID } from '../utils/uuid';
import {
  objectsMap,
  nextBoardZIndex,
  readBoardObject,
  undoManager,
  awareness,
  toggleCheckbox,
  ydoc,
  putBoardObject,
  removeBoardObject,
} from '../lib/yjs';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import {
  useCanvasPointers,
  zoomAt,
  type CanvasPointer,
  type Point,
} from '../hooks/useCanvasPointers';
import { connectorGeometry } from '../lib/connectors.js';
import { groupSelection, remapGroupIds } from '../lib/board-groups.js';
import { moveObjects, moveSelection, type MoveSelection } from '../lib/board-move.js';
import { ignoresBoardShortcut } from '../lib/board-keyboard';
import { useTheme } from './ThemeProvider';
import { BoardObject } from './BoardObject';
import { createMindMapObject } from '../lib/mind-map-object';
import { mindMapBounds, MIND_MAP_ROOT } from '../lib/mind-map.js';
import { syncConfig } from '../lib/config';

const CURSOR_SYNC_INTERVAL = 50;
const DRAG_THRESHOLD = 5;

type DragGesture = MoveSelection & { anchorId: string; delta: Point };
const shapeTools = ['rect', 'circle', 'triangle', 'diamond', 'frame'] as const;
type ShapeTool = (typeof shapeTools)[number];
type Gesture =
  | {
      kind: 'pan';
      origin: Point;
      moved: boolean;
      contextMenu: boolean;
      openViewer?: string;
      openMindMapLinks?: MindMapBranchRef;
    }
  | { kind: 'select' }
  | { kind: 'move'; id: string; drag: DragGesture | null }
  | { kind: 'note'; tool: 'sticky' | 'text' | 'checkbox' | 'mindmap'; moved: boolean }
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
  const objectsById = useMemo(
    () => new Map(objects.map((object) => [object.id, object])),
    [objects],
  );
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
    if (object && !['arrow', 'pen', 'mindmap', 'kanban'].includes(object.type)) return object.id;
  }

  const pendingCursor = useRef<{ x: number; y: number } | null>(null);
  const cursorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    scale,
    stagePos,
    tool,
    selectedIds,
    mindMapBranch,
    selectMindMapBranch,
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
        const obj = objectsMap.get(selectedIds[0]);

        if (
          node &&
          !readOnly &&
          tool === 'select' &&
          obj &&
          obj.type !== 'arrow' &&
          obj.type !== 'pen' &&
          obj.type !== 'mindmap' &&
          obj.type !== 'kanban' &&
          obj.type !== 'table' &&
          obj.type !== 'document' &&
          !obj.isLocked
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
        undoManager.stopCapturing();
        ydoc.transact(() =>
          selectedIds.forEach((id) => {
            const obj = objectsMap.get(id);
            if (obj && !obj.isLocked) removeBoardObject(id);
          }),
        );
        undoManager.stopCapturing();
        select([]);
      }

      if (
        e.key === ' ' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        e.target === document.body &&
        selectedIds.length === 1
      ) {
        const object = objectsMap.get(selectedIds[0]);
        if (object?.type === 'checkbox' && !object.isLocked) {
          e.preventDefault();
          if (!e.repeat) toggleCheckbox(object.id);
        }
      }

      if (e.ctrlKey || e.metaKey) {
        if (!e.altKey && (e.code === 'KeyZ' || (!e.code && e.key.toLowerCase() === 'z'))) {
          e.preventDefault();
          if (e.shiftKey) undoManager.redo();
          else undoManager.undo();
        }
        if (e.code === 'KeyC' && selectedIds.length) {
          const selection = new Set(selectedIds);
          const copy = objects.filter((object) => selection.has(object.id));
          if (
            copy.length &&
            copy.every(
              (item) =>
                !item.isLocked &&
                (item.type !== 'table' || item.table) &&
                (item.type !== 'document' || item.document),
            )
          )
            setClipboard(copy);
        }
        if (e.code === 'KeyV' && clipboard) {
          const nextZ = nextBoardZIndex(1);
          const ids = new Map(clipboard.map(({ id }) => [id, generateUUID()]));
          const groups = remapGroupIds(clipboard, generateUUID);
          const copies = clipboard.map((object, index) => ({
            ...object,
            id: ids.get(object.id)!,
            x: object.x + 20,
            y: object.y + 20,
            zIndex: nextZ + index,
            isLocked: false,
            groupId: object.groupId ? groups.get(object.groupId) : undefined,
            startObjectId: object.startObjectId
              ? (ids.get(object.startObjectId) ?? object.startObjectId)
              : undefined,
            endObjectId: object.endObjectId
              ? (ids.get(object.endObjectId) ?? object.endObjectId)
              : undefined,
            mindMapNodes: object.mindMapNodes?.map((node) => ({
              ...node,
              linkedObjectIds: node.linkedObjectIds?.map((target) => ids.get(target) ?? target),
            })),
          }));
          undoManager.stopCapturing();
          ydoc.transact(() => copies.forEach(putBoardObject));
          undoManager.stopCapturing();
          select(copies.map(({ id }) => id));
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
    const linkNodeId: unknown =
      object?.type === 'mindmap' && event.button === 0 && (readOnly || tool === 'select')
        ? target?.findAncestor('.mindmap-links', true)?.getAttr('nodeId')
        : undefined;
    const openMindMapLinks =
      object && typeof linkNodeId === 'string'
        ? { mapId: object.id, nodeId: linkNodeId }
        : undefined;
    const viewerObject =
      object && (object.type === 'kanban' || object.type === 'table' || object.type === 'document')
        ? object.id
        : undefined;
    const start = canvasPoint(screenStart);
    let gesture: Gesture | undefined;
    if (
      event.button === 2 ||
      openMindMapLinks ||
      (readOnly && (event.pointerType !== 'mouse' || viewerObject))
    ) {
      gesture = {
        kind: 'pan',
        origin: state.stagePos,
        moved: false,
        contextMenu: event.button === 2,
        openViewer: readOnly && event.button === 0 ? viewerObject : undefined,
        openMindMapLinks,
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
        if (tool === 'sticky' || tool === 'text' || tool === 'checkbox' || tool === 'mindmap')
          gesture = { kind: 'note', tool, moved: false };
        const shape = shapeTools.find((type) => type === tool);
        if (shape) gesture = { kind: 'shape', tool: shape };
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
        if (!gesture.drag) {
          const currentSelection = useCanvasStore.getState().selectedIds;
          const selection = groupSelection(
            currentSelection.includes(gesture.id) ? currentSelection : [gesture.id],
            objects,
          );
          gesture.drag = {
            ...moveSelection(gesture.id, selection, objectsMap, objects),
            anchorId: gesture.id,
            delta: { x: 0, y: 0 },
          };
          if (
            selection.length !== currentSelection.length ||
            !currentSelection.includes(gesture.id)
          )
            select(selection);
        }
        gesture.drag.delta = { x: dx, y: dy };
        previewDrag(
          gesture.drag,
          moveObjects(gesture.drag, objectsMap, gesture.drag.delta, objectsById),
        );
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
    const target = stageRef.current?.getIntersection(screen);
    const selection = groupSelection([id], objects);
    const lastTap = previousTap.current;
    const doubleObjectTap =
      lastTap?.id === id &&
      lastTap.type === event.pointerType &&
      event.timeStamp - lastTap.time < 450 &&
      Math.hypot(lastTap.point.x - screen.x, lastTap.point.y - screen.y) < 24;
    if (
      object.type === 'mindmap' &&
      !event.shiftKey &&
      !object.isLocked &&
      (selection.length < 2 || doubleObjectTap)
    ) {
      const prefix = `${id}:branch:`;
      const branch = target?.findAncestor('.mindmap-branch', true)?.id();
      const nodeId = branch?.startsWith(prefix) ? branch.slice(prefix.length) : MIND_MAP_ROOT;
      const previous = previousTap.current;
      const selected = useCanvasStore.getState().mindMapBranch;
      if (
        previous &&
        selected?.mapId === id &&
        selected.nodeId === nodeId &&
        previous.id === branch &&
        previous.type === event.pointerType &&
        event.timeStamp - previous.time < 450 &&
        Math.hypot(previous.point.x - screen.x, previous.point.y - screen.y) < 24
      ) {
        flushSync(() => selectMindMapBranch(id, nodeId));
        const input = document.getElementById('mindmap-branch-title');
        if (input instanceof HTMLInputElement) input.select();
        previousTap.current = null;
      } else {
        selectMindMapBranch(id, nodeId);
        previousTap.current = {
          id: branch ?? id,
          type: event.pointerType,
          time: event.timeStamp,
          point: screen,
        };
      }
      return;
    }
    if (
      object.type === 'checkbox' &&
      !object.isLocked &&
      !event.shiftKey &&
      target?.hasName('checkbox-hit') &&
      targetObject(target)?.id === id
    ) {
      previousTap.current = null;
      toggleCheckbox(id);
      return;
    }
    if (
      !event.shiftKey &&
      !object.isLocked &&
      object.type !== 'arrow' &&
      object.type !== 'pen' &&
      object.type !== 'mindmap' &&
      object.type !== 'image' &&
      doubleObjectTap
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
      event.shiftKey
        ? ids.includes(id)
          ? ids.filter((item) => !selection.includes(item))
          : [...new Set([...ids, ...selection])]
        : selection,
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
      } else if (gesture.openMindMapLinks) {
        state.setMindMapLinks(gesture.openMindMapLinks);
      } else if (readOnly && gesture.openViewer) {
        state.setEditingId(gesture.openViewer);
      } else if (!readOnly && gesture.contextMenu) {
        const target = targetObject(stageRef.current?.getIntersection(screen) ?? null);
        if (!target) select([]);
        else if (!state.selectedIds.includes(target.id))
          select(groupSelection([target.id], objects));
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
        groupSelection(
          objects
            .filter((object) => {
              const { left, right, top, bottom } =
                object.type === 'mindmap'
                  ? mindMapBounds(object)
                  : {
                      left: object.x,
                      right: object.x + object.width,
                      top: object.y,
                      bottom: object.y + object.height,
                    };
              return (
                left <= region.x + region.w &&
                right >= region.x &&
                top <= region.y + region.h &&
                bottom >= region.y
              );
            })
            .map((object) => object.id),
          objects,
        ),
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
        if (gesture.tool === 'mindmap') {
          shape = createMindMapObject(start.x, start.y);
          break;
        }
        shape = {
          ...start,
          type: gesture.tool,
          ...(gesture.tool === 'checkbox'
            ? { width: 224, height: 42, text: 'Задача', color: '#3d638e', checked: false }
            : {
                width: gesture.tool === 'sticky' ? 150 : 200,
                height: gesture.tool === 'sticky' ? 150 : 50,
                text: gesture.tool === 'sticky' ? 'Заметка' : 'Текст',
                color: gesture.tool === 'sticky' ? state.stickyColor : 'transparent',
              }),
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
    const zIndex = nextBoardZIndex();
    undoManager.stopCapturing();
    ydoc.transact(() => putBoardObject({ ...shape, id, zIndex }));
    undoManager.stopCapturing();
    if (shape.type === 'mindmap') {
      state.setTool('select');
      state.selectMindMapBranch(id, MIND_MAP_ROOT);
    }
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
    const { selectedIds } = useCanvasStore.getState();
    const moved = selectedIds.length === 1 ? updates.get(selectedIds[0]) : undefined;
    const preview = useMindMapDrag.getState().position;
    if (moved?.type === 'mindmap') {
      const { id, x, y } = moved;
      if (preview?.id !== id || preview.x !== x || preview.y !== y)
        useMindMapDrag.setState({ position: { id, x, y } });
    } else if (preview) useMindMapDrag.setState({ position: null });
    const layer = objectLayerRef.current;
    if (!layer) return;
    const previewObjects = {
      get: (id: string) => {
        const object = objectsById.get(id);
        const moved = updates.get(id);
        return object && moved
          ? { ...object, ...moved, width: object.width, height: object.height }
          : (moved ?? object);
      },
    };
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
        const group = node as GroupNode;
        const { points, label } = connectorGeometry(object, previewObjects);
        group.findOne<ArrowNode>('.connector-path')?.points(points);
        group.findOne('.connector-label')?.position(label);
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
      previewDrag(
        gesture.drag,
        moveObjects(gesture.drag, objectsMap, gesture.drag.delta, objectsById),
      );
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
    const updates = moveObjects(gesture, objectsMap, gesture.delta, objectsById);
    previewDrag(gesture, updates);
    if (!updates.size) return;
    // #ENG One completed gesture is one history entry and one shared update.
    // #RU Завершённое перемещение создаёт одну запись истории и одно общее обновление.
    undoManager.stopCapturing();
    ydoc.transact(() => updates.forEach((object, id) => objectsMap.set(id, object)));
    undoManager.stopCapturing();
    if (useMindMapDrag.getState().position) useMindMapDrag.setState({ position: null });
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
          {renderOrder.map((obj) => (
            <BoardObject
              key={obj.id}
              object={obj}
              objects={objectsById}
              boardId={syncConfig.managed ? syncConfig.boardId : undefined}
              scale={scale}
              accent={selectedIds.includes(obj.id) ? theme.canvasAccent : undefined}
              editing={editingId === obj.id}
              showMindMapLinks={readOnly || tool === 'select'}
              mindMapBranch={
                selectedIds.length === 1 && selectedIds[0] === obj.id
                  ? (mindMapBranch?.nodeId ?? MIND_MAP_ROOT)
                  : undefined
              }
              onTransformEnd={(event) => handleTransformEnd(obj.id, event)}
            />
          ))}

          {drawingShape && (
            <Group listening={false} opacity={0.5}>
              <BoardObject
                object={{
                  id: 'drawing-shape',
                  type: drawingShape.type,
                  x: Math.min(drawingShape.x, drawingShape.x + drawingShape.w),
                  y: Math.min(drawingShape.y, drawingShape.y + drawingShape.h),
                  width: Math.abs(drawingShape.w),
                  height: Math.abs(drawingShape.h),
                  zIndex: 0,
                  color: drawingShape.type === 'frame' ? '#ffffff' : shapeColor,
                }}
                objects={objectsById}
                accent={theme.canvasAccent}
                scale={scale}
              />
            </Group>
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
            enabledAnchors={
              objectsMap.get(selectedIds[0])?.type === 'image'
                ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
                : undefined
            }
            borderStroke={theme.canvasAccent}
            anchorStroke={theme.canvasAccent}
            anchorFill="#ffffff"
          />
        </Layer>
      </Stage>
    </div>
  );
}
