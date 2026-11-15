import { Ellipsis } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

export type BoardAction = {
  label: string;
  run: () => void;
  danger?: boolean;
};

export function useBoardActions() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  function close(restoreFocus = false) {
    setPosition(null);
    if (restoreFocus) trigger.current?.focus();
  }

  function openAtTrigger() {
    const bounds = trigger.current?.getBoundingClientRect();
    if (bounds) setPosition({ x: bounds.right - 192, y: bounds.bottom + 5 });
  }

  function openContext(event: MouseEvent<HTMLElement>) {
    event.preventDefault();
    if (event.clientX || event.clientY) setPosition({ x: event.clientX, y: event.clientY });
    else openAtTrigger();
  }

  return { trigger, position, close, openAtTrigger, openContext };
}

export function BoardActions({
  menu,
  title,
  className,
  actions,
}: {
  menu: ReturnType<typeof useBoardActions>;
  title: string;
  className: string;
  actions: BoardAction[];
}) {
  const popup = useRef<HTMLDivElement>(null);
  const { position, trigger } = menu;

  useLayoutEffect(() => {
    const element = popup.current;
    if (!position || !element) return;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(position.x, window.innerWidth - width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(position.y, window.innerHeight - height - 8))}px`;
    element.querySelector('button')?.focus({ preventScroll: true });

    function dismiss(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !element?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        menu.close();
    }
    function resize() {
      menu.close(true);
    }
    window.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('resize', resize);
    };
  }, [position, trigger]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-label={`Действия с доской «${title}»`}
        aria-haspopup="menu"
        aria-expanded={Boolean(position)}
        title="Действия с доской"
        onClick={() => (position ? menu.close(true) : menu.openAtTrigger())}
      >
        <Ellipsis size={17} aria-hidden="true" />
      </button>
      {position &&
        createPortal(
          <div
            ref={popup}
            className="board-actions-menu"
            role="menu"
            aria-label="Действия с доской"
            onKeyDown={(event) => {
              if (event.key === 'Escape' || event.key === 'Tab') {
                if (event.key === 'Escape') event.preventDefault();
                menu.close(true);
                return;
              }
              const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
              if (!move) return;
              event.preventDefault();
              const buttons = Array.from(popup.current?.querySelectorAll('button') ?? []);
              const current = buttons.findIndex((button) => button === document.activeElement);
              buttons[(current + move + buttons.length) % buttons.length]?.focus();
            }}
          >
            {actions.map(({ label, run, danger }) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={danger ? 'board-action-danger' : undefined}
                onClick={() => {
                  menu.close(true);
                  run();
                }}
              >
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
