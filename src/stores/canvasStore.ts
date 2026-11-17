import { create } from 'zustand';
import type { CanvasObject } from '../types';
import type { ContentMatch } from '../lib/board-search';

export type ToolType =
  | 'select'
  | 'sticky'
  | 'shape'
  | 'text'
  | 'arrow'
  | 'pen'
  | 'rect'
  | 'circle'
  | 'triangle'
  | 'diamond'
  | 'checkbox'
  | 'mindmap'
  | 'frame';

export type LibraryMode = 'templates' | 'tools';
export type MindMapBranchRef = { mapId: string; nodeId: string };

export const useMindMapDrag = create<{ position: { id: string; x: number; y: number } | null }>(
  () => ({ position: null }),
);

interface CanvasState {
  scale: number;
  stagePos: { x: number; y: number };
  tool: ToolType;
  selectedIds: string[];
  mindMapBranch: MindMapBranchRef | null;
  mindMapLinks: MindMapBranchRef | null;
  editingId: string | null;
  searchMatch: ContentMatch | null;
  clipboard: CanvasObject[] | null;
  contextMenu: { x: number; y: number } | null;
  libraryMode: LibraryMode | null;
  isCommentsOpen: boolean;

  stickyColor: string;
  shapeColor: string;
  penColor: string;
  penWidth: number;
  penOpacity: number;

  setScale: (scale: number) => void;
  setStagePos: (pos: { x: number; y: number }) => void;
  setTool: (tool: ToolType) => void;
  select: (ids: string[]) => void;
  selectMindMapBranch: (mapId: string, nodeId: string) => void;
  setMindMapLinks: (branch: MindMapBranchRef | null) => void;
  setEditingId: (id: string | null, searchMatch?: ContentMatch | null) => void;
  setClipboard: (objects: CanvasObject[] | null) => void;
  setContextMenu: (pos: { x: number; y: number } | null) => void;
  setLibraryMode: (mode: LibraryMode | null) => void;
  setCommentsOpen: (open: boolean) => void;
  setStickyColor: (color: string) => void;
  setShapeColor: (color: string) => void;
  setPenColor: (color: string) => void;
  setPenWidth: (width: number) => void;
  setPenOpacity: (opacity: number) => void;
}

export const useCanvasStore = create<CanvasState>((set) => ({
  scale: 1,
  stagePos: { x: 0, y: 0 },
  tool: 'select',
  selectedIds: [],
  mindMapBranch: null,
  mindMapLinks: null,
  editingId: null,
  searchMatch: null,
  clipboard: null,
  contextMenu: null,
  libraryMode: null,
  isCommentsOpen: false,
  stickyColor: '#fef08a',
  shapeColor: '#bfdbfe',
  penColor: '#1f2937',
  penWidth: 3,
  penOpacity: 1,

  setScale: (scale) => set({ scale }),
  setStagePos: (stagePos) => set({ stagePos }),
  setTool: (tool) =>
    set({
      tool,
      selectedIds: [],
      mindMapBranch: null,
      mindMapLinks: null,
      editingId: null,
      searchMatch: null,
      contextMenu: null,
    }),
  select: (selectedIds) =>
    set((state) => ({
      selectedIds,
      mindMapBranch:
        selectedIds.length === 1 && selectedIds[0] === state.mindMapBranch?.mapId
          ? state.mindMapBranch
          : null,
    })),
  selectMindMapBranch: (mapId, nodeId) =>
    set({
      selectedIds: [mapId],
      mindMapBranch: { mapId, nodeId },
      editingId: null,
      searchMatch: null,
      contextMenu: null,
    }),
  setEditingId: (editingId, searchMatch = null) =>
    set({ editingId, searchMatch, mindMapLinks: null }),
  setMindMapLinks: (mindMapLinks) =>
    set({ mindMapLinks, editingId: null, searchMatch: null, contextMenu: null }),
  setClipboard: (clipboard) => set({ clipboard }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setLibraryMode: (libraryMode) => set({ libraryMode }),
  setCommentsOpen: (isCommentsOpen) => set({ isCommentsOpen }),
  setStickyColor: (stickyColor) => set({ stickyColor }),
  setShapeColor: (shapeColor) => set({ shapeColor }),
  setPenColor: (penColor) => set({ penColor }),
  setPenWidth: (penWidth) => set({ penWidth }),
  setPenOpacity: (penOpacity) => set({ penOpacity }),
}));
