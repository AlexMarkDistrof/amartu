import { KANBANS_KEY, projectKanban } from './kanban.js';
import { MIND_MAPS_KEY, projectMindMap } from './mind-map.js';
import { TABLES_KEY, projectTable } from './board-table.js';
import { DOCUMENTS_KEY, projectDocument } from './board-document.js';
import {
  layerIndex,
  OBJECT_GROUPS_KEY,
  OBJECT_LAYERS_KEY,
  withObjectGroup,
} from './board-groups.js';

export function projectBoardObject(object, document) {
  if (!object) return object;
  const zIndex = layerIndex(object, document.getMap(OBJECT_LAYERS_KEY));
  const grouped = withObjectGroup(
    zIndex === object.zIndex ? object : { ...object, zIndex },
    document.getMap(OBJECT_GROUPS_KEY),
  );
  if (object.type === 'mindmap') return projectMindMap(grouped, document.getMap(MIND_MAPS_KEY));
  if (object.type === 'kanban') return projectKanban(grouped, document.getMap(KANBANS_KEY));
  if (object.type === 'table') return projectTable(grouped, document.getMap(TABLES_KEY));
  if (object.type === 'document') return projectDocument(grouped, document.getMap(DOCUMENTS_KEY));
  return grouped;
}
