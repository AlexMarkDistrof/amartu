export interface Theme {
  id: string;
  name: string;
  description: string;
  colorScheme: 'light' | 'dark';
  background: string;
  foreground: string;
  muted: string;
  surface: string;
  border: string;
  canvas: string;
  canvasAccent: string;
  grid: string;
  accent: string;
  onAccent: string;
  decoration?: string;
}
export const THEMES: Theme[];
export const DEFAULT_THEME: Theme;
export function resolveTheme(id: unknown): Theme;
