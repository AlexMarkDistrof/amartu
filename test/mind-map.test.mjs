import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changeMindMap,
  createMindMapNode,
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
