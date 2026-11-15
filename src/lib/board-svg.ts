import type { Group } from 'konva/lib/Group';
import type { Node } from 'konva/lib/Node';
import type { Shape } from 'konva/lib/Shape';
import type { Arrow } from 'konva/lib/shapes/Arrow';
import type { Ellipse } from 'konva/lib/shapes/Ellipse';
import type { Tag } from 'konva/lib/shapes/Label';
import type { Line } from 'konva/lib/shapes/Line';
import type { Path } from 'konva/lib/shapes/Path';
import type { Rect } from 'konva/lib/shapes/Rect';
import type { Text } from 'konva/lib/shapes/Text';
import type { IRect } from 'konva/lib/types';
import type { Image as RasterNode } from 'konva/lib/shapes/Image';

const SVG = 'http://www.w3.org/2000/svg';
const XML = 'http://www.w3.org/XML/1998/namespace';
type Attributes = Record<string, string | number | undefined>;

function element<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attributes = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined)
      node.setAttribute(name, typeof value === 'number' ? number(value) : value);
  }
  return node;
}

function number(value: number) {
  if (!Number.isFinite(value)) throw new Error('Не удалось преобразовать геометрию в SVG.');
  return String(value);
}

const numbers = (values: number[]) => values.map(number).join(' ');

function paint(value: unknown) {
  // #ENG Accept only literal colors, never SVG paint servers or URLs from board data.
  // #RU Разрешаем только значения цвета, без ссылок и внешних ресурсов из данных доски.
  if (
    typeof value === 'string' &&
    /^(?:#[a-f\d]{3,8}|rgba?\([\d.,% ]+\)|transparent|white)$/i.test(value)
  )
    return value;
  return 'none';
}

function style(shape: Shape): Attributes {
  return {
    fill: shape.hasFill() ? paint(shape.fill()) : 'none',
    stroke: shape.hasStroke() ? paint(shape.stroke()) : undefined,
    'stroke-width': shape.hasStroke() ? shape.strokeWidth() : undefined,
    'stroke-linecap': shape.lineCap() || undefined,
    'stroke-linejoin': shape.lineJoin() || undefined,
  };
}

function toLinePath(line: Line) {
  const points = line.points();
  if (!points.length) return '';
  const start = `M ${numbers(points.slice(0, 2))}`;
  if (line.tension() && points.length > 4) {
    const control: number[] = line.getTensionPoints();
    if (control.length >= 6) {
      const segments = [start, `Q ${numbers(control.slice(0, 4))}`];
      for (let index = 4; index < control.length - 2; index += 6) {
        segments.push(`C ${numbers(control.slice(index, index + 6))}`);
      }
      segments.push(`Q ${numbers(control.slice(-2))} ${numbers(points.slice(-2))}`);
      return segments.join(' ');
    }
  }
  return `${start} L ${numbers(points.slice(2))}${line.closed() ? ' Z' : ''}`;
}

function drawLine(line: Line, parent: SVGElement) {
  parent.append(
    element('path', {
      ...style(line),
      fill: line.closed() ? paint(line.fill()) : 'none',
      d: toLinePath(line),
      'stroke-dasharray':
        line.dashEnabled() && line.dash()?.length ? numbers(line.dash()) : undefined,
    }),
  );
}

function drawArrow(arrow: Arrow, parent: SVGElement) {
  drawLine(arrow, parent);
  const points = arrow.points();
  if (!arrow.pointerAtEnding() || points.length < 4) return;
  const [prevX, prevY, x, y] = points.slice(-4);
  const angle = (Math.atan2(y - prevY, x - prevX) * 180) / Math.PI;
  const length = arrow.pointerLength();
  const width = arrow.pointerWidth() / 2;
  parent.append(
    element('path', {
      ...style(arrow),
      d: `M 0 0 L ${numbers([-length, width, -length, -width])} Z`,
      transform: `translate(${numbers([x, y])}) rotate(${number(angle)})`,
    }),
  );
}

function drawText(text: Text, parent: SVGElement) {
  const fontSize = text.fontSize();
  const padding = text.padding();
  const lineHeight = fontSize * text.lineHeight();
  const freeHeight = text.height() - lineHeight * text.textArr.length - padding * 2;
  const offsetY = text.verticalAlign() === 'middle' ? freeHeight / 2 : 0;
  const group = element('text', {
    fill: paint(text.fill()),
    'font-size': fontSize,
    'font-family': text.fontFamily(),
    'font-weight': text.fontStyle() === 'bold' ? 'bold' : undefined,
    'dominant-baseline': 'central',
  });
  group.setAttributeNS(XML, 'xml:space', 'preserve');
  text.textArr.forEach((line, index) => {
    if (!line.text.trim()) return;
    const freeWidth = text.width() - line.width - padding * 2;
    const offsetX =
      text.align() === 'center' ? freeWidth / 2 : text.align() === 'right' ? freeWidth : 0;
    const span = element('tspan', {
      x: padding + offsetX,
      y: padding + offsetY + (index + 0.5) * lineHeight,
    });
    span.textContent = line.text.replace(
      /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
      '\uFFFD',
    );
    group.append(span);
  });
  if (group.hasChildNodes()) parent.append(group);
}

function drawNode(node: Node, parent: SVGElement, rasters: ReadonlyMap<CanvasImageSource, string>) {
  if (!node.visible() || node.opacity() === 0) return false;
  const matrix = numbers(node.getTransform().getMatrix());
  const group = element('g', {
    transform: matrix === '1 0 0 1 0 0' ? undefined : `matrix(${matrix})`,
    opacity: node.opacity() === 1 ? undefined : node.opacity(),
  });
  let hasShadow = false;
  switch (node.getClassName()) {
    case 'Group':
    case 'Label':
      for (const child of (node as Group).getChildren()) {
        if (drawNode(child, group, rasters)) hasShadow = true;
      }
      break;
    case 'Image': {
      const raster = node as RasterNode;
      const bitmap = raster.image();
      const href = bitmap && rasters.get(bitmap);
      if (!href || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(href))
        throw new Error('Не удалось встроить изображение в SVG.');
      group.append(
        element('image', {
          width: raster.width(),
          height: raster.height(),
          href,
          preserveAspectRatio: 'none',
        }),
      );
      break;
    }
    case 'Rect':
    case 'Tag': {
      const rect = node as Rect | Tag;
      hasShadow = Boolean(rect.hasShadow());
      group.append(
        element('rect', {
          ...style(rect),
          width: rect.width(),
          height: rect.height(),
          rx: Number(rect.cornerRadius()) || undefined,
          filter: hasShadow ? 'url(#note-shadow)' : undefined,
        }),
      );
      break;
    }
    case 'Ellipse': {
      const ellipse = node as Ellipse;
      group.append(
        element('ellipse', { ...style(ellipse), rx: ellipse.radiusX(), ry: ellipse.radiusY() }),
      );
      break;
    }
    case 'Line':
      drawLine(node as Line, group);
      break;
    case 'Arrow':
      drawArrow(node as Arrow, group);
      break;
    case 'Path': {
      const path = node as Path;
      const data = path.data();
      if (!/^[MCmc\deE.+,\s-]+$/.test(data))
        throw new Error('Не удалось преобразовать путь в SVG.');
      group.append(element('path', { ...style(path), d: data }));
      break;
    }
    case 'Text':
      drawText(node as Text, group);
      break;
    default:
      throw new Error('Этот объект пока нельзя экспортировать в SVG.');
  }
  if (group.hasChildNodes()) parent.append(group);
  return hasShadow;
}

export function renderBoardSvg(
  scene: Group,
  bounds: IRect,
  background: string,
  rasters: ReadonlyMap<CanvasImageSource, string>,
) {
  const { x, y, width, height } = bounds;
  const svg = element('svg', { width, height, viewBox: numbers([x, y, width, height]) });
  const defs = element('defs');
  const clip = element('clipPath', { id: 'export-area' });
  clip.append(element('rect', { x, y, width, height }));
  defs.append(clip);

  const content = element('g', { 'clip-path': 'url(#export-area)' });
  if (background !== 'transparent')
    content.append(element('rect', { x, y, width, height, fill: paint(background) }));
  if (drawNode(scene, content, rasters)) {
    const shadow = element('filter', {
      id: 'note-shadow',
      x: '-50%',
      y: '-50%',
      width: '200%',
      height: '200%',
    });
    shadow.append(element('feDropShadow', { dx: 0, dy: 2, stdDeviation: 3, 'flood-opacity': 0.1 }));
    defs.append(shadow);
  }
  svg.append(defs, content);
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
}
