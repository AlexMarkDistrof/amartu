import type { CanvasObject } from '../types';
import { generateUUID } from '../utils/uuid';

export interface Template {
  id: string;
  name: string;
  description: string;
  instructions: string[];
  create: (startX: number, startY: number) => CanvasObject[];
}

const sticky = (x: number, y: number, text: string, color: string): CanvasObject => ({
  id: generateUUID(),
  type: 'sticky',
  x,
  y,
  width: 150,
  height: 150,
  text,
  color,
  zIndex: 0,
});

const text = (x: number, y: number, textStr: string, width = 200): CanvasObject => ({
  id: generateUUID(),
  type: 'text',
  x,
  y,
  width,
  height: 50,
  text: textStr,
  color: 'transparent',
  zIndex: 0,
});

const arrow = (x1: number, y1: number, x2: number, y2: number): CanvasObject => ({
  id: generateUUID(),
  type: 'arrow',
  x: x1,
  y: y1,
  width: 0,
  height: 0,
  color: '#3b82f6',
  zIndex: 0,
  points: [0, 0, x2 - x1, y2 - y1],
});

const frame = (
  x: number,
  y: number,
  title: string,
  width: number,
  height: number,
): CanvasObject => ({
  ...text(x, y, title, width),
  type: 'frame',
  height,
  color: '#ffffff',
});

const pastel = ['#bfdbfe', '#fef08a', '#bbf7d0', '#fbcfe8'];

function columns(
  x: number,
  y: number,
  sections: [title: string, notes: string[]][],
): CanvasObject[] {
  return sections.flatMap(([title, notes], index) => {
    const left = x + index * 240;
    return [
      frame(left, y, title, 216, 104 + notes.length * 118),
      ...notes.map((label, row) => ({
        ...sticky(left + 18, y + 22 + row * 118, label, pastel[index % pastel.length]),
        width: 180,
        height: 96,
      })),
    ];
  });
}

export const TEMPLATES: Template[] = [
  {
    id: 'mindmap',
    name: 'Карта идей',
    description:
      'Разложите большую тему на связанные вопросы и соберите идеи вокруг общего центра.',
    instructions: [
      'Назовите центральную идею.',
      'Переименуйте ветви и добавляйте к ним новые заметки.',
    ],
    create: (sx, sy) => {
      const objs: CanvasObject[] = [];
      // #ENG Seed the central node and its branches.
      // #RU Создаём центральный узел и его ветви.
      const center = sticky(sx, sy, 'Центральная идея', '#bfdbfe');
      const branches = [
        sticky(sx - 245, sy - 130, 'Возможности', '#fef08a'),
        sticky(sx + 245, sy - 130, 'Ограничения', '#bbf7d0'),
        sticky(sx, sy + 228, 'Следующие шаги', '#fbcfe8'),
      ];
      objs.push(center, ...branches);
      for (const branch of branches) {
        objs.push({
          ...arrow(center.x, center.y, branch.x, branch.y),
          startObjectId: center.id,
          endObjectId: branch.id,
        });
      }
      return objs;
    },
  },
  {
    id: 'kanban',
    name: 'Канбан-доска',
    description: 'Следите за работой команды и перемещайте задачи между статусами.',
    instructions: [
      'Запишите задачи на отдельных стикерах.',
      'Переносите карточки по мере выполнения.',
    ],
    create: (x, y) =>
      columns(x, y, [
        ['В планах', ['Подготовить материалы', 'Согласовать сроки']],
        ['В работе', ['Собрать обратную связь', 'Уточнить требования']],
        ['Готово', ['Провести встречу', 'Назначить ответственных']],
      ]),
  },
  {
    id: 'swot',
    name: 'SWOT-анализ',
    description: 'Сравните сильные и слабые стороны проекта с возможностями и рисками извне.',
    instructions: [
      'Заполните четыре сектора конкретными наблюдениями.',
      'Выберите, на что опереться и какие риски обсудить первыми.',
    ],
    create: (sx, sy) => {
      const objs: CanvasObject[] = [];
      const quadrants = [
        { label: 'Сильные стороны', color: '#bbf7d0', x: 0, y: 0 },
        { label: 'Слабые стороны', color: '#fecaca', x: 200, y: 0 },
        { label: 'Возможности', color: '#bfdbfe', x: 0, y: 200 },
        { label: 'Угрозы', color: '#fed7aa', x: 200, y: 200 },
      ];

      quadrants.forEach((q) => {
        objs.push(sticky(sx + q.x, sy + q.y, q.label, q.color));
      });
      return objs;
    },
  },
  {
    id: 'retro',
    name: 'Ретроспектива',
    description: 'Подведите итоги итерации и договоритесь о конкретных изменениях в работе.',
    instructions: [
      'Дайте каждому время записать наблюдения.',
      'Выберите одно или два действия и назначьте ответственных.',
    ],
    create: (x, y) =>
      columns(x, y, [
        ['Что получилось', ['Что помогало команде?', 'Что стоит сохранить?']],
        ['Что мешало', ['Где мы теряли время?', 'Чего нам не хватало?']],
        ['Что попробуем', ['Действие на следующую итерацию', 'Ответственный и срок']],
      ]),
  },
  {
    id: 'cjm',
    name: 'Карта пути клиента',
    description:
      'Проследите путь клиента от знакомства с продуктом до результата и найдите точки улучшения.',
    instructions: [
      'Назовите этапы из конкретного сценария.',
      'На каждом этапе отметьте действие клиента, барьер и возможность.',
    ],
    create: (x, y) =>
      columns(x, y, [
        ['Знакомство', ['Как узнал о продукте?', 'Что осталось непонятным?', 'Что упростить?']],
        ['Выбор', ['Что сравнивает?', 'Что мешает решить?', 'Как помочь с выбором?']],
        ['Покупка', ['Что нужно сделать?', 'Где может остановиться?', 'Как убрать лишний шаг?']],
        [
          'Первый результат',
          ['Что хочет получить?', 'Что вызывает вопросы?', 'Что объяснить заранее?'],
        ],
      ]),
  },
  {
    id: 'okr',
    name: 'Цели и результаты',
    description: 'Свяжите общую цель с измеримыми ключевыми результатами на период.',
    instructions: [
      'Сформулируйте один ожидаемый результат для команды.',
      'Для каждого показателя укажите текущее значение, цель и срок.',
    ],
    create: (x, y) => [
      { ...sticky(x, y, 'Цель периода', '#bfdbfe'), width: 696, height: 102, isBold: true },
      ...columns(x, y + 159, [
        ['Результат 1', ['Показатель', 'Было → цель']],
        ['Результат 2', ['Показатель', 'Было → цель']],
        ['Результат 3', ['Показатель', 'Было → цель']],
      ]),
    ],
  },
  {
    id: 'lesson',
    name: 'План занятия',
    description: 'Разложите урок или воркшоп на знакомство с темой, практику и обсуждение.',
    instructions: [
      'Определите цель и вопрос для начала.',
      'Добавьте задание, а в конце соберите ответы и вопросы участников.',
    ],
    create: (x, y) =>
      columns(x, y, [
        ['Вступление', ['Цель занятия', 'Вопрос для разминки']],
        ['Практика', ['Задание', 'Материалы и время']],
        ['Итоги', ['Что получилось?', 'Что ещё обсудить?']],
      ]),
  },
];
