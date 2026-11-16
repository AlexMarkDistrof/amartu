import { KANBANS_KEY, projectKanban } from './kanban.js';
import { MIND_MAPS_KEY, projectMindMap } from './mind-map.js';
import { TABLES_KEY, projectTable } from './board-table.js';
import { DOCUMENTS_KEY, projectDocument } from './board-document.js';

export function projectBoardObject(object, document) {
  if (object?.type === 'mindmap') return projectMindMap(object, document.getMap(MIND_MAPS_KEY));
  if (object?.type === 'kanban') return projectKanban(object, document.getMap(KANBANS_KEY));
  if (object?.type === 'table') return projectTable(object, document.getMap(TABLES_KEY));
  if (object?.type === 'document') return projectDocument(object, document.getMap(DOCUMENTS_KEY));
  return object;
}
