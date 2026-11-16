import type { CanvasObject } from '../types';

export const objectColors = [
  '#fef08a',
  '#bbf7d0',
  '#bfdbfe',
  '#fbcfe8',
  '#e5e7eb',
  '#fecaca',
  '#fed7aa',
  '#a7f3d0',
  '#fde047',
  '#86efac',
  '#93c5fd',
  '#f9a8d4',
  '#d1d5db',
  '#fca5a5',
  '#fdba74',
  '#6ee7b7',
  '#ffffff',
  '#000000',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#6366f1',
  '#ddd6fe',
  '#bae6fd',
  '#fed7e2',
  '#bbf7ea',
];

const filledTypes = ['sticky', 'shape', 'rect', 'circle', 'triangle', 'diamond'];

export function canChangeFill(object: CanvasObject) {
  return !object.isLocked && filledTypes.includes(object.type);
}

export function objectFill(object: CanvasObject) {
  const hasFill =
    filledTypes.includes(object.type) && (object.type === 'sticky' || !object.isTransparent);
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
