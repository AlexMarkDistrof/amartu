import type { CanvasObject } from '../types';
import { generateUUID } from '../utils/uuid';

export const TEMPLATE_CATEGORIES = [
  'Задачи',
  'Планирование',
  'Схемы',
  'Встречи',
  'Исследования',
] as const;

export interface Template {
  id: string;
  name: string;
  category: (typeof TEMPLATE_CATEGORIES)[number];
  keywords?: string;
  description: string;
  instructions: string[];
  create: (startX: number, startY: number, example?: boolean) => CanvasObject[];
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
  example = true,
): CanvasObject[] {
  return sections.flatMap(([title, notes], index) => {
    const left = x + index * 240;
    return [
      frame(left, y, title, 216, 104 + notes.length * 118),
      ...notes.map((label, row) => ({
        ...sticky(
          left + 18,
          y + 22 + row * 118,
          example ? label : '',
          pastel[index % pastel.length],
        ),
        width: 180,
        height: 96,
      })),
    ];
  });
}

function task(x: number, y: number, label: string, width = 224, checked = false): CanvasObject {
  return {
    ...text(x, y, label, width),
    type: 'checkbox',
    height: 42,
    color: '#3d638e',
    checked,
  };
}

function heading(x: number, y: number, label: string, width: number): CanvasObject {
  return { ...text(x, y, label, width), height: 32, fontSize: 20, isBold: true };
}

function cell(
  x: number,
  y: number,
  width: number,
  height: number,
  label: string,
  color: string,
): CanvasObject {
  return { ...sticky(x, y, label, color), type: 'rect', width, height };
}

function connect(from: CanvasObject, to: CanvasObject): CanvasObject {
  return {
    ...arrow(
      from.x + from.width / 2,
      from.y + from.height / 2,
      to.x + to.width / 2,
      to.y + to.height / 2,
    ),
    startObjectId: from.id,
    endObjectId: to.id,
  };
}

function taskColumns(
  x: number,
  y: number,
  sections: [title: string, notes: string[]][],
  example: boolean,
): CanvasObject[] {
  return sections.flatMap(([title, notes], index) => {
    const left = x + index * 218;
    const rowWidth = 190;
    return [
      frame(left, y, title, 206, 30 + notes.length * 54),
      ...notes.map((label, row) =>
        task(left + 8, y + 16 + row * 54, example ? label : '', rowWidth),
      ),
    ];
  });
}

function table(
  x: number,
  y: number,
  title: string,
  headers: string[],
  rows: string[][],
  example: boolean,
): CanvasObject[] {
  const width = headers.length * 192 + 20;
  return [
    frame(x, y, title, width, 76 + rows.length * 60),
    ...headers.map((label, column) => heading(x + 20 + column * 192, y + 20, label, 174)),
    ...rows.flatMap((values, row) =>
      values.map((label, column) =>
        cell(
          x + 12 + column * 192,
          y + 66 + row * 60,
          180,
          48,
          example ? label : '',
          column ? '#eef2f7' : '#dbeafe',
        ),
      ),
    ),
  ];
}

export const TEMPLATES: Template[] = [
  {
    id: 'mindmap',
    name: 'Карта идей',
    category: 'Схемы',
    keywords: 'mind map интеллект карта майндмэп',
    description:
      'Разложите большую тему на связанные вопросы и соберите идеи вокруг общего центра.',
    instructions: [
      'Назовите центральную идею.',
      'Переименуйте ветви и подветви. Чтобы расширить карту, соедините новый блок с одной из ветвей.',
    ],
    create: (x, y, example = true) => {
      const center = {
        ...cell(x + 444, y + 100, 172, 76, 'Центральная идея', '#dbeafe'),
        isBold: true,
      };
      const left = cell(x + 218, y + 76, 142, 66, example ? 'Возможности' : '', '#fef3c7');
      const right = cell(x + 700, y + 76, 142, 66, example ? 'Ограничения' : '', '#bbf7d0');
      const step = cell(x + 459, y + 233, 142, 66, example ? 'Следующие шаги' : '', '#fbcfe8');
      const ideas = [
        cell(x, y + 12, 158, 54, example ? 'Что ускорить?' : '', '#fffbeb'),
        cell(x, y + 125, 158, 54, example ? 'Где упростить?' : '', '#fffbeb'),
        cell(x + 903, y + 12, 158, 54, example ? 'Сроки' : '', '#dcfce7'),
        cell(x + 903, y + 125, 158, 54, example ? 'Ресурсы' : '', '#dcfce7'),
      ];
      return [
        connect(center, left),
        connect(center, right),
        connect(center, step),
        connect(left, ideas[0]),
        connect(left, ideas[1]),
        connect(right, ideas[2]),
        connect(right, ideas[3]),
        center,
        left,
        right,
        step,
        ...ideas,
      ];
    },
  },
  {
    id: 'kanban',
    name: 'Канбан-доска',
    category: 'Задачи',
    keywords: 'kanban статусы задачи',
    description: 'Следите за работой команды и перемещайте задачи между статусами.',
    instructions: [
      'Запишите задачи на отдельных стикерах.',
      'Переносите карточки по мере выполнения.',
    ],
    create: (x, y, example) =>
      columns(
        x,
        y,
        [
          ['В планах', ['Подготовить материалы', 'Согласовать сроки']],
          ['В работе', ['Собрать обратную связь', 'Уточнить требования']],
          ['Готово', ['Провести встречу', 'Назначить ответственных']],
        ],
        example,
      ),
  },
  {
    id: 'swot',
    name: 'SWOT-анализ',
    category: 'Исследования',
    keywords: 'свот стратегия матрица',
    description: 'Сравните сильные и слабые стороны проекта с возможностями и рисками извне.',
    instructions: [
      'Заполните четыре сектора конкретными наблюдениями.',
      'Выберите, на что опереться и какие риски обсудить первыми.',
    ],
    create: (sx, sy, example = true) => {
      const objs: CanvasObject[] = [];
      const quadrants = [
        { label: 'Сильные стороны', color: '#bbf7d0', x: 0, y: 0 },
        { label: 'Слабые стороны', color: '#fecaca', x: 200, y: 0 },
        { label: 'Возможности', color: '#bfdbfe', x: 0, y: 200 },
        { label: 'Угрозы', color: '#fed7aa', x: 200, y: 200 },
      ];

      quadrants.forEach((q) => {
        objs.push(frame(sx + q.x, sy + q.y, q.label, 176, 150), {
          ...sticky(sx + q.x + 16, sy + q.y + 16, example ? 'Запишите наблюдение' : '', q.color),
          width: 144,
          height: 118,
        });
      });
      return objs;
    },
  },
  {
    id: 'retro',
    name: 'Ретроспектива',
    category: 'Встречи',
    keywords: 'retro retrospective итоги start stop continue',
    description: 'Подведите итоги итерации и договоритесь о конкретных изменениях в работе.',
    instructions: [
      'Дайте каждому время записать наблюдения.',
      'Выберите одно или два действия и назначьте ответственных.',
    ],
    create: (x, y, example) =>
      columns(
        x,
        y,
        [
          ['Что получилось', ['Что помогало команде?', 'Что стоит сохранить?']],
          ['Что мешало', ['Где мы теряли время?', 'Чего нам не хватало?']],
          ['Что попробуем', ['Действие на следующую итерацию', 'Ответственный и срок']],
        ],
        example,
      ),
  },
  {
    id: 'cjm',
    name: 'Карта пути клиента',
    category: 'Исследования',
    keywords: 'cjm customer journey map исследование',
    description:
      'Проследите путь клиента от знакомства с продуктом до результата и найдите точки улучшения.',
    instructions: [
      'Назовите этапы из конкретного сценария.',
      'На каждом этапе отметьте действие клиента, барьер и возможность.',
    ],
    create: (x, y, example) =>
      columns(
        x,
        y,
        [
          ['Знакомство', ['Как узнал о продукте?', 'Что осталось непонятным?', 'Что упростить?']],
          ['Выбор', ['Что сравнивает?', 'Что мешает решить?', 'Как помочь с выбором?']],
          ['Покупка', ['Что нужно сделать?', 'Где может остановиться?', 'Как убрать лишний шаг?']],
          [
            'Первый результат',
            ['Что хочет получить?', 'Что вызывает вопросы?', 'Что объяснить заранее?'],
          ],
        ],
        example,
      ),
  },
  {
    id: 'okr',
    name: 'Цели и результаты',
    category: 'Планирование',
    keywords: 'okr показатели метрики',
    description: 'Свяжите общую цель с измеримыми ключевыми результатами на период.',
    instructions: [
      'Сформулируйте один ожидаемый результат для команды.',
      'Для каждого показателя укажите текущее значение, цель и срок.',
    ],
    create: (x, y, example) => [
      { ...sticky(x, y, 'Цель периода', '#bfdbfe'), width: 696, height: 102, isBold: true },
      ...columns(
        x,
        y + 159,
        [
          ['Результат 1', ['Показатель', 'Было → цель']],
          ['Результат 2', ['Показатель', 'Было → цель']],
          ['Результат 3', ['Показатель', 'Было → цель']],
        ],
        example,
      ),
    ],
  },
  {
    id: 'lesson',
    name: 'План занятия',
    category: 'Встречи',
    keywords: 'воркшоп урок обучение',
    description: 'Разложите урок или воркшоп на знакомство с темой, практику и обсуждение.',
    instructions: [
      'Определите цель и вопрос для начала.',
      'Добавьте задание, а в конце соберите ответы и вопросы участников.',
    ],
    create: (x, y, example) =>
      columns(
        x,
        y,
        [
          ['Вступление', ['Цель занятия', 'Вопрос для разминки']],
          ['Практика', ['Задание', 'Материалы и время']],
          ['Итоги', ['Что получилось?', 'Что ещё обсудить?']],
        ],
        example,
      ),
  },
  {
    id: 'checklist',
    name: 'Чек-лист',
    category: 'Задачи',
    keywords: 'checklist to do todo список дел',
    description: 'Общий список действий для подготовки к запуску или регулярного процесса.',
    instructions: [
      'Дважды нажмите на текст пункта, чтобы переименовать его.',
      'Нажмите на квадрат рядом с пунктом, чтобы отметить выполнение.',
    ],
    create: (x, y, example = true) => [
      frame(x, y, 'Чек-лист запуска', 368, 247),
      ...['Проверить материалы', 'Согласовать дату', 'Сообщить команде', 'Проверить результат'].map(
        (label, index) =>
          task(x + 18, y + 18 + index * 55, example ? label : '', 332, example && index === 0),
      ),
    ],
  },
  {
    id: 'weekly',
    name: 'План на неделю',
    category: 'Планирование',
    keywords: 'weekly planner календарь расписание',
    description: 'Распределите работу по будням и отмечайте выполненные задачи рядом с планом.',
    instructions: [
      'Разложите задачи по дням.',
      'Перетащите пункт в другой день, если планы меняются.',
    ],
    create: (x, y, example = true) =>
      taskColumns(
        x,
        y,
        [
          ['Понедельник', ['Уточнить приоритеты', 'Быстрый созвон']],
          ['Вторник', ['Собрать черновик', 'Проверить сроки']],
          ['Среда', ['Показать прогресс', 'Собрать вопросы']],
          ['Четверг', ['Внести правки', 'Проверить итог']],
          ['Пятница', ['Подвести итоги', 'Запланировать неделю']],
        ],
        example,
      ),
  },
  {
    id: 'action-plan',
    name: 'План действий',
    category: 'Планирование',
    keywords: 'action plan поручения владелец дедлайн',
    description: 'Превратите договорённости в шаги с ответственными и сроками.',
    instructions: [
      'Выделите конкретное действие из каждой договорённости.',
      'Укажите ответственного, срок и статус.',
    ],
    create: (x, y, example = true) =>
      table(
        x,
        y,
        'План действий',
        ['Действие', 'Ответственный', 'Срок', 'Статус'],
        [
          ['Собрать требования', 'Анна', 'Понедельник', 'Готово'],
          ['Проверить прототип', 'Илья', 'Среда', 'В работе'],
          ['Показать команде', 'Мария', 'Пятница', 'К началу'],
        ],
        example,
      ),
  },
  {
    id: 'project-plan',
    name: 'План проекта',
    category: 'Планирование',
    keywords: 'project planning риски ресурсы команда',
    description:
      'Соберите цели, критерии успеха, ресурсы и риски проекта рядом с ближайшими задачами.',
    instructions: [
      'Согласуйте ожидаемый результат и ограничения.',
      'Укажите первые задачи, сроки и ответственных.',
    ],
    create: (x, y, example = true) => [
      ...columns(
        x,
        y,
        [
          ['Цель и критерии', ['Собрать пилот', 'Проверить с 5 клиентами']],
          ['Объём и ресурсы', ['Входит первый сценарий', 'Дизайн и разработка']],
          ['Риски', ['Зависимость от данных', 'Запас времени на правки']],
          ['Первые шаги', ['Разбить работу на этапы', 'Назначить владельцев']],
        ],
        example,
      ),
    ],
  },
  {
    id: 'eisenhower',
    name: 'Матрица Эйзенхауэра',
    category: 'Задачи',
    keywords: 'eisenhower priority matrix срочность важность приоритеты',
    description: 'Разложите задачи по срочности и важности, чтобы решить, за что взяться сегодня.',
    instructions: [
      'Поместите задачи в подходящий сектор.',
      'Пересматривайте приоритеты, когда меняются сроки или цели.',
    ],
    create: (x, y, example = true) => [
      ...columns(
        x,
        y,
        [
          ['Сделать · срочно и важно', ['Исправить сбой перед запуском']],
          ['Запланировать · важно', ['Подготовить план следующего этапа']],
        ],
        example,
      ),
      ...columns(
        x,
        y + 268,
        [
          ['Делегировать · срочно', ['Собрать данные к встрече']],
          ['Отложить · неважно', ['Пересмотреть старые заметки']],
        ],
        example,
      ),
    ],
  },
  {
    id: 'gantt',
    name: 'Диаграмма Ганта',
    category: 'Планирование',
    keywords: 'gantt timeline график сроки зависимости',
    description: 'Разложите работы по неделям и покажите, какие этапы зависят друг от друга.',
    instructions: [
      'Перемещайте и растягивайте полосы по неделям, чтобы обозначить сроки.',
      'Соедините полосы стрелками, если следующая работа зависит от предыдущей.',
    ],
    create: (x, y, example = true) => {
      const stages = ['Исследование', 'Прототип', 'Проверка', 'Запуск'];
      const bars = [
        cell(x + 181, y + 73, 168, 40, example ? stages[0] : '', '#dbeafe'),
        cell(x + 326, y + 125, 198, 40, example ? stages[1] : '', '#fde9aa'),
        cell(x + 502, y + 177, 154, 40, example ? stages[2] : '', '#bbf7d0'),
        cell(x + 670, y + 229, 188, 40, example ? stages[3] : '', '#e7dafe'),
      ];
      return [
        frame(x, y, 'Диаграмма Ганта', 888, 300),
        ...Array.from({ length: 4 }, (_, index) => {
          const left = x + 174 + index * 174;
          return [
            cell(left, y + 64, 168, 217, '', index % 2 ? '#f3f6fa' : '#edf2f8'),
            heading(left + 10, y + 22, `Неделя ${index + 1}`, 156),
            {
              ...text(
                x + 16,
                y + 84 + index * 52,
                example ? stages[index] : `Этап ${index + 1}`,
                145,
              ),
              fontSize: 16,
            },
          ];
        }).flat(),
        ...(example ? bars.slice(0, -1).map((bar, index) => connect(bar, bars[index + 1])) : []),
        ...bars,
      ];
    },
  },
  {
    id: 'roadmap',
    name: 'Дорожная карта',
    category: 'Планирование',
    keywords: 'roadmap roadmap продукта now next later',
    description:
      'Покажите, что команда делает сейчас, что возьмёт дальше и что оставит на будущее.',
    instructions: [
      'Расположите инициативы по горизонту работы.',
      'Обновляйте порядок после обсуждения приоритетов.',
    ],
    create: (x, y, example) =>
      columns(
        x,
        y,
        [
          ['Сейчас', ['Проверить первый сценарий', 'Исправить ошибки входа']],
          ['Дальше', ['Собрать обратную связь', 'Упростить подключение команды']],
          ['Позже', ['Расширить интеграции', 'Добавить отчёты']],
        ],
        example,
      ),
  },
  {
    id: 'flowchart',
    name: 'Блок-схема процесса',
    category: 'Схемы',
    keywords: 'flowchart workflow ромб развилка',
    description:
      'Покажите путь от входящего запроса до результата, включая точку принятия решения.',
    instructions: [
      'Подпишите начало, шаги и возможные выходы.',
      'Свяжите блоки стрелками, а решение выделите ромбом.',
    ],
    create: (x, y, example = true) => {
      const start = {
        ...cell(x, y + 108, 140, 64, example ? 'Новая заявка' : '', '#dbeafe'),
        type: 'circle',
      } as const;
      const review = cell(x + 202, y + 108, 152, 64, example ? 'Проверка' : '', '#e7dafe');
      const decision = {
        ...cell(x + 414, y + 86, 148, 108, example ? 'Готово?' : '', '#fde9aa'),
        type: 'diamond',
      } as const;
      const approve = cell(x + 636, y + 34, 158, 64, example ? 'Согласовать' : '', '#bbf7d0');
      const revise = cell(x + 636, y + 194, 158, 64, example ? 'Доработать' : '', '#fce7f3');
      return [
        connect(start, review),
        connect(review, decision),
        connect(decision, approve),
        connect(decision, revise),
        start,
        review,
        decision,
        approve,
        revise,
      ];
    },
  },
  {
    id: 'meeting',
    name: 'Повестка встречи',
    category: 'Встречи',
    keywords: 'meeting agenda протокол решения',
    description: 'Зафиксируйте повестку, решения и поручения команды на одной доске.',
    instructions: [
      'Добавьте темы до начала встречи.',
      'Запишите решения и отметьте выполненные поручения.',
    ],
    create: (x, y, example = true) => [
      ...columns(
        x,
        y,
        [
          ['Повестка', ['Цель встречи', 'Вопросы на обсуждение']],
          ['Решения', ['С чем согласились', 'Что обсудим позже']],
        ],
        example,
      ),
      ...taskColumns(x + 480, y, [['Поручения', ['Уточнить сроки', 'Отправить итоги']]], example),
    ],
  },
  {
    id: 'brainstorm',
    name: 'Мозговой штурм',
    category: 'Встречи',
    keywords: 'brainstorm идеи ideation',
    description:
      'Соберите идеи, сгруппируйте похожие предложения и выберите, что проверить первым.',
    instructions: [
      'Начните с одного вопроса для всей команды.',
      'Запишите идеи по одной на стикер и переместите лучшие в колонку проверки.',
    ],
    create: (x, y, example) => [
      heading(x, y, 'Как мы можем решить задачу?', 600),
      ...columns(
        x,
        y + 68,
        [
          ['Свободные идеи', ['Что можно убрать?', 'Что можно объединить?']],
          ['Темы', ['Доступность', 'Скорость']],
          ['Проверим первыми', ['Быстрый эксперимент', 'Критерий успеха']],
        ],
        example,
      ),
    ],
  },
  {
    id: 'sprint',
    name: 'Планирование спринта',
    category: 'Задачи',
    keywords: 'sprint scrum backlog бэклог итерация',
    description: 'Сформулируйте цель спринта и выберите задачи, которые команда готова взять.',
    instructions: [
      'Уточните цель и ограничения спринта.',
      'Перенесите согласованные задачи из бэклога в план.',
    ],
    create: (x, y, example = true) => [
      heading(x, y, 'Цель спринта', 400),
      ...taskColumns(
        x,
        y + 68,
        [
          ['Бэклог', ['Подготовить отчёт', 'Обновить подсказки']],
          ['В спринте', ['Проверить сценарий', 'Добавить автоматизацию']],
          ['Проверить результат', ['Обновить критерии', 'Показать команде']],
        ],
        example,
      ),
    ],
  },
];
