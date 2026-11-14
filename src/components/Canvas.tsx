// #ENG Keep drawing previews local and commit completed gestures to Yjs.
// #RU Превью рисования остаётся локальным, завершённые действия записываются в Yjs.
import { useEffect, useRef, useState } from 'react';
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
import { connectorPoints } from '../lib/connectors.js';
import { frameContents } from '../lib/frames.js';
import { useTheme } from './ThemeProvider';

const MIN_SCALE = 0.1;
const MAX_SCALE = 5;
const CURSOR_SYNC_INTERVAL = 50;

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
    type: string;
  } | null>(null);
  const [selectionRect, setSelectionRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const stageRef = useRef<any>(null);
  const transformerRef = useRef<any>(null);
  const arrowStartId = useRef<string | undefined>();
  const movingFrame = useRef<{ id: string; x: number; y: number; contents: CanvasObject[] } | null>(
    null,
  );

  function targetObjectId(target: any): string | undefined {
    for (let node = target; node && node !== stageRef.current; node = node.getParent()) {
      const object = objectsMap.get(node.id());
      if (object && object.type !== 'arrow' && object.type !== 'pen') return object.id;
    }
  }

  const isPanning = useRef(false);
  const isSelecting = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });
  const startStagePos = useRef({ x: 0, y: 0 });
  const pendingCursor = useRef<{ x: number; y: number } | null>(null);
  const cursorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    scale,
    stagePos,
    setScale,
    setStagePos,
    tool,
    selectedIds,
    select,
    editingId,
    setEditingId,
    clipboard,
    setClipboard,
    setContextMenu,
    stickyColor,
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
  }, [selectedIds, objects, tool]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (readOnly) return;
      if (
        editingId ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;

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

  const handleMouseMove = (e: any) => {
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const x = (pointer.x - stagePos.x) / scale;
    const y = (pointer.y - stagePos.y) / scale;
    pendingCursor.current = { x, y };
    if (!cursorTimer.current) {
      cursorTimer.current = setTimeout(() => {
        if (pendingCursor.current) awareness.setLocalStateField('cursor', pendingCursor.current);
        pendingCursor.current = null;
        cursorTimer.current = null;
      }, CURSOR_SYNC_INTERVAL);
    }

    if (tool === 'arrow' && drawingArrow) {
      setDrawingArrow([drawingArrow[0], drawingArrow[1], x, y]);
    }

    if (tool === 'pen' && drawingPen) {
      setDrawingPen([...drawingPen, x, y]);
    }

    if (drawingShape) {
      setDrawingShape((prev) => (prev ? { ...prev, w: x - prev.x, h: y - prev.y } : null));
    }

    if (isPanning.current) {
      const dx = e.evt.clientX - startPos.current.x;
      const dy = e.evt.clientY - startPos.current.y;
      setStagePos({ x: startStagePos.current.x + dx, y: startStagePos.current.y + dy });
    }

    if (isSelecting.current) {
      setSelectionRect({
        x: Math.min(startPos.current.x, x),
        y: Math.min(startPos.current.y, y),
        w: Math.abs(x - startPos.current.x),
        h: Math.abs(y - startPos.current.y),
      });
    }
  };

  const handleMouseLeave = () => {
    if (cursorTimer.current) clearTimeout(cursorTimer.current);
    cursorTimer.current = null;
    pendingCursor.current = null;
    awareness.setLocalStateField('cursor', null);
  };

  const handleStageMouseDown = (e: any) => {
    const stage = stageRef.current;

    if (e.evt.button === 2) {
      isPanning.current = true;
      startPos.current = { x: e.evt.clientX, y: e.evt.clientY };
      startStagePos.current = { x: stagePos.x, y: stagePos.y };
      return;
    }

    if (e.evt.button === 0) {
      if (readOnly) return;
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const x = (pointer.x - stagePos.x) / scale;
      const y = (pointer.y - stagePos.y) / scale;

      if (tool === 'select' && e.target === e.target.getStage()) {
        select([]);
        isSelecting.current = true;
        startPos.current = { x, y };
        setSelectionRect({ x, y, w: 0, h: 0 });
        return;
      }

      if (tool === 'pen') {
        setDrawingPen([x, y]);
        return;
      }

      if (tool === 'arrow') {
        arrowStartId.current = targetObjectId(e.target);
        setDrawingArrow([x, y, x, y]);
        return;
      }

      if (
        e.target === e.target.getStage() ||
        objectsMap.get(targetObjectId(e.target) || '')?.type === 'frame'
      ) {
        if (['rect', 'circle', 'triangle', 'frame'].includes(tool)) {
          setDrawingShape({ x, y, w: 0, h: 0, type: tool });
        } else if (tool === 'sticky' || tool === 'text') {
          const newObj: CanvasObject = {
            id: generateUUID(),
            type: tool as 'sticky' | 'text',
            x,
            y,
            width: tool === 'sticky' ? 150 : 200,
            height: tool === 'sticky' ? 150 : 50,
            text: tool === 'sticky' ? 'Заметка' : 'Текст',
            color: tool === 'sticky' ? stickyColor : 'transparent',
            zIndex: objects.length > 0 ? Math.max(...objects.map((o) => o.zIndex)) + 1 : 0,
          };
          objectsMap.set(newObj.id, newObj);
        }
      }
    }
  };

  const handleStageMouseUp = (e: any) => {
    const stage = stageRef.current;

    if (e.evt.button === 2) {
      isPanning.current = false;
      if (readOnly) return;
      const moved =
        Math.abs(e.evt.clientX - startPos.current.x) > 5 ||
        Math.abs(e.evt.clientY - startPos.current.y) > 5;
      if (!moved) {
        if (e.target === e.target.getStage()) select([]);
        else {
          const id = e.target.id();
          if (id && objectsMap.has(id) && !selectedIds.includes(id)) select([id]);
        }
        setContextMenu({ x: e.evt.clientX, y: e.evt.clientY });
      }
      return;
    }

    if (e.evt.button === 0 && isSelecting.current) {
      isSelecting.current = false;
      if (selectionRect && (selectionRect.w > 5 || selectionRect.h > 5)) {
        const selected: string[] = [];
        objects.forEach((obj) => {
          const intersects = !(
            obj.x > selectionRect.x + selectionRect.w ||
            obj.x + obj.width < selectionRect.x ||
            obj.y > selectionRect.y + selectionRect.h ||
            obj.y + obj.height < selectionRect.y
          );
          if (intersects) selected.push(obj.id);
        });
        select(selected);
      }
      setSelectionRect(null);
      return;
    }

    if (drawingShape) {
      const isDrag = Math.abs(drawingShape.w) > 10 || Math.abs(drawingShape.h) > 10;
      const w = isDrag ? Math.abs(drawingShape.w) : drawingShape.type === 'frame' ? 600 : 120;
      const h = isDrag ? Math.abs(drawingShape.h) : drawingShape.type === 'frame' ? 400 : 120;
      const finalX = isDrag
        ? Math.min(drawingShape.x, drawingShape.x + drawingShape.w)
        : drawingShape.x;
      const finalY = isDrag
        ? Math.min(drawingShape.y, drawingShape.y + drawingShape.h)
        : drawingShape.y;

      const newObj: CanvasObject = {
        id: generateUUID(),
        type: drawingShape.type as any,
        x: finalX,
        y: finalY,
        width: w,
        height: h,
        color: shapeColor,
        ...(drawingShape.type === 'frame' && { text: 'Фрейм', color: '#ffffff' }),
        zIndex: objects.length > 0 ? Math.max(...objects.map((o) => o.zIndex)) + 1 : 0,
      };
      objectsMap.set(newObj.id, newObj);
      setDrawingShape(null);
      return;
    }

    if (tool === 'pen' && drawingPen) {
      if (drawingPen.length > 4) {
        const newObj: CanvasObject = {
          id: generateUUID(),
          type: 'pen',
          x: drawingPen[0],
          y: drawingPen[1],
          width: 0,
          height: 0,
          color: penColor,
          strokeWidth: penWidth,
          opacity: penOpacity,
          zIndex: objects.length > 0 ? Math.max(...objects.map((o) => o.zIndex)) + 1 : 0,
          points: drawingPen.map((val, i) =>
            i % 2 === 0 ? val - drawingPen![0] : val - drawingPen![1],
          ),
        };
        objectsMap.set(newObj.id, newObj);
      }
      setDrawingPen(null);
      return;
    }

    if (tool === 'arrow' && drawingArrow) {
      if (
        Math.abs(drawingArrow[2] - drawingArrow[0]) > 10 ||
        Math.abs(drawingArrow[3] - drawingArrow[1]) > 10
      ) {
        const endObjectId = targetObjectId(e.target);
        const newObj: CanvasObject = {
          id: generateUUID(),
          type: 'arrow',
          x: drawingArrow[0],
          y: drawingArrow[1],
          width: 0,
          height: 0,
          color: '#3b82f6',
          zIndex: objects.length > 0 ? Math.max(...objects.map((o) => o.zIndex)) + 1 : 0,
          points: [0, 0, drawingArrow[2] - drawingArrow[0], drawingArrow[3] - drawingArrow[1]],
          ...(arrowStartId.current && { startObjectId: arrowStartId.current }),
          ...(endObjectId && endObjectId !== arrowStartId.current && { endObjectId }),
        };
        objectsMap.set(newObj.id, newObj);
      }
      setDrawingArrow(null);
    }
  };

  const handleObjectClick = (id: string, e: any) => {
    if (readOnly) return;
    if (tool !== 'select') return;
    e.cancelBubble = true;
    if (e.evt.shiftKey) {
      if (selectedIds.includes(id)) select(selectedIds.filter((i) => i !== id));
      else select([...selectedIds, id]);
    } else {
      select([id]);
    }
  };

  const handleObjectDblClick = (id: string, e: any) => {
    if (readOnly) return;
    if (tool !== 'select') return;
    e.cancelBubble = true;
    const obj = objectsMap.get(id);
    if (obj?.isLocked) return;
    select([id]);
    setEditingId(id);
  };

  const handleDragEnd = (id: string, e: any) => {
    const obj = objectsMap.get(id);
    if (!obj || obj.isLocked) return;
    if (obj.type === 'frame' && movingFrame.current?.id === id) {
      const frame = movingFrame.current;
      const dx = e.target.x() - frame.x;
      const dy = e.target.y() - frame.y;
      ydoc.transact(() => {
        objectsMap.set(id, { ...obj, x: e.target.x(), y: e.target.y() });
        frame.contents.forEach((original) => {
          const current = objectsMap.get(original.id);
          if (current && !current.isLocked)
            objectsMap.set(current.id, { ...current, x: original.x + dx, y: original.y + dy });
        });
      });
      movingFrame.current = null;
      undoManager.stopCapturing();
      return;
    }
    if (obj.type === 'arrow') {
      const { startObjectId, endObjectId, ...detached } = obj;
      objectsMap.set(id, {
        ...detached,
        x: e.target.x(),
        y: e.target.y(),
        points: e.target.points(),
      });
    } else {
      objectsMap.set(id, { ...obj, x: e.target.x(), y: e.target.y() });
    }
  };

  const handleTransformEnd = (id: string, e: any) => {
    const node = e.target;
    const obj = objectsMap.get(id);
    if (!obj || obj.isLocked) return;

    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);

    objectsMap.set(id, {
      ...obj,
      x: node.x(),
      y: node.y(),
      rotation: obj.type === 'frame' ? 0 : node.rotation(),
      width: Math.max(20, obj.width * scaleX),
      height: Math.max(20, obj.height * scaleY),
    });
  };

  const handleWheel = (e: any) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const scaleBy = 1.05;
    const oldScale = stage.scaleX();
    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const mousePointTo = {
      x: (pointer.x - stage.x()) / oldScale,
      y: (pointer.y - stage.y()) / oldScale,
    };
    const newScale = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, e.evt.deltaY > 0 ? oldScale / scaleBy : oldScale * scaleBy),
    );
    setScale(newScale);
    setStagePos({
      x: pointer.x - mousePointTo.x * newScale,
      y: pointer.y - mousePointTo.y * newScale,
    });
  };

  return (
    <Stage
      ref={stageRef}
      width={viewport.width}
      height={viewport.height}
      scaleX={scale}
      scaleY={scale}
      x={stagePos.x}
      y={stagePos.y}
      onWheel={handleWheel}
      onMouseDown={handleStageMouseDown}
      onMouseUp={handleStageMouseUp}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onContextMenu={(e) => e.evt.preventDefault()}
      style={{ background: theme.canvas, cursor: tool === 'select' ? 'default' : 'crosshair' }}
    >
      <BackgroundGrid width={viewport.width} height={viewport.height} />

      <Layer>
        {[...objects]
          .sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame'))
          .map((obj) => {
            const isSelected = selectedIds.includes(obj.id);
            const isDraggable = !readOnly && tool === 'select' && !obj.isLocked;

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
                  onClick={(e) => handleObjectClick(obj.id, e)}
                  draggable={isDraggable}
                  onDragEnd={(e) => handleDragEnd(obj.id, e)}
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
                  onClick={(e) => handleObjectClick(obj.id, e)}
                  draggable={isDraggable}
                  onDragEnd={(e) => handleDragEnd(obj.id, e)}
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
                draggable={isDraggable}
                onDragStart={() => {
                  if (obj.type !== 'frame') return;
                  undoManager.stopCapturing();
                  movingFrame.current = {
                    id: obj.id,
                    x: obj.x,
                    y: obj.y,
                    contents: frameContents(obj, objects),
                  };
                }}
                onDragMove={(event) => {
                  const frame = movingFrame.current;
                  if (!frame || frame.id !== obj.id) return;
                  frame.contents.forEach((child) => {
                    const node = stageRef.current?.findOne('#' + child.id);
                    node?.position({
                      x: child.x + event.target.x() - frame.x,
                      y: child.y + event.target.y() - frame.y,
                    });
                  });
                }}
                onDragEnd={(e) => handleDragEnd(obj.id, e)}
                onClick={(e) => handleObjectClick(obj.id, e)}
                onDblClick={(e) => handleObjectDblClick(obj.id, e)}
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
  );
}
