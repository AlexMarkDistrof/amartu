import type { CanvasObject } from '../types';
import { generateUUID } from '../utils/uuid';

export interface Template {
  id: string;
  name: string;
  description: string;
  icon: string;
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

export const TEMPLATES: Template[] = [
  {
    id: 'mindmap',
    name: 'Mind Map',
    description: 'Центральная идея и ветви ассоциаций',
    icon: '🧠',
    create: (sx, sy) => {
      const objs: CanvasObject[] = [];
      // #ENG Seed the central node and its branches.
      // #RU Создаём центральный узел и его ветви.
      objs.push(sticky(sx, sy, 'Центральная идея', '#bfdbfe'));
      objs.push(sticky(sx - 250, sy - 100, 'Ветвь 1', '#fef08a'));
      objs.push(arrow(sx, sy + 75, sx - 100, sy - 25));

      objs.push(sticky(sx + 250, sy - 100, 'Ветвь 2', '#bbf7d0'));
      objs.push(arrow(sx + 150, sy + 75, sx + 250, sy - 25));

      objs.push(sticky(sx, sy + 250, 'Ветвь 3', '#fbcfe8'));
      objs.push(arrow(sx + 75, sy + 150, sx + 75, sy + 250));
      return objs;
    },
  },
  {
    id: 'kanban',
    name: 'Kanban Board',
    description: 'Колонки для управления задачами',
    icon: '📋',
    create: (sx, sy) => {
      const objs: CanvasObject[] = [];
      const cols = ['To Do', 'In Progress', 'Done'];
      const colors = ['#e5e7eb', '#fef08a', '#bbf7d0'];

      cols.forEach((name, i) => {
        const colX = sx + i * 250;
        objs.push(text(colX, sy, name, 200));
        objs.push({
          id: generateUUID(),
          type: 'shape',
          x: colX,
          y: sy + 50,
          width: 200,
          height: 400,
          text: '',
          color: '#f8fafc',
          zIndex: 0,
        });
        if (i === 0) objs.push(sticky(colX + 25, sy + 100, 'Задача 1', colors[i]));
      });
      return objs;
    },
  },
  {
    id: 'swot',
    name: 'SWOT Analysis',
    description: 'Сильные и слабые стороны, возможности и угрозы',
    icon: '📊',
    create: (sx, sy) => {
      const objs: CanvasObject[] = [];
      const quadrants = [
        { label: 'Strengths (S)', color: '#bbf7d0', x: 0, y: 0 },
        { label: 'Weaknesses (W)', color: '#fecaca', x: 200, y: 0 },
        { label: 'Opportunities (O)', color: '#bfdbfe', x: 0, y: 200 },
        { label: 'Threats (T)', color: '#fed7aa', x: 200, y: 200 },
      ];

      quadrants.forEach((q) => {
        objs.push(sticky(sx + q.x, sy + q.y, q.label, q.color));
      });
      return objs;
    },
  },
];
