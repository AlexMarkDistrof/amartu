import type { CanvasObject } from '../types';

export function objectFill(object: CanvasObject) {
  const hasFill =
    object.type === 'sticky' ||
    (!object.isTransparent &&
      ['shape', 'rect', 'circle', 'triangle', 'diamond'].includes(object.type));
  return hasFill &&
    typeof object.color === 'string' &&
    /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(object.color)
    ? object.color
    : undefined;
}

export function objectTextColor(object: CanvasObject) {
  if (object.textColor) return object.textColor;
  if (object.type === 'checkbox') return object.checked ? '#475569' : '#1f2937';
  if (object.type === 'text') return '#1f2937';
  const fill = objectFill(object);
  if (!fill) return '#000000';
  const hex =
    fill.length === 4
      ? fill.slice(1).replace(/./g, (component) => component.repeat(2))
      : fill.slice(1);
  const channels = [0, 2, 4].map((index) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return luminance < 0.18 ? '#ffffff' : '#000000';
}
