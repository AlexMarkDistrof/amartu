export const MIND_MAP_ROOT = 'root';
export const MIND_MAPS_KEY = 'mindmaps';
export const MAX_MIND_MAP_NODES = 300;
export const MAX_MIND_MAP_DEPTH = 24;
export const MAX_MIND_MAP_TEXT = 180;
export const MAX_MIND_MAP_LINKS = 8;
export const MIND_MAP_STYLES = ['plain', 'box', 'round'];

const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
const linkPrefix = 'object:';
const byOrder = (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function isLinkId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

export function isMindMapLinkTarget(object) {
  return (
    isLinkId(object?.id) &&
    ((object.type === 'table' && Boolean(object.table)) ||
      (object.type === 'document' && Boolean(object.document)))
  );
}

export function readMindMapNode(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { id, parentId, text, order, collapsed, style, linkedObjectIds } = value;
  if (
    typeof id !== 'string' ||
    !idPattern.test(id) ||
    (id === MIND_MAP_ROOT
      ? parentId !== null
      : typeof parentId !== 'string' || !idPattern.test(parentId)) ||
    typeof text !== 'string' ||
    text.length > MAX_MIND_MAP_TEXT ||
    !Number.isSafeInteger(order) ||
    Math.abs(order) > 1_000_000 ||
    typeof collapsed !== 'boolean' ||
    !MIND_MAP_STYLES.includes(style)
  )
    return null;
  if (
    linkedObjectIds !== undefined &&
    (!Array.isArray(linkedObjectIds) ||
      linkedObjectIds.length > MAX_MIND_MAP_LINKS ||
      !Array.from(linkedObjectIds).every(isLinkId) ||
      new Set(linkedObjectIds).size !== linkedObjectIds.length)
  )
    return null;
  return {
    id,
    parentId,
    text,
    order,
    collapsed,
    style,
    ...(linkedObjectIds?.length && { linkedObjectIds }),
  };
}

export function createMindMapNode(id, parentId, text, order = 0) {
  return { id, parentId, text, order, collapsed: false, style: 'round' };
}

export function validateMindMap(values) {
  if (!Array.isArray(values) || values.length === 0 || values.length > MAX_MIND_MAP_NODES)
    throw new Error(`В карте идей должно быть от 1 до ${MAX_MIND_MAP_NODES} узлов.`);
  const nodes = values.map(readMindMapNode);
  if (nodes.some((node) => !node)) throw new Error('Некорректный узел карты идей.');
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (byId.size !== nodes.length || !byId.has(MIND_MAP_ROOT))
    throw new Error('Некорректные идентификаторы узлов карты идей.');
  for (const node of nodes) {
    let current = node;
    for (let depth = 0; current.id !== MIND_MAP_ROOT; depth++) {
      const parent = byId.get(current.parentId);
      if (!parent || depth >= MAX_MIND_MAP_DEPTH) throw new Error('Нарушена структура карты идей.');
      current = parent;
    }
  }
  return nodes;
}

// #ENG Resolve orphaned branches and concurrent cycles consistently on every client.
// #RU Одинаково обрабатываем осиротевшие ветви и циклы после параллельных правок.
export function resolveMindMap(values) {
  const byId = new Map();
  for (const value of values) {
    const node = readMindMapNode(value);
    if (node) byId.set(node.id, node);
  }
  const root =
    byId.get(MIND_MAP_ROOT) ?? createMindMapNode(MIND_MAP_ROOT, null, 'Центральная идея');
  const sorted = [...byId.keys()].filter((id) => id !== MIND_MAP_ROOT).sort();
  const nodes = [root, ...sorted.slice(0, MAX_MIND_MAP_NODES - 1).map((id) => byId.get(id))];
  const included = new Map(nodes.map((node) => [node.id, node]));
  for (const node of nodes.slice(1)) {
    let current = node;
    for (let depth = 0; current.id !== MIND_MAP_ROOT; depth++) {
      const parent = included.get(current.parentId);
      if (!parent || depth >= MAX_MIND_MAP_DEPTH) {
        node.parentId = MIND_MAP_ROOT;
        break;
      }
      current = parent;
    }
  }
  return nodes;
}

export function mindMapChildren(nodes) {
  const children = new Map();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    if (!children.has(node.parentId)) children.set(node.parentId, []);
    children.get(node.parentId).push(node);
  }
  children.forEach((siblings) => siblings.sort(byOrder));
  return children;
}

export function mindMapBranch(children, id) {
  const ids = [id];
  const seen = new Set(ids);
  for (let index = 0; index < ids.length; index++) {
    for (const child of children.get(ids[index]) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      ids.push(child.id);
    }
  }
  return ids;
}

const X_STEP = 268;
const Y_GAP = 18;

function wrappedLabel(value, width) {
  const text = value.trim() || 'Без названия';
  const lines = [];
  let line = '';
  let pixels = 0;
  const measure = (char) =>
    /[\u2e80-\ud7ff\p{Extended_Pictographic}MW@%ЖШЩЮ]/u.test(char) ? 17 : 11;
  for (const word of text.split(/\s+/u)) {
    const characters = Array.from(word);
    const wordWidth = characters.reduce((total, char) => total + measure(char), 0);
    if (line && pixels + wordWidth + 5 > width) {
      lines.push(line);
      line = '';
      pixels = 0;
    }
    if (line) {
      line += ' ';
      pixels += 5;
    }
    for (const character of characters) {
      const size = measure(character);
      if (pixels + size > width) {
        lines.push(line);
        line = '';
        pixels = 0;
      }
      line += character;
      pixels += size;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function layoutMindMap(values) {
  const nodes = resolveMindMap(values ?? []);
  const children = mindMapChildren(nodes);
  const placed = [];
  const paths = [];

  function measure(node, depth = 0) {
    const width = depth ? 190 : 216;
    const linkSpace = node.linkedObjectIds
      ? node.collapsed && children.has(node.id)
        ? 40
        : 24
      : 0;
    const lines = wrappedLabel(node.text, width - 24 - linkSpace);
    const height = Math.max(44, lines.length * 20 + 20);
    const branches = node.collapsed
      ? []
      : (children.get(node.id) ?? []).map((child) => measure(child, depth + 1));
    const groupHeight =
      branches.reduce((total, branch) => total + branch.span, 0) +
      Math.max(0, branches.length - 1) * Y_GAP;
    return {
      node,
      depth,
      width,
      height,
      label: lines.join('\n'),
      span: Math.max(height, groupHeight),
      groupHeight,
      branches,
    };
  }

  function place(item, centerY, parent) {
    const { node, depth, width, height, label } = item;
    const x = depth * X_STEP;
    placed.push({
      node,
      depth,
      x,
      y: centerY - height / 2,
      width,
      height,
      label,
      hasChildren: children.has(node.id),
    });
    if (parent) {
      const middle = parent.x + (x - parent.x) / 2;
      paths.push({
        id: node.id,
        points: [parent.x, parent.y, middle, parent.y, middle, centerY, x, centerY],
      });
    }
    let top = centerY - item.groupHeight / 2;
    for (const branch of item.branches) {
      place(branch, top + branch.span / 2, { x: x + width, y: centerY });
      top += branch.span + Y_GAP;
    }
  }

  const root = measure(nodes[0]);
  place(root, root.height / 2);
  return { nodes: placed, paths };
}

export function mindMapBounds(object) {
  const layout = layoutMindMap(object.mindMapNodes);
  return {
    left: object.x,
    right: object.x + Math.max(...layout.nodes.map((item) => item.x + item.width)),
    top: object.y + Math.min(...layout.nodes.map((item) => item.y)),
    bottom: object.y + Math.max(...layout.nodes.map((item) => item.y + item.height)),
  };
}

export function visibleMindMapNodes(nodes, limit) {
  const children = mindMapChildren(nodes);
  const root = nodes.find((node) => node.id === MIND_MAP_ROOT);
  if (!root) return [];
  const pending = [root];
  const result = [];
  while (pending.length && result.length < limit) {
    const node = pending.pop();
    result.push(node);
    if (!node.collapsed) pending.push(...[...(children.get(node.id) ?? [])].reverse());
  }
  return result;
}

export function changeMindMap(nodes, id, action) {
  const node = nodes.find((item) => item.id === id);
  if (!node) throw new Error('Ветвь больше не существует.');
  const children = mindMapChildren(nodes);
  let selected = id;
  let next = nodes;
  const patch = (change) => nodes.map((item) => (item.id === id ? { ...item, ...change } : item));

  switch (action.type) {
    case 'add': {
      if (nodes.length >= MAX_MIND_MAP_NODES) throw new Error('Достигнут предел узлов карты.');
      const parent = action.sibling ? (node.parentId ?? id) : id;
      const siblings = children.get(parent) ?? [];
      const insertAt =
        action.sibling && node.parentId ? siblings.indexOf(node) + 1 : siblings.length;
      const newNode = createMindMapNode(action.id, parent, 'Новая ветвь');
      const ordered = [...siblings];
      ordered.splice(insertAt, 0, newNode);
      const order = new Map(ordered.map((item, index) => [item.id, index]));
      next = nodes
        .map((item) => ({
          ...item,
          ...(order.has(item.id) && { order: order.get(item.id) }),
          ...(item.id === parent && { collapsed: false }),
        }))
        .concat({ ...newNode, order: order.get(newNode.id) });
      selected = newNode.id;
      break;
    }
    case 'edit':
      if (action.text.length > MAX_MIND_MAP_TEXT) throw new Error('Слишком длинная подпись.');
      next = patch({ text: action.text.trim() });
      break;
    case 'style':
      next = patch({ style: action.style });
      break;
    case 'toggle':
      next = patch({ collapsed: !node.collapsed });
      break;
    case 'link': {
      const links = node.linkedObjectIds ?? [];
      if (!isLinkId(action.objectId)) throw new Error('Некорректный идентификатор объекта.');
      if (links.includes(action.objectId)) break;
      if (links.length >= MAX_MIND_MAP_LINKS) throw new Error('Достигнут предел связей узла.');
      next = patch({ linkedObjectIds: [...links, action.objectId].sort() });
      break;
    }
    case 'unlink':
      next = patch({
        linkedObjectIds: node.linkedObjectIds?.filter((objectId) => objectId !== action.objectId),
      });
      break;
    case 'remove': {
      if (id === MIND_MAP_ROOT) throw new Error('Корневую идею можно удалить вместе с картой.');
      const removing = new Set(mindMapBranch(children, id));
      next = nodes.filter((item) => !removing.has(item.id));
      selected = node.parentId;
      break;
    }
    case 'reorder': {
      const siblings = [...(children.get(node.parentId) ?? [])];
      const from = siblings.indexOf(node);
      const to = from + action.delta;
      if (from < 0 || to < 0 || to >= siblings.length) break;
      [siblings[from], siblings[to]] = [siblings[to], siblings[from]];
      const order = new Map(siblings.map((item, index) => [item.id, index]));
      next = nodes.map((item) =>
        order.has(item.id) ? { ...item, order: order.get(item.id) } : item,
      );
      break;
    }
    case 'reparent': {
      if (id === MIND_MAP_ROOT || mindMapBranch(children, id).includes(action.parentId))
        throw new Error('Выберите ветвь за пределами этого поддерева.');
      if (node.parentId === action.parentId) break;
      const siblings = children.get(action.parentId) ?? [];
      const order = new Map(siblings.map((item, index) => [item.id, index]));
      next = nodes.map((item) =>
        item.id === action.parentId
          ? { ...item, collapsed: false }
          : item.id === id
            ? { ...item, parentId: action.parentId, order: siblings.length }
            : order.has(item.id)
              ? { ...item, order: order.get(item.id) }
              : item,
      );
      break;
    }
  }
  return { nodes: validateMindMap(next), selected };
}

export function projectMindMap(object, maps) {
  if (object?.type !== 'mindmap') return object;
  const map = maps.get(object.id);
  function* values() {
    if (!map || typeof map.entries !== 'function') return;
    const oversized = map.size > MAX_MIND_MAP_NODES * 2;
    const entries =
      oversized && typeof map.get === 'function'
        ? [[MIND_MAP_ROOT, map.get(MIND_MAP_ROOT)]]
        : map.entries();
    for (const [id, record] of entries) {
      if (!record || typeof record.get !== 'function') continue;
      const position = record.get('position');
      const linkedObjectIds = [];
      for (const key of record.keys()) {
        if (!key.startsWith(linkPrefix) || record.get(key) !== true) continue;
        const objectId = key.slice(linkPrefix.length);
        if (isLinkId(objectId)) linkedObjectIds.push(objectId);
      }
      yield {
        id,
        parentId: position?.parentId,
        order: position?.order,
        text: record.get('text'),
        collapsed: record.get('collapsed'),
        style: record.get('style'),
        linkedObjectIds: linkedObjectIds.sort().slice(0, MAX_MIND_MAP_LINKS),
      };
    }
  }
  const mindMapNodes = resolveMindMap(values());
  return { ...object, text: mindMapNodes[0].text, mindMapNodes };
}

export function writeMindMapNode(record, node, before) {
  if (!before || before.order !== node.order || before.parentId !== node.parentId)
    record.set('position', { parentId: node.parentId, order: node.order });
  for (const field of ['text', 'collapsed', 'style']) {
    if (!before || before[field] !== node[field]) record.set(field, node[field]);
  }
  const links = node.linkedObjectIds ?? [];
  const oldLinks = before?.linkedObjectIds ?? [];
  if (links === oldLinks) return;
  for (const id of oldLinks) if (!links.includes(id)) record.delete(linkPrefix + id);
  for (const id of links) if (!oldLinks.includes(id)) record.set(linkPrefix + id, true);
}
