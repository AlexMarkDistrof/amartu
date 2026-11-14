import { useEffect, useState } from 'react';
import { awareness } from '../lib/yjs';
import { useCanvasStore } from '../stores/canvasStore';
import type { User } from '../lib/user';

interface CursorState {
  clientId: number;
  user: User;
  cursor: { x: number; y: number };
}

export function RemoteCursors() {
  const [cursors, setCursors] = useState<CursorState[]>([]);
  const { scale, stagePos } = useCanvasStore();
  const localClientId = awareness.clientID;

  useEffect(() => {
    const update = () => {
      const states = awareness.getStates();
      const newCursors: CursorState[] = [];

      states.forEach((state, clientId) => {
        // #ENG Render remote cursors only.
        // #RU Отображаем курсоры только других участников.
        if (clientId !== localClientId && state.user && state.cursor) {
          newCursors.push({
            clientId,
            user: state.user as User,
            cursor: state.cursor as { x: number; y: number },
          });
        }
      });

      setCursors(newCursors);
    };

    awareness.on('change', update);
    return () => awareness.off('change', update);
  }, [localClientId]);

  return (
    <>
      {cursors.map((c) => {
        // #ENG Convert board coordinates to screen coordinates using the local camera.
        // #RU Переводим координаты доски в экранные с учётом локальной камеры.
        const screenX = stagePos.x + c.cursor.x * scale;
        const screenY = stagePos.y + c.cursor.y * scale;

        return (
          <div
            key={c.clientId}
            className="absolute pointer-events-none z-50 transition-transform duration-75 ease-out"
            style={{
              left: 0,
              top: 0,
              transform: `translate(${screenX}px, ${screenY}px)`,
            }}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.2))' }}
            >
              <path
                d="M5.5 3.5L19 12L12 13.5L9 21L5.5 3.5Z"
                fill={c.user.color}
                stroke="white"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            <div
              className="absolute top-5 left-4 px-2 py-0.5 rounded text-xs font-medium text-white whitespace-nowrap shadow-sm"
              style={{ backgroundColor: c.user.color }}
            >
              {c.user.name}
            </div>
          </div>
        );
      })}
      ф
    </>
  );
}
