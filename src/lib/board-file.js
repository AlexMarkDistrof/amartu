// #ENG Validate the entire file before inserting any objects into the shared document.
// #RU Проверяем файл целиком перед добавлением объектов в общий документ.
import { validateMindMap } from './mind-map.js';
import { validateKanban } from './kanban.js';
import { tableSize, validateTable } from './board-table.js';
import { DOCUMENT_SIZE, validateDocument } from './board-document.js';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, isImageId } from './image-formats.js';
import { isGroupId } from './board-groups.js';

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
  'table',
  'document',
  'image',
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
  if (value.groupId !== undefined) {
    if (!isGroupId(value.groupId)) throw new Error('Некорректный идентификатор группы.');
    result.groupId = value.groupId.toLowerCase();
  }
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
  if (value.type === 'table') {
    result.table = validateTable(value.table);
    Object.assign(result, tableSize(result.table));
  }
  if (value.type === 'document') {
    result.document = validateDocument(value.document);
    Object.assign(result, DOCUMENT_SIZE);
  }
  if (value.type === 'image') {
    if (!isImageId(value.imageId)) throw new Error('Некорректная ссылка на изображение доски.');
    result.imageId = value.imageId;
  }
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

function validateAssets(value, objects) {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректные изображения в файле доски.');
  const ids = new Set(objects.map((object) => object.imageId).filter(Boolean));
  const entries = Object.entries(value);
  if (entries.length > 64) throw new Error('В файле больше 64 изображений.');
  for (const [id, asset] of entries) {
    if (
      !ids.has(id) ||
      !asset ||
      !IMAGE_TYPES.includes(asset.type) ||
      typeof asset.data !== 'string'
    )
      throw new Error('Некорректное изображение в файле доски.');
    const { data } = asset;
    const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
    if (
      !data.length ||
      data.length % 4 ||
      (data.length * 3) / 4 - padding > MAX_IMAGE_BYTES ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
    )
      throw new Error('Некорректные данные изображения в файле доски.');
  }
  return Object.fromEntries(entries.map(([id, { type, data }]) => [id, { type, data }]));
}

export function parseBoardFileContent(text) {
  checkFileSize(text);
  const data = JSON.parse(text);
  if (!data || data.format !== 'amartu' || data.version !== 1)
    throw new Error('Ожидается файл Amartu версии 1, до 10 000 объектов.');
  const objects = validateBoardObjects(data.objects);
  return { objects, images: validateAssets(data.images, objects) };
}

export function parseBoardFile(text) {
  return parseBoardFileContent(text).objects;
}

export function serializeBoardFile(boardId, objects, images) {
  const validated = validateBoardObjects(objects);
  const text = JSON.stringify(
    {
      format: 'amartu',
      version: 1,
      boardId,
      objects: validated,
      ...(images && { images: validateAssets(images, validated) }),
    },
    null,
    2,
  );
  checkFileSize(text);
  return text;
}
