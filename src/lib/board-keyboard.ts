import { create } from 'zustand';

export const boardShortcuts = {
  select: { label: 'Выделение', key: 'V' },
  sticky: { label: 'Стикер', key: 'N' },
  shapes: { label: 'Фигуры', key: 'S' },
  pen: { label: 'Рисование', key: 'P' },
  text: { label: 'Текст', key: 'T' },
  frame: { label: 'Фрейм', key: 'F' },
  arrow: { label: 'Стрелка', key: 'A' },
  import: { label: 'Добавить объекты из JSON', key: 'I' },
  export: { label: 'Экспорт доски в JSON', key: 'E' },
} as const;

export type BoardShortcut = keyof typeof boardShortcuts;
export const shortcutActions = Object.keys(boardShortcuts) as BoardShortcut[];
export const shortcutKeys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

type ShortcutPreferences = { enabled: boolean; bindings: Record<BoardShortcut, string> };
const defaults: ShortcutPreferences = {
  enabled: true,
  bindings: Object.fromEntries(
    shortcutActions.map((action) => [action, boardShortcuts[action].key]),
  ) as ShortcutPreferences['bindings'],
};
const storageKey = 'amartu.board-shortcuts.v1';

function loadPreferences(): ShortcutPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (typeof saved?.enabled !== 'boolean') return defaults;
    const keys = shortcutActions.map((action) => saved.bindings?.[action]);
    const assigned = keys.filter(Boolean);
    if (
      keys.some((key) => key !== '' && !shortcutKeys.includes(key)) ||
      new Set(assigned).size !== assigned.length
    )
      return defaults;
    return {
      enabled: saved.enabled,
      bindings: Object.fromEntries(
        shortcutActions.map((action, index) => [action, keys[index]]),
      ) as ShortcutPreferences['bindings'],
    };
  } catch {
    return defaults;
  }
}

type ShortcutStore = ShortcutPreferences & {
  setEnabled: (enabled: boolean) => void;
  assign: (action: BoardShortcut, key: string) => void;
  reset: () => void;
};

export const useBoardShortcuts = create<ShortcutStore>((set, get) => {
  function save(preferences: ShortcutPreferences) {
    set(preferences);
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      // #ENG The current tab keeps its settings if browser storage is unavailable.
      // #RU При недоступном хранилище настройки действуют в текущей вкладке.
    }
  }
  return {
    ...loadPreferences(),
    setEnabled: (enabled) => save({ enabled, bindings: get().bindings }),
    assign(action, key) {
      const { enabled, bindings } = get();
      if (
        key &&
        (!shortcutKeys.includes(key) ||
          shortcutActions.some((other) => other !== action && bindings[other] === key))
      )
        return;
      save({ enabled, bindings: { ...bindings, [action]: key } });
    },
    reset: () => save(defaults),
  };
});

export function shortcutAttributes(action: BoardShortcut, preferences: ShortcutPreferences) {
  const { label } = boardShortcuts[action];
  const key = preferences.enabled ? preferences.bindings[action] : '';
  return {
    title: key ? `${label} (${key})` : label,
    'aria-label': label,
    'aria-keyshortcuts': key || undefined,
  };
}

export function ignoresBoardShortcut(event: KeyboardEvent) {
  return (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    Boolean(document.querySelector('dialog:modal')) ||
    (event.target instanceof HTMLElement &&
      (event.target.isContentEditable ||
        Boolean(event.target.closest('input, textarea, select, [role="textbox"]'))))
  );
}

export function boardShortcutForEvent(event: KeyboardEvent) {
  const { enabled, bindings } = useBoardShortcuts.getState();
  if (
    !enabled ||
    ignoresBoardShortcut(event) ||
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  return shortcutActions.find(
    (action) => bindings[action] && event.code === `Key${bindings[action]}`,
  );
}
