// #ENG Validate the entire file before inserting any objects into the shared document.
// #RU Проверяем файл целиком перед добавлением объектов в общий документ.
import { validateMindMap } from './mind-map.js';
import { validateKanban } from './kanban.js';

export const MAX_BOARD_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_CONNECTOR_LABEL_LENGTH = 120;
const types = new Set([
  'sticky',
  'shape',
  'text',
  'rect',
  'circle',
  'triangle',
  'diamond',
  'checkbox',
  'arrow',
  'pen',
  'frame',
  'mindmap',
  'kanban',
]);
const numberFields = [
  'x',
  'y',
  'width',
  'height',
  'zIndex',
  'rotation',
  'strokeWidth',
  'opacity',
  'fontSize',
  'cornerRadius',
];
const stringFields = [
  'startObjectId',
  'endObjectId',
  'id',
  'type',
  'color',
  'text',
  'textColor',
  'strokeColor',
  'fontFamily',
  'align',
];
const booleanFields = ['isBold', 'isTransparent', 'isLocked', 'checked'];
const connectorOptions = {
  connectorRoute: ['straight', 'elbow'],
  connectorStyle: ['solid', 'dashed'],
  connectorEnd: ['arrow', 'none'],
};

export function validateBoardObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректный объект доски.');
  if (!types.has(value.type)) throw new Error('Неизвестный тип объекта.');
  const result = {};
  for (const field of ['x', 'y', 'width', 'height', 'zIndex']) {
    if (typeof value[field] !== 'number') throw new Error(`Отсутствует числовое поле ${field}.`);
  }
  for (const field of ['id', 'type', 'color']) {
    if (typeof value[field] !== 'string' || !value[field])
      throw new Error(`Отсутствует поле ${field}.`);
  }
  for (const field of numberFields) {
    if (value[field] === undefined) continue;
    if (!Number.isFinite(value[field]) || Math.abs(value[field]) > 10_000_000)
      throw new Error(`Некорректное поле ${field}.`);
    result[field] = value[field];
  }
  if (value.width < 0 || value.height < 0)
    throw new Error('Размер объекта должен быть положительным.');
  if (value.opacity !== undefined && (value.opacity < 0 || value.opacity > 1))
    throw new Error('Непрозрачность должна быть от 0 до 1.');
  if (value.strokeWidth !== undefined && value.strokeWidth <= 0)
    throw new Error('Толщина должна быть положительной.');
  if (value.fontSize !== undefined && value.fontSize <= 0)
    throw new Error('Размер шрифта должен быть положительным.');
  if (value.cornerRadius !== undefined && (value.cornerRadius < 0 || value.cornerRadius > 32))
    throw new Error('Скругление должно быть от 0 до 32.');
  for (const field of stringFields) {
    if (value[field] === undefined) continue;
    const limit = field === 'text' ? 100_000 : 256;
    if (typeof value[field] !== 'string' || value[field].length > limit)
      throw new Error(`Некорректное поле ${field}.`);
    result[field] = value[field];
  }
  if (value.align !== undefined && !['left', 'center', 'right'].includes(value.align))
    throw new Error('Некорректное выравнивание.');
  if (value.type === 'arrow') {
    for (const [field, options] of Object.entries(connectorOptions)) {
      if (value[field] === undefined) continue;
      if (!options.includes(value[field])) throw new Error(`Некорректное поле ${field}.`);
      result[field] = value[field];
    }
    if (value.connectorLabel !== undefined) {
      const label = value.connectorLabel;
      if (
        typeof label !== 'string' ||
        label.length > MAX_CONNECTOR_LABEL_LENGTH ||
        /[\r\n]/.test(label)
      )
        throw new Error('Некорректная подпись связи.');
      result.connectorLabel = label;
    }
  }
  if (value.type === 'mindmap') result.mindMapNodes = validateMindMap(value.mindMapNodes);
  if (value.type === 'kanban') result.kanban = validateKanban(value.kanban);
  for (const field of booleanFields) {
    if (value[field] === undefined) continue;
    if (typeof value[field] !== 'boolean') throw new Error(`Некорректное поле ${field}.`);
    result[field] = value[field];
  }
  for (const field of ['tags', 'comments']) {
    if (value[field] === undefined) continue;
    if (
      !Array.isArray(value[field]) ||
      value[field].length > 1000 ||
      value[field].some((item) => typeof item !== 'string' || item.length > 10_000)
    ) {
      throw new Error(`Некорректное поле ${field}.`);
    }
    result[field] = [...value[field]];
  }
  if (value.type === 'pen' || value.type === 'arrow' || value.points !== undefined) {
    if (
      !Array.isArray(value.points) ||
      value.points.length < 4 ||
      value.points.length > 200_000 ||
      value.points.length % 2 ||
      value.points.some((point) => !Number.isFinite(point) || Math.abs(point) > 10_000_000)
    ) {
      throw new Error('Некорректные точки линии.');
    }
    result.points = [...value.points];
  }
  return result;
}

function checkFileSize(text) {
  if (new TextEncoder().encode(text).length > MAX_BOARD_FILE_BYTES)
    throw new Error('Максимальный размер файла — 10 МБ.');
}

function validateBoardObjects(values) {
  if (!Array.isArray(values) || values.length > 10_000)
    throw new Error('Ожидается файл Amartu версии 1, до 10 000 объектов.');
  const objects = values.map(validateBoardObject);
  if (new Set(objects.map((object) => object.id)).size !== objects.length)
    throw new Error('В файле повторяются ID объектов.');
  return objects;
}

export function parseBoardFile(text) {
  checkFileSize(text);
  const data = JSON.parse(text);
  if (!data || data.format !== 'amartu' || data.version !== 1)
    throw new Error('Ожидается файл Amartu версии 1, до 10 000 объектов.');
  return validateBoardObjects(data.objects);
}

export function serializeBoardFile(boardId, objects) {
  const text = JSON.stringify(
    { format: 'amartu', version: 1, boardId, objects: validateBoardObjects(objects) },
    null,
    2,
  );
  checkFileSize(text);
  return text;
}
