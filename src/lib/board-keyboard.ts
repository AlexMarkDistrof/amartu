import type { ToolType } from '../stores/canvasStore';

export const toolShortcuts = {
  select: 'V',
  sticky: 'N',
  text: 'T',
  rect: 'R',
  circle: 'O',
  triangle: 'G',
  diamond: 'D',
  checkbox: 'K',
  arrow: 'A',
  pen: 'P',
  frame: 'F',
} as const satisfies Partial<Record<ToolType, string>>;

export function ignoresBoardShortcut(event: KeyboardEvent) {
  return (
    event.defaultPrevented ||
    event.isComposing ||
    Boolean(document.querySelector('dialog:modal')) ||
    (event.target instanceof HTMLElement &&
      (event.target.isContentEditable ||
        Boolean(event.target.closest('input, textarea, select, [role="textbox"]'))))
  );
}
