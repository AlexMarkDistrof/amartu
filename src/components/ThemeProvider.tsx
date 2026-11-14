import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_THEME, resolveTheme, type Theme } from '../lib/themes.js';

const ThemeContext = createContext<{ theme: Theme; setTheme: (id: string) => void }>({
  theme: DEFAULT_THEME,
  setTheme: () => undefined,
});
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, updateTheme] = useState(() => {
    try {
      return resolveTheme(localStorage.getItem('amartu-theme'));
    } catch {
      return DEFAULT_THEME;
    }
  });
  useLayoutEffect(() => {
    const root = document.documentElement;
    const variables = {
      bg: theme.background,
      fg: theme.foreground,
      muted: theme.muted,
      surface: theme.surface,
      border: theme.border,
      canvas: theme.canvas,
      grid: theme.grid,
      accent: theme.accent,
      'on-accent': theme.onAccent,
    };
    Object.entries(variables).forEach(([key, value]) => root.style.setProperty(`--${key}`, value));
    root.dataset.theme = theme.id;
    root.dataset.decoration = theme.decoration || '';
    root.style.colorScheme = theme.colorScheme;
  }, [theme]);
  const value = useMemo(
    () => ({
      theme,
      setTheme: (id: string) => {
        const next = resolveTheme(id);
        updateTheme(next);
        try {
          localStorage.setItem('amartu-theme', next.id);
        } catch {
          // #ENG Keep the selected theme usable when browser storage is unavailable.
          // #RU Выбранная тема работает и при недоступном хранилище браузера.
        }
      },
    }),
    [theme],
  );
  return (
    <ThemeContext.Provider value={value}>
      {children}
      <SeasonDecoration />
    </ThemeContext.Provider>
  );
}
export const useTheme = () => useContext(ThemeContext);

function SeasonDecoration() {
  const { theme } = useTheme();
  if (!theme.decoration) return null;
  return (
    <span className="season-decoration" aria-hidden="true">
      {theme.decoration === 'snow'
        ? '❄'
        : theme.decoration === 'stars'
          ? '✦'
          : theme.decoration === 'petals'
            ? '✿'
            : '❧'}
    </span>
  );
}
