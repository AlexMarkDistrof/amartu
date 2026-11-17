export const MIND_MAP_ROOT = 'root';
export const MIND_MAPS_KEY = 'mindmaps';
export const MAX_MIND_MAP_NODES = 300;
export const MAX_MIND_MAP_DEPTH = 24;
export const MAX_MIND_MAP_TEXT = 180;
export const MAX_MIND_MAP_LINKS = 8;
export const MIND_MAP_STYLES = ['plain', 'box', 'round'];
export const MIND_MAP_DIRECTIONS = ['right', 'left', 'up', 'down'];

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
  const { id, parentId, text, order, collapsed, style, direction, linkedObjectIds } = value;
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
    !MIND_MAP_STYLES.includes(style) ||
    (direction !== undefined && (id === MIND_MAP_ROOT || !MIND_MAP_DIRECTIONS.includes(direction)))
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
    ...(direction !== undefined && { direction }),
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

export function mindMapSiblings(children, node) {
  const siblings = children.get(node.parentId) ?? [];
  if (node.parentId !== MIND_MAP_ROOT) return siblings;
  return siblings.filter(
    (sibling) => (sibling.direction ?? 'right') === (node.direction ?? 'right'),
  );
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
const BRANCH_GAP = 52;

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

  function nodeBox(node, depth) {
    const width = depth ? 190 : 216;
    const linkSpace = node.linkedObjectIds
      ? node.collapsed && children.has(node.id)
        ? 40
        : 24
      : 0;
    const lines = wrappedLabel(node.text, width - 24 - linkSpace);
    const height = Math.max(44, lines.length * 20 + 20);
    return { node, depth, width, height, label: lines.join('\n') };
  }

  function measure(node, depth, vertical) {
    const box = nodeBox(node, depth);
    const branches = node.collapsed
      ? []
      : (children.get(node.id) ?? []).map((child) => measure(child, depth + 1, vertical));
    const groupSpan = spanOf(branches);
    return {
      ...box,
      span: Math.max(vertical ? box.width : box.height, groupSpan),
      groupSpan,
      branches,
    };
  }

  function spanOf(branches) {
    return (
      branches.reduce((total, branch) => total + branch.span, 0) +
      Math.max(0, branches.length - 1) * Y_GAP
    );
  }

  function place(item, center, start, direction, parent) {
    const { node, depth, width, height, label } = item;
    const vertical = direction === 'up' || direction === 'down';
    const x = vertical ? center - width / 2 : start - (direction === 'left' ? width : 0);
    const y = vertical ? start - (direction === 'up' ? height : 0) : center - height / 2;
    placed.push({
      node,
      depth,
      x,
      y,
      width,
      height,
      label,
      direction,
      hasChildren: children.has(node.id),
    });
    const middle = (parent.edge + start) / 2;
    paths.push({
      id: node.id,
      points: vertical
        ? [parent.center, parent.edge, parent.center, middle, center, middle, center, start]
        : [parent.edge, parent.center, middle, parent.center, middle, center, start, center],
    });
    let edge = center - item.groupSpan / 2;
    const end = { right: x + width, left: x, up: y, down: y + height }[direction];
    const next = vertical
      ? end + (direction === 'down' ? BRANCH_GAP : -BRANCH_GAP)
      : start + (direction === 'right' ? X_STEP : -X_STEP);
    for (const branch of item.branches) {
      place(branch, edge + branch.span / 2, next, direction, { center, edge: end });
      edge += branch.span + Y_GAP;
    }
  }

  const root = nodeBox(nodes[0], 0);
  placed.push({ ...root, x: 0, y: 0, direction: 'right', hasChildren: children.has(root.node.id) });
  const first = root.node.collapsed ? [] : (children.get(root.node.id) ?? []);
  const sides = MIND_MAP_DIRECTIONS.map((direction) => {
    const vertical = direction === 'up' || direction === 'down';
    const branches = first
      .filter((node) => (node.direction ?? 'right') === direction)
      .map((node) => measure(node, 1, vertical));
    return { direction, vertical, branches, span: spanOf(branches) };
  });
  const verticalWidth = Math.max(
    ...sides.filter(({ vertical }) => vertical).map(({ span }) => span),
  );
  const horizontalStart = Math.max(X_STEP, root.width / 2 + verticalWidth / 2 + BRANCH_GAP);
  for (const { direction, vertical, branches, span } of sides) {
    const center = (vertical ? root.width : root.height) / 2;
    const parent = { right: root.width, left: 0, up: 0, down: root.height }[direction];
    const start = {
      right: horizontalStart,
      left: root.width - horizontalStart,
      up: -BRANCH_GAP,
      down: root.height + BRANCH_GAP,
    }[direction];
    let edge = center - span / 2;
    for (const branch of branches) {
      place(branch, edge + branch.span / 2, start, direction, { center, edge: parent });
      edge += branch.span + Y_GAP;
    }
  }
  return { nodes: placed, paths };
}

export function mindMapBounds(object) {
  const layout = layoutMindMap(object.mindMapNodes);
  return {
    left: object.x + Math.min(...layout.nodes.map((item) => item.x)),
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
      const direction = action.direction ?? (action.sibling ? node.direction : undefined);
      if (parent === MIND_MAP_ROOT && direction !== undefined) newNode.direction = direction;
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
    case 'direction':
      if (node.parentId !== MIND_MAP_ROOT || !MIND_MAP_DIRECTIONS.includes(action.direction))
        throw new Error('Выберите направление ветви центральной идеи.');
      next = patch({ direction: action.direction });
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
      const sameSide = mindMapSiblings(children, node);
      const from = siblings.indexOf(node);
      const to = siblings.indexOf(sameSide[sameSide.indexOf(node) + action.delta]);
      if (from < 0 || to < 0) break;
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
      const direction = record.get('direction');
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
        direction:
          id !== MIND_MAP_ROOT && MIND_MAP_DIRECTIONS.includes(direction) ? direction : undefined,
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
  if (node.direction !== before?.direction) {
    if (node.direction === undefined) record.delete('direction');
    else record.set('direction', node.direction);
  }
  const links = node.linkedObjectIds ?? [];
  const oldLinks = before?.linkedObjectIds ?? [];
  if (links === oldLinks) return;
  for (const id of oldLinks) if (!links.includes(id)) record.delete(linkPrefix + id);
  for (const id of links) if (!oldLinks.includes(id)) record.set(linkPrefix + id, true);
}
