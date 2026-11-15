import type { Group as GroupNode } from 'konva/lib/Group';
import type { Layer as LayerNode } from 'konva/lib/Layer';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Group, Layer, Stage } from 'react-konva';
import { BoardObject } from '../components/BoardObject';
import type { CanvasObject } from '../types';
import { validateBoardObject } from './board-file.js';
import { renderBoardSvg } from './board-svg';

const BOARD_MARGIN = 24;
const MAX_OBJECTS = 2000;
const MAX_POINTS = 200_000;
const MAX_DETAILS = 5000;
const MAX_TEXT = 500_000;
const MAX_DIMENSION = 8192;
const MAX_PIXELS = 16_000_000;
const MAX_SVG_DIMENSION = 32768;
const CONTENT_ERROR = 'На доске слишком много объектов или деталей для экспорта изображения.';

type Bounds = { x: number; y: number; width: number; height: number };
type ImageOptions = {
  format: 'png' | 'svg';
  frameId: string;
  background: 'original' | 'white' | 'transparent';
  canvasColor: string;
  scale: 1 | 2;
};

function colorParser() {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Подготовка изображения недоступна в этом браузере.');
  return (value: string, fallback: string) => {
    context.fillStyle = '#010203';
    context.fillStyle = value;
    const color = context.fillStyle;
    if (color === '#010203') {
      context.fillStyle = '#030201';
      context.fillStyle = value;
      if (context.fillStyle !== color) return fallback;
    }
    if (/^(?:#[a-f\d]{3,8}|rgba?\([\d.,% ]+\))$/i.test(color)) return color;
    context.clearRect(0, 0, 1, 1);
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${a / 255})`;
  };
}

function prepareObjects(objects: CanvasObject[], parseColor: ReturnType<typeof colorParser>) {
  if (objects.length > MAX_OBJECTS) throw new Error(CONTENT_ERROR);
  let points = 0;
  let details = 0;
  let text = 0;
  return objects.map((value) => {
    const object = validateBoardObject(value);
    points += object.points?.length ?? 0;
    details +=
      (object.tags?.length ?? 0) +
      (object.mindMapNodes?.length ?? 0) +
      (object.kanban?.columns.length ?? 0) +
      (object.kanban?.cards.length ?? 0);
    text +=
      (object.text?.length ?? 0) +
      (object.connectorLabel?.length ?? 0) +
      (object.tags?.reduce((length, tag) => length + tag.length, 0) ?? 0);
    if (points > MAX_POINTS || details > MAX_DETAILS || text > MAX_TEXT)
      throw new Error(CONTENT_ERROR);
    object.color = parseColor(object.color, '#94a3b8');
    if (object.strokeColor) object.strokeColor = parseColor(object.strokeColor, '#94a3b8');
    if (object.textColor) object.textColor = parseColor(object.textColor, '#1e293b');
    if (object.fontFamily && !/^[\p{L}\p{N} _,-]{1,128}$/u.test(object.fontFamily)) {
      object.fontFamily = undefined;
    }
    return object;
  });
}

function frameContains(bounds: Bounds, frame: CanvasObject) {
  // #ENG Allow rounding error from a rotated frame's inverse transform.
  // #RU Учитываем погрешность обратного поворота фрейма.
  const tolerance = 0.001;
  return (
    bounds.x >= -tolerance &&
    bounds.y >= -tolerance &&
    bounds.x + bounds.width <= frame.width + tolerance &&
    bounds.y + bounds.height <= frame.height + tolerance
  );
}

function filterFrame(
  scene: GroupNode,
  layer: LayerNode,
  objects: CanvasObject[],
  frame: CanvasObject,
) {
  const entries = scene.getChildren().map((node, index) => ({ node, object: objects[index] }));
  const included = new Set([frame.id]);
  for (const { node, object } of entries) {
    if (!node.visible()) continue;
    if (
      !frameContains(
        node.getClientRect({ relativeTo: layer, skipShadow: true, skipStroke: true }),
        frame,
      )
    ) {
      node.hide();
    } else if (object.type !== 'arrow') {
      included.add(object.id);
    }
  }
  for (const { node, object } of entries) {
    if (object.type !== 'arrow') continue;
    if ([object.startObjectId, object.endObjectId].some((id) => id && !included.has(id)))
      node.hide();
  }
}

function imageBounds(layer: LayerNode, frame?: CanvasObject): Bounds {
  if (frame) return { x: 0, y: 0, width: frame.width, height: frame.height };
  const bounds = layer.getClientRect();
  const x = Math.floor(bounds.x) - BOARD_MARGIN;
  const y = Math.floor(bounds.y) - BOARD_MARGIN;
  return {
    x,
    y,
    width: Math.ceil(bounds.x + bounds.width) + BOARD_MARGIN - x,
    height: Math.ceil(bounds.y + bounds.height) + BOARD_MARGIN - y,
  };
}

function imageDimensions(bounds: Bounds, options: ImageOptions) {
  const raster = options.format === 'png';
  const width = raster ? Math.ceil(bounds.width * options.scale) : bounds.width;
  const height = raster ? Math.ceil(bounds.height * options.scale) : bounds.height;
  if (!(bounds.width > 0 && bounds.height > 0)) throw new Error('Область экспорта пуста.');
  if (
    !Number.isFinite(width * height) ||
    Math.max(width, height) > (raster ? MAX_DIMENSION : MAX_SVG_DIMENSION) ||
    (raster && width * height > MAX_PIXELS)
  ) {
    throw new Error(
      raster
        ? 'Изображение слишком большое для PNG. Выберите меньший фрейм, масштаб 1× или SVG.'
        : 'Изображение слишком большое для SVG. Выберите фрейм меньшего размера.',
    );
  }
  return { width, height };
}

function renderPng(
  layer: LayerNode,
  scene: GroupNode,
  bounds: Bounds,
  scale: number,
  background: string,
) {
  scene.position({ x: -bounds.x, y: -bounds.y });
  layer.clip({ x: 0, y: 0, width: bounds.width, height: bounds.height });
  const canvas = layer.toCanvas({
    x: 0,
    y: 0,
    width: Math.ceil(bounds.width * scale) / scale,
    height: Math.ceil(bounds.height * scale) / scale,
    pixelRatio: scale,
  });
  const context = canvas.getContext('2d');
  if (context && background !== 'transparent') {
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = background;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.fillRect(0, 0, bounds.width, bounds.height);
  }
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('Не удалось создать PNG.'));
    }, 'image/png');
  });
}

export async function exportBoardImage(objects: CanvasObject[], options: ImageOptions) {
  const parseColor = colorParser();
  const renderOrder = prepareObjects(objects, parseColor).sort(
    (a, b) => Number(b.type === 'frame') - Number(a.type === 'frame') || a.zIndex - b.zIndex,
  );
  const byId = new Map(renderOrder.map((object) => [object.id, object]));
  const frame = options.frameId ? byId.get(options.frameId) : undefined;
  if (options.frameId && frame?.type !== 'frame') throw new Error('Фрейм больше не на доске.');
  const drawable = renderOrder.filter((object) => object !== frame);
  const background =
    options.background === 'original'
      ? (frame?.color ?? parseColor(options.canvasColor, '#ffffff'))
      : options.background;

  await document.fonts.ready;
  const refs: { layer?: LayerNode; scene?: GroupNode } = {};
  const root = createRoot(document.createElement('div'));
  try {
    flushSync(() => {
      root.render(
        <Stage width={1} height={1} listening={false}>
          <Layer
            ref={(node) => {
              refs.layer = node ?? undefined;
            }}
          >
            <Group
              ref={(node) => {
                refs.scene = node ?? undefined;
              }}
              offsetX={frame?.x}
              offsetY={frame?.y}
              rotation={-(frame?.rotation ?? 0)}
            >
              {drawable.map((object) => (
                <BoardObject key={object.id} object={object} objects={byId} />
              ))}
            </Group>
          </Layer>
        </Stage>,
      );
    });
    const { layer, scene } = refs;
    if (!layer || !scene) throw new Error('Не удалось подготовить изображение доски.');
    for (const node of scene.getChildren()) {
      if (node.opacity() === 0) node.hide();
    }
    if (frame) filterFrame(scene, layer, drawable, frame);
    const bounds = imageBounds(layer, frame);
    const dimensions = imageDimensions(bounds, options);
    const blob =
      options.format === 'svg'
        ? renderBoardSvg(scene, bounds, background)
        : await renderPng(layer, scene, bounds, options.scale, background);
    return { ...dimensions, blob, frameName: frame?.text || (frame && 'Фрейм') };
  } finally {
    root.unmount();
  }
}
