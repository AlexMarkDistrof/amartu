import type { Group as GroupNode } from 'konva/lib/Group';
import type { Layer as LayerNode } from 'konva/lib/Layer';
import type { Image as RasterNode } from 'konva/lib/shapes/Image';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Group, Layer, Stage } from 'react-konva';
import { BoardObject } from '../components/BoardObject';
import type { CanvasObject } from '../types';
import { validateBoardObject } from './board-file.js';
import { TABLE_PREVIEW_COLUMNS, TABLE_PREVIEW_ROWS } from './board-table.js';
import { previewDocument } from './board-document.js';
import { renderBoardSvg } from './board-svg';
import { compressPagePixels, writeFramePdf, type FramePdfPage } from './frame-pdf';
import { fetchBoardImage, imageDataUrl } from './board-assets';

const BOARD_MARGIN = 24;
const MAX_OBJECTS = 2000;
const MAX_POINTS = 200_000;
const MAX_DETAILS = 5000;
const MAX_TEXT = 500_000;
const MAX_DIMENSION = 8192;
const MAX_PIXELS = 16_000_000;
const MAX_SVG_DIMENSION = 32768;
export const MAX_PDF_PAGES = 24;
const MAX_PDF_PAGE_PIXELS = 10_000_000;
const MAX_PDF_PIXELS = 64_000_000;
const MAX_PDF_BYTES = 48 * 1024 * 1024;
const MAX_SVG_RASTER_BYTES = 16 * 1024 * 1024;
const CONTENT_ERROR = 'На доске слишком много объектов или деталей для экспорта изображения.';

type Bounds = { x: number; y: number; width: number; height: number };
type ImageOptions = {
  format: 'png' | 'svg';
  frameId: string;
  background: 'original' | 'white' | 'transparent';
  canvasColor: string;
  scale: 1 | 2;
  boardId?: string;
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
    const docLines = object.document ? previewDocument(object.document).lines : [];
    const tableCells =
      object.table?.rows
        .slice(0, TABLE_PREVIEW_ROWS)
        .flatMap((row) => row.slice(0, TABLE_PREVIEW_COLUMNS)) ?? [];
    points += object.points?.length ?? 0;
    details +=
      (object.tags?.length ?? 0) +
      (object.mindMapNodes?.length ?? 0) +
      (object.kanban?.columns.length ?? 0) +
      (object.kanban?.cards.length ?? 0) +
      tableCells.length +
      docLines.length;
    text +=
      (object.text?.length ?? 0) +
      (object.connectorLabel?.length ?? 0) +
      (object.tags?.reduce((length, tag) => length + tag.length, 0) ?? 0) +
      tableCells.reduce((length, cell) => length + cell.length, 0) +
      docLines.reduce((length, line) => length + line.text.length, 0);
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

function renderRaster(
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
  return canvas;
}

function encodePng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('Не удалось создать PNG.'));
    }, 'image/png');
  });
}

function prepareScene(objects: CanvasObject[]) {
  const parseColor = colorParser();
  const renderOrder = prepareObjects(objects, parseColor).sort(
    (a, b) => Number(b.type === 'frame') - Number(a.type === 'frame') || a.zIndex - b.zIndex,
  );
  const byId = new Map(renderOrder.map((object) => [object.id, object]));
  return { parseColor, renderOrder, byId };
}

function findFrame(byId: ReadonlyMap<string, CanvasObject>, frameId: string) {
  const frame = byId.get(frameId);
  if (frame?.type !== 'frame') throw new Error('Один из выбранных фреймов больше не на доске.');
  return frame;
}

async function captureScene<T>(
  { renderOrder, byId }: ReturnType<typeof prepareScene>,
  frame: CanvasObject | undefined,
  capture: (layer: LayerNode, scene: GroupNode) => T | Promise<T>,
) {
  const drawable = renderOrder.filter((object) => object !== frame);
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
    return await capture(layer, scene);
  } finally {
    root.unmount();
  }
}

async function withRasters<T>(
  scene: GroupNode,
  objects: ReadonlyMap<string, CanvasObject>,
  boardId: string | undefined,
  embed: boolean,
  render: (rasters: ReadonlyMap<CanvasImageSource, string>) => T | Promise<T>,
) {
  const bitmaps = new Map<string, ImageBitmap>();
  const rasters = new Map<CanvasImageSource, string>();
  let embeddedBytes = 0;
  try {
    for (const node of scene.getChildren()) {
      if (!node.visible()) continue;
      const object = objects.get(node.id());
      if (object?.type !== 'image') continue;
      if (!boardId || !object.imageId) throw new Error('Изображение недоступно на этой доске.');
      let bitmap = bitmaps.get(object.imageId);
      if (!bitmap) {
        const blob = await fetchBoardImage(boardId, object.imageId);
        bitmap = await createImageBitmap(blob);
        bitmaps.set(object.imageId, bitmap);
        if (embed) rasters.set(bitmap, await imageDataUrl(blob));
      }
      if (embed) {
        embeddedBytes += rasters.get(bitmap)!.length;
        if (embeddedBytes > MAX_SVG_RASTER_BYTES)
          throw new Error(
            'Изображения в SVG превышают лимит. Выберите меньший фрейм или формат PNG.',
          );
      }
      (node as GroupNode).findOne<RasterNode>('.board-raster-image')?.image(bitmap);
      (node as GroupNode).findOne('.board-image-placeholder')?.hide();
    }
    return await render(rasters);
  } finally {
    for (const bitmap of bitmaps.values()) bitmap.close();
  }
}

export async function exportBoardImage(objects: CanvasObject[], options: ImageOptions) {
  const prepared = prepareScene(objects);
  const frame = options.frameId ? findFrame(prepared.byId, options.frameId) : undefined;
  const background =
    options.background === 'original'
      ? (frame?.color ?? prepared.parseColor(options.canvasColor, '#ffffff'))
      : options.background;
  await document.fonts.ready;
  const { dimensions, blob } = await captureScene(prepared, frame, async (layer, scene) => {
    const bounds = imageBounds(layer, frame);
    const dimensions = imageDimensions(bounds, options);
    const blob = await withRasters(
      scene,
      prepared.byId,
      options.boardId,
      options.format === 'svg',
      (rasters) =>
        options.format === 'svg'
          ? renderBoardSvg(scene, bounds, background, rasters)
          : encodePng(renderRaster(layer, scene, bounds, options.scale, background)),
    );
    return { dimensions, blob };
  });
  return { ...dimensions, blob, frameName: frame?.text || (frame && 'Фрейм') };
}

function fitsPdfPage(width: number, height: number) {
  return Math.max(width, height) <= MAX_DIMENSION && width * height <= MAX_PDF_PAGE_PIXELS;
}

export async function exportFramesPdf(
  objects: CanvasObject[],
  frameIds: string[],
  background: 'original' | 'white',
  checkAccess: () => void,
  boardId?: string,
) {
  if (!frameIds.length) throw new Error('Выберите фреймы для PDF.');
  if (frameIds.length > MAX_PDF_PAGES)
    throw new Error(`В один PDF можно добавить до ${MAX_PDF_PAGES} фреймов.`);
  if (new Set(frameIds).size !== frameIds.length)
    throw new Error('Список фреймов содержит повторы.');
  if (typeof CompressionStream === 'undefined')
    throw new Error('Экспорт PDF недоступен в этом браузере.');

  checkAccess();
  const prepared = prepareScene(objects);
  const frames = frameIds.map((id) => findFrame(prepared.byId, id));
  let remainingPixels = MAX_PDF_PIXELS;
  for (const frame of frames) {
    const width = Math.ceil(frame.width);
    const height = Math.ceil(frame.height);
    if (frame.width < 1 || frame.height < 1)
      throw new Error('В PDF нельзя добавить фрейм без видимой области.');
    if (!fitsPdfPage(width, height)) throw new Error('Один из фреймов слишком большой для PDF.');
    remainingPixels -= width * height;
  }
  if (remainingPixels < 0)
    throw new Error('Выбранные фреймы слишком большие для одного PDF. Выберите меньше страниц.');

  await document.fonts.ready;
  const pages: FramePdfPage[] = [];
  let compressedBytes = 0;
  for (const frame of frames) {
    checkAccess();
    const { width, height } = frame;
    const highWidth = Math.ceil(width * 2);
    const highHeight = Math.ceil(height * 2);
    const extraPixels = highWidth * highHeight - Math.ceil(width) * Math.ceil(height);
    const scale = fitsPdfPage(highWidth, highHeight) && extraPixels <= remainingPixels ? 2 : 1;
    if (scale === 2) remainingPixels -= extraPixels;

    const canvas = await captureScene(prepared, frame, (layer, scene) =>
      withRasters(scene, prepared.byId, boardId, false, () =>
        renderRaster(
          layer,
          scene,
          imageBounds(layer, frame),
          scale,
          background === 'original' ? frame.color : '#ffffff',
        ),
      ),
    );
    const { width: pixelWidth, height: pixelHeight } = canvas;
    const rgb = await compressPagePixels(canvas);
    compressedBytes += rgb.size;
    if (compressedBytes > MAX_PDF_BYTES)
      throw new Error('PDF получился слишком большим. Выберите меньше страниц.');
    pages.push({ width, height, pixelWidth, pixelHeight, rgb });
  }
  checkAccess();
  return { blob: writeFramePdf(pages), count: pages.length };
}
