// #ENG Commit against the current object so remote changes and deletions are respected.
// #RU Сохранение учитывает актуальное состояние объекта, удаление и изменения коллег.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../stores/canvasStore';
import { objectsMap } from '../lib/yjs';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { objectFill, objectTextColor } from '../lib/board-appearance';

export function TextEditor() {
  const { editingId, setEditingId, scale, stagePos } = useCanvasStore();
  const [text, setText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const objects = useCanvasObjects();
  const obj = objects.find((object) => object.id === editingId);
  const finished = useRef(false);
  const initialText = useRef('');

  useLayoutEffect(() => {
    if (obj) {
      finished.current = false;
      initialText.current = obj.text || '';
      setText(obj.text || '');
      textareaRef.current?.focus();
    }
  }, [editingId]);

  useEffect(() => {
    if (editingId && (!obj || (obj.isLocked && obj.type !== 'table' && obj.type !== 'document')))
      setEditingId(null);
  }, [editingId, obj, setEditingId]);

  if (
    !obj ||
    obj.type === 'arrow' ||
    obj.type === 'kanban' ||
    obj.type === 'table' ||
    obj.type === 'document'
  )
    return null;

  const handleBlur = () => {
    if (finished.current) return;
    finished.current = true;
    const current = objectsMap.get(obj.id);
    if (current && !current.isLocked && text !== initialText.current) {
      objectsMap.set(obj.id, { ...current, text });
    }
    setEditingId(null);
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleBlur();
    }
    if (e.key === 'Escape') {
      finished.current = true;
      setEditingId(null);
    }
  };

  const style: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: obj.width,
    height: obj.height,
    transform: `translate(${stagePos.x + obj.x * scale}px, ${stagePos.y + obj.y * scale}px) scale(${scale}) rotate(${obj.rotation || 0}deg)`,
    transformOrigin: 'top left',
    fontSize: obj.fontSize || (obj.type === 'text' ? 24 : 16),
    padding: obj.type === 'text' ? 0 : 12,
    fontFamily: obj.fontFamily || 'Inter, sans-serif',
    fontWeight: obj.isBold ? 'bold' : 'normal',
    border: '2px solid #3b82f6',
    outline: 'none',
    background: objectFill(obj) ?? 'rgba(255, 255, 255, 0.9)',
    resize: 'none',
    overflow: 'hidden',
    textAlign: obj.align || (obj.type === 'text' || obj.type === 'checkbox' ? 'left' : 'center'),
    color: objectTextColor(obj),
    zIndex: 100,
    borderRadius: '4px',
    boxSizing: 'border-box',
  };

  return (
    <textarea
      ref={textareaRef}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      style={style}
    />
  );
}
