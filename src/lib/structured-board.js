import { KANBANS_KEY, projectKanban } from './kanban.js';
import { MIND_MAPS_KEY, projectMindMap } from './mind-map.js';

export function projectBoardObject(object, document) {
  if (object?.type === 'mindmap') return projectMindMap(object, document.getMap(MIND_MAPS_KEY));
  if (object?.type === 'kanban') return projectKanban(object, document.getMap(KANBANS_KEY));
  return object;
}
