import type { CanvasObject, MindMapDirection, MindMapNode, MindMapStyle } from '../types';

export const MIND_MAP_ROOT: 'root';
export const MIND_MAPS_KEY: 'mindmaps';
export const MAX_MIND_MAP_NODES: number;
export const MAX_MIND_MAP_DEPTH: number;
export const MAX_MIND_MAP_TEXT: number;
export const MAX_MIND_MAP_LINKS: number;
export const MIND_MAP_STYLES: readonly MindMapStyle[];
export const MIND_MAP_DIRECTIONS: readonly MindMapDirection[];
export function isMindMapLinkTarget(
  object: CanvasObject | undefined,
): object is CanvasObject & { type: 'document' | 'table' };
export function readMindMapNode(value: unknown): MindMapNode | null;
export function createMindMapNode(
  id: string,
  parentId: string | null,
  text: string,
  order?: number,
): MindMapNode;
export function validateMindMap(values: unknown): MindMapNode[];
export function resolveMindMap(values: Iterable<unknown>): MindMapNode[];
export function mindMapChildren(nodes: MindMapNode[]): Map<string, MindMapNode[]>;
export function mindMapSiblings(
  children: ReadonlyMap<string, MindMapNode[]>,
  node: MindMapNode,
): MindMapNode[];
export function mindMapBranch(children: ReadonlyMap<string, MindMapNode[]>, id: string): string[];
export type MindMapAction =
  | { type: 'add'; id: string; sibling?: boolean; direction?: MindMapDirection }
  | { type: 'edit'; text: string }
  | { type: 'style'; style: MindMapStyle }
  | { type: 'direction'; direction: MindMapDirection }
  | { type: 'toggle' }
  | { type: 'link' | 'unlink'; objectId: string }
  | { type: 'remove' }
  | { type: 'reorder'; delta: -1 | 1 }
  | { type: 'reparent'; parentId: string };
export function changeMindMap(
  nodes: MindMapNode[],
  id: string,
  action: MindMapAction,
): { nodes: MindMapNode[]; selected: string };
export function projectMindMap(
  object: CanvasObject,
  maps: { get(id: string): unknown },
): CanvasObject;
export function layoutMindMap(values?: MindMapNode[]): {
  nodes: {
    node: MindMapNode;
    depth: number;
    x: number;
    y: number;
    width: number;
    height: number;
    direction: MindMapDirection;
    label: string;
    hasChildren: boolean;
  }[];
  paths: { id: string; points: number[] }[];
};
export function mindMapBounds(object: CanvasObject): {
  left: number;
  right: number;
  top: number;
  bottom: number;
};
export function visibleMindMapNodes(nodes: MindMapNode[], limit: number): MindMapNode[];
export function writeMindMapNode(
  record: { set(key: string, value: unknown): unknown; delete(key: string): unknown },
  node: MindMapNode,
  before?: MindMapNode,
): void;
