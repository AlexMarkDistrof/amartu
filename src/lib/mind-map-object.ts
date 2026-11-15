import type { CanvasObject } from '../types';
import { generateUUID } from '../utils/uuid';
import { createMindMapNode, MIND_MAP_ROOT } from './mind-map.js';

export function createMindMapObject(
  x: number,
  y: number,
  title = 'Центральная идея',
): CanvasObject {
  return {
    id: generateUUID(),
    type: 'mindmap',
    x,
    y,
    width: 216,
    height: 48,
    zIndex: 0,
    color: '#6251a3',
    mindMapNodes: [createMindMapNode(MIND_MAP_ROOT, null, title)],
  };
}
