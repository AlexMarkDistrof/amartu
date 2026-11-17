import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changeMindMap,
  createMindMapNode,
  isMindMapLinkTarget,
  MAX_MIND_MAP_LINKS,
  mindMapChildren,
  layoutMindMap,
  mindMapBounds,
  projectMindMap,
  visibleMindMapNodes,
  writeMindMapNode,
  resolveMindMap,
  validateMindMap,
} from '../src/lib/mind-map.js';
import { Y } from '../server/yjs.mjs';

const root = createMindMapNode('root', null, 'Проект');
const first = createMindMapNode('first', 'root', 'Первая ветвь');
const child = createMindMapNode('child', 'first', 'Подветвь');

test('добавление, переименование, перемещение и удаление ветви сохраняют дерево', () => {
  let nodes = [root, first, child];
  let change = changeMindMap(nodes, first.id, { type: 'add', id: 'second', sibling: true });
  assert.equal(change.selected, 'second');
  nodes = changeMindMap(change.nodes, 'second', { type: 'edit', text: '  Вторая  ' }).nodes;
  nodes = changeMindMap(nodes, 'second', { type: 'reorder', delta: -1 }).nodes;
  assert.deepEqual(
    mindMapChildren(nodes)
      .get('root')
      .map(({ text }) => text),
    ['Вторая', 'Первая ветвь'],
  );
  nodes = changeMindMap(nodes, 'second', { type: 'toggle' }).nodes;
  nodes = changeMindMap(nodes, child.id, { type: 'reparent', parentId: 'second' }).nodes;
  assert.equal(nodes.find(({ id }) => id === 'second').collapsed, false);
  change = changeMindMap(nodes, 'second', { type: 'remove' });
  assert.equal(change.selected, 'root');
  assert.deepEqual(
    change.nodes.map(({ id }) => id),
    ['root', 'first'],
  );
});

test('файловая схема отклоняет пропущенного родителя, цикл, дубликаты, превышение глубины и полей', () => {
  assert.throws(() => validateMindMap([root, child]));
  assert.throws(() => validateMindMap([root, { ...first, parentId: child.id }, child]));
  assert.throws(() => validateMindMap([root, first, first]));
  assert.throws(() => validateMindMap([root, { ...first, style: 'invalid' }]));
  assert.throws(() => validateMindMap([root, { ...first, text: 'x'.repeat(181) }]));
  assert.throws(() =>
    validateMindMap([
      root,
      ...Array.from({ length: 25 }, (_, i) =>
        createMindMapNode(`n${i}`, i ? `n${i - 1}` : 'root', 'Ветвь'),
      ),
    ]),
  );
});

test('порядок доставки не меняет разрешение ссылок при слиянии ветвей', () => {
  const input = [
    root,
    { ...first, parentId: child.id },
    child,
    createMindMapNode('orphan', 'missing', 'Идея'),
  ];
  const resolved = resolveMindMap(input);
  assert.deepEqual(resolved, resolveMindMap([...input].reverse()));
  assert.doesNotThrow(() => validateMindMap(resolved));
  assert.equal(resolved.find(({ id }) => id === 'orphan').parentId, 'root');
});

test('узел принимает ограниченный список уникальных идентификаторов документов и таблиц', () => {
  for (const linkedObjectIds of [
    'doc',
    ['doc', 'doc'],
    ['https://example.test/document'],
    ['x'.repeat(129)],
    Array.from({ length: MAX_MIND_MAP_LINKS + 1 }, (_, i) => `doc-${i}`),
  ]) {
    assert.throws(() => validateMindMap([{ ...root, linkedObjectIds }]));
  }
  assert.equal(isMindMapLinkTarget({ id: 'doc', type: 'sticky' }), false);
  assert.equal(isMindMapLinkTarget({ id: 'doc', type: 'document' }), false);
  assert.equal(isMindMapLinkTarget({ id: 'doc', type: 'document', document: {} }), true);
  const ids = Array.from({ length: MAX_MIND_MAP_LINKS }, (_, i) => `doc-${i}`);
  const full = [{ ...root, linkedObjectIds: ids }];
  assert.throws(() => changeMindMap(full, 'root', { type: 'link', objectId: 'overflow' }));
  assert.deepEqual(changeMindMap(full, 'root', { type: 'link', objectId: ids[0] }).nodes, full);
});

test('Yjs объединяет связи одного узла и отменяет только локальное изменение', () => {
  const left = new Y.Doc();
  const right = new Y.Doc();
  try {
    const map = new Y.Map();
    const record = new Y.Map();
    left.getMap('mindmaps').set('m', map);
    map.set(root.id, record);
    writeMindMapNode(record, root);
    const undo = new Y.UndoManager(map);
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left));
    const rightRecord = right.getMap('mindmaps').get('m').get(root.id);
    writeMindMapNode(record, { ...root, linkedObjectIds: ['report'] }, root);
    writeMindMapNode(rightRecord, { ...root, linkedObjectIds: ['budget'] }, root);
    Y.applyUpdate(left, Y.encodeStateAsUpdate(right), 'remote');
    const links = (doc) =>
      projectMindMap({ type: 'mindmap', id: 'm' }, doc.getMap('mindmaps')).mindMapNodes[0]
        .linkedObjectIds;
    assert.deepEqual(links(left), ['budget', 'report']);
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left));
    assert.deepEqual(links(right), links(left));
    undo.undo();
    assert.deepEqual(links(left), ['budget']);
    undo.redo();
    assert.deepEqual(links(left), ['budget', 'report']);
    undo.destroy();
  } finally {
    left.destroy();
    right.destroy();
  }
});

test('компоновка сохраняет промежутки и переносит текст на большой карте', () => {
  const caption = 'Продумать последовательность работ и проверить требования к запуску';
  const nodes = [
    root,
    ...Array.from({ length: 299 }, (_, i) => createMindMapNode(`b${i}`, 'root', caption, i)),
  ];
  const object = { x: 50, y: 80, mindMapNodes: nodes };
  const layout = layoutMindMap(nodes);
  assert.equal(layout.nodes.length, 300);
  assert.equal(layout.paths.length, 299);
  assert.match(layout.nodes[1].label, /\n/);
  const siblings = layout.nodes.slice(1);
  assert.ok(siblings.every((item, i) => !i || siblings[i - 1].y + siblings[i - 1].height < item.y));
  assert.deepEqual(
    mindMapBounds({ ...object, x: 100, y: 130 }),
    Object.fromEntries(
      Object.entries(mindMapBounds(object)).map(([key, value]) => [key, value + 50]),
    ),
  );
  const collapsed = [{ ...root, collapsed: true }, first, child];
  assert.deepEqual(visibleMindMapNodes(collapsed, 24), [collapsed[0]]);
  assert.equal(layoutMindMap(collapsed).nodes.length, 1);
});

test('направления разводят поддеревья по четырём сторонам и сохраняются в Yjs', () => {
  const left = { ...first, direction: 'left' };
  const right = createMindMapNode('right', 'root', 'Справа');
  const up = { ...createMindMapNode('up', 'root', 'Сверху'), direction: 'up' };
  const down = { ...createMindMapNode('down', 'root', 'Снизу'), direction: 'down' };
  const nodes = [root, left, child, right, up, down];
  const figure = (id, values = nodes) =>
    layoutMindMap(values).nodes.find(({ node }) => node.id === id);
  const center = figure('root');
  assert.ok(figure('first').x + figure('first').width < center.x);
  assert.ok(figure('child').x < figure('first').x);
  assert.ok(figure('right').x > center.width);
  assert.ok(figure('up').y + figure('up').height < center.y);
  assert.ok(figure('down').y > center.height);
  const redirected = changeMindMap(nodes, first.id, { type: 'direction', direction: 'up' }).nodes;
  assert.ok(figure('child', redirected).y < figure('first', redirected).y);
  assert.throws(() => validateMindMap([root, { ...first, direction: 'other' }]));
  assert.throws(() => changeMindMap(nodes, child.id, { type: 'direction', direction: 'up' }));

  const doc = new Y.Doc();
  try {
    const maps = doc.getMap('mindmaps');
    const map = new Y.Map();
    maps.set('map', map);
    for (const node of redirected) {
      const record = new Y.Map();
      map.set(node.id, record);
      writeMindMapNode(record, node);
    }
    const persisted = projectMindMap({ id: 'map', type: 'mindmap' }, maps).mindMapNodes;
    assert.equal(persisted.find(({ id }) => id === first.id).direction, 'up');
    assert.equal(figure('child', persisted).direction, 'up');
  } finally {
    doc.destroy();
  }
});

test('Yjs объединяет одновременную смену стиля и текста одной ветви', () => {
  const left = new Y.Doc();
  const right = new Y.Doc();
  try {
    const map = new Y.Map();
    left.getMap('mindmaps').set('m', map);
    for (const node of [root, first]) {
      const record = new Y.Map();
      map.set(node.id, record);
      writeMindMapNode(record, node);
    }
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left));
    const rightMap = right.getMap('mindmaps').get('m');
    writeMindMapNode(map.get(first.id), { ...first, text: 'Изучить' }, first);
    writeMindMapNode(rightMap.get(first.id), { ...first, style: 'plain' }, first);
    const rightUpdate = Y.encodeStateAsUpdate(right);
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left));
    Y.applyUpdate(left, rightUpdate);
    const objects = [left, right].map((doc) =>
      projectMindMap({ type: 'mindmap', id: 'm' }, doc.getMap('mindmaps')),
    );
    assert.deepEqual(objects[0], objects[1]);
    assert.ok(
      objects[0].mindMapNodes.some((node) => node.text === 'Изучить' && node.style === 'plain'),
    );
  } finally {
    left.destroy();
    right.destroy();
  }
});
