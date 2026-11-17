export type MindMapStyle = 'plain' | 'box' | 'round';
export type MindMapDirection = 'right' | 'left' | 'up' | 'down';

export interface MindMapNode {
  id: string;
  parentId: string | null;
  text: string;
  order: number;
  collapsed: boolean;
  style: MindMapStyle;
  direction?: MindMapDirection;
  linkedObjectIds?: string[];
}

export interface KanbanColumn {
  id: string;
  title: string;
  order: number;
  limit: number | null;
}
export interface KanbanCard {
  id: string;
  columnId: string;
  title: string;
  order: number;
}
export interface KanbanData {
  columns: KanbanColumn[];
  cards: KanbanCard[];
}

export interface TableData {
  title: string;
  rows: string[][];
}

export type DocumentBlockKind =
  'paragraph' | 'heading' | 'subheading' | 'bullet-list' | 'numbered-list' | 'link';

export interface DocumentBlock {
  id: string;
  kind: DocumentBlockKind;
  text: string;
  href?: string;
}

export interface BoardDocument {
  title: string;
  blocks: DocumentBlock[];
}

export interface DocumentPreview {
  title: string;
  lines: { kind: DocumentBlockKind; text: string }[];
  more: boolean;
}

export interface CanvasObject {
  id: string;
  groupId?: string;
  type:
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
    | 'frame'
    | 'mindmap'
    | 'kanban'
    | 'table'
    | 'document'
    | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  color: string;
  zIndex: number;
  points?: number[];
  startObjectId?: string;
  endObjectId?: string;
  rotation?: number;
  isBold?: boolean;
  align?: 'left' | 'center' | 'right';
  isTransparent?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  opacity?: number;
  fontSize?: number;
  isLocked?: boolean;
  checked?: boolean;
  cornerRadius?: number;
  connectorRoute?: 'straight' | 'elbow';
  connectorStyle?: 'solid' | 'dashed';
  connectorEnd?: 'arrow' | 'none';
  connectorLabel?: string;
  fontFamily?: string;
  tags?: string[];
  comments?: string[];
  textColor?: string;
  mindMapNodes?: MindMapNode[];
  kanban?: KanbanData;
  table?: TableData;
  document?: BoardDocument;
  documentPreview?: DocumentPreview;
  imageId?: string;
}
