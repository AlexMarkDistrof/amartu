import type { CanvasObject } from '../types';
import type { toolShortcuts } from './board-keyboard';

type ToolExample = {
  id: string;
  tool: keyof typeof toolShortcuts;
  category: (typeof TOOL_CATEGORIES)[number];
  keywords?: string;
  name: string;
  description: string;
  instructions: string[];
  preview: CanvasObject[];
  preset?: { stickyColor: string } | { penColor: string; penWidth: number; penOpacity: number };
};

export const TOOL_CATEGORIES = ['Основные', 'Фигуры', 'Рисование', 'Организация'] as const;

function object(
  type: CanvasObject['type'],
  color: string,
  options: Partial<CanvasObject> = {},
): CanvasObject {
  return { id: type, type, color, x: 0, y: 0, width: 190, height: 120, zIndex: 0, ...options };
}

export const TOOL_EXAMPLES: ToolExample[] = [
  {
    id: 'select',
    tool: 'select',
    category: 'Основные',
    name: 'Выделение',
    description: 'Выбирайте, перемещайте и изменяйте объекты.',
    instructions: [
      'Кликните по объекту или обведите несколько объектов рамкой.',
      'Удерживайте Shift, чтобы добавить объект к выделению.',
    ],
    preview: [
      object('rect', '#dcd3f4', {
        isTransparent: true,
        strokeColor: '#8b74c8',
        width: 228,
        height: 132,
      }),
      object('sticky', '#dcd3f4', { x: 14, y: 16, width: 92, height: 100, text: 'Идея' }),
      object('circle', '#bfdbfe', { x: 129, y: 19, width: 82, height: 94 }),
    ],
  },
  {
    id: 'sticky',
    tool: 'sticky',
    category: 'Основные',
    name: 'Стикер',
    description: 'Записывайте идеи на цветных заметках.',
    instructions: [
      'Кликните по холсту, чтобы оставить стикер.',
      'Дважды нажмите на него инструментом выделения, чтобы изменить текст.',
    ],
    preview: [
      object('sticky', '#fef08a', {
        width: 156,
        height: 132,
        text: 'Идея для команды',
        isBold: true,
      }),
    ],
  },
  {
    id: 'text',
    tool: 'text',
    category: 'Основные',
    name: 'Текст',
    description: 'Добавляйте заголовки, подписи и пояснения.',
    instructions: [
      'Кликните по холсту, чтобы поставить текстовый блок.',
      'Выделите блок, чтобы изменить шрифт, цвет или выравнивание.',
    ],
    preview: [
      object('text', 'transparent', {
        id: 'title',
        width: 230,
        height: 44,
        text: 'План проекта',
        fontSize: 30,
        isBold: true,
      }),
      object('text', 'transparent', {
        id: 'body',
        y: 52,
        width: 230,
        height: 62,
        text: 'Цель, этапы и сроки',
        fontSize: 19,
      }),
    ],
  },
  {
    id: 'rect',
    tool: 'rect',
    category: 'Фигуры',
    name: 'Прямоугольник',
    description: 'Выделяйте блоки и стройте схемы из прямоугольников.',
    instructions: [
      'Кликните по холсту для стандартного размера или протяните рамку нужного размера.',
    ],
    preview: [object('rect', '#bfdbfe', { width: 182, height: 105, text: 'Шаг процесса' })],
  },
  {
    id: 'circle',
    tool: 'circle',
    category: 'Фигуры',
    name: 'Круг и эллипс',
    description: 'Обозначайте этапы и акцентные узлы округлыми фигурами.',
    instructions: ['Клик создаёт круг. Протяните фигуру, чтобы задать её пропорции.'],
    preview: [object('circle', '#bbf7d0', { width: 156, height: 108, text: 'Этап' })],
  },
  {
    id: 'triangle',
    tool: 'triangle',
    category: 'Фигуры',
    name: 'Треугольник',
    description: 'Отмечайте события и развилки на схеме.',
    instructions: ['Кликните по холсту или протяните фигуру нужного размера.'],
    preview: [object('triangle', '#fbcfe8', { width: 166, height: 116 })],
  },
  {
    id: 'diamond',
    tool: 'diamond',
    category: 'Фигуры',
    name: 'Ромб',
    keywords: 'diamond решение развилка блок схема',
    description: 'Добавляйте развилки и точки принятия решений на блок-схемах.',
    instructions: [
      'Нарисуйте ромб на холсте.',
      'Подпишите вопрос и проведите стрелки к возможным исходам.',
    ],
    preview: [object('diamond', '#fde9aa', { width: 186, height: 118, text: 'Готово?' })],
  },
  {
    id: 'arrow',
    tool: 'arrow',
    category: 'Фигуры',
    keywords: 'связь линия коннектор',
    name: 'Стрелка',
    description: 'Показывайте связи между объектами и направление процесса.',
    instructions: [
      'Протяните стрелку между объектами. Привязанные концы будут следовать за ними при перемещении.',
    ],
    preview: [
      object('rect', '#bfdbfe', { id: 'first', width: 92, height: 58 }),
      object('rect', '#bbf7d0', { id: 'second', x: 168, y: 36, width: 92, height: 58 }),
      object('arrow', '#5279b5', {
        width: 0,
        height: 0,
        points: [0, 0, 168, 36],
        startObjectId: 'first',
        endObjectId: 'second',
      }),
    ],
  },
  {
    id: 'pen',
    tool: 'pen',
    category: 'Рисование',
    keywords: 'ручка карандаш перо',
    preset: { penColor: '#1f2937', penWidth: 3, penOpacity: 1 },
    name: 'Рисование',
    description: 'Рисуйте от руки мышью, пальцем или стилусом.',
    instructions: ['Выберите цвет и толщину в панели рисования, затем проведите линию по холсту.'],
    preview: [
      object('pen', '#7461b0', {
        width: 0,
        height: 0,
        strokeWidth: 7,
        points: [0, 74, 27, 42, 56, 59, 86, 22, 119, 65, 149, 54, 184, 10],
      }),
    ],
  },
  {
    id: 'highlighter',
    tool: 'pen',
    category: 'Рисование',
    name: 'Маркер',
    keywords: 'highlighter выделение штрих',
    preset: { penColor: '#eab308', penWidth: 18, penOpacity: 0.38 },
    description: 'Выделяйте важное полупрозрачным широким штрихом.',
    instructions: ['Проведите по фразе или обведите область.'],
    preview: [
      object('text', 'transparent', {
        width: 180,
        height: 37,
        fontSize: 23,
        text: 'Главная мысль',
      }),
      object('pen', '#eab308', {
        y: 12,
        width: 0,
        height: 0,
        strokeWidth: 18,
        opacity: 0.38,
        points: [0, 5, 60, 4, 121, 1, 166, 3],
      }),
    ],
  },
  {
    id: 'checkbox',
    tool: 'checkbox',
    category: 'Организация',
    name: 'Чекбокс',
    keywords: 'checkbox галочка задача список',
    description: 'Добавляйте задачи с отметкой выполнения прямо на доску.',
    instructions: [
      'Кликните по холсту, чтобы добавить пункт.',
      'Выберите «Выделение» и нажмите на квадрат, чтобы отметить выполнение.',
    ],
    preview: [
      object('checkbox', '#3d638e', {
        id: 'done',
        width: 218,
        height: 42,
        text: 'Собрать идеи',
        checked: true,
      }),
      object('checkbox', '#3d638e', {
        id: 'todo',
        y: 54,
        width: 218,
        height: 42,
        text: 'Выбрать решение',
      }),
    ],
  },
  {
    id: 'frame',
    tool: 'frame',
    category: 'Организация',
    name: 'Фрейм',
    description: 'Организуйте связанные материалы в именованную область.',
    instructions: [
      'Протяните рамку вокруг будущего раздела.',
      'При переносе фрейма перемещаются и полностью вложенные незаблокированные объекты.',
    ],
    preview: [
      object('frame', '#ffffff', { width: 252, height: 125, text: 'Раздел проекта' }),
      object('sticky', '#fef08a', { x: 29, y: 22, width: 84, height: 81 }),
      object('rect', '#bfdbfe', { x: 137, y: 22, width: 86, height: 81 }),
    ],
  },
];
