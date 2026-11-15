import { useId, useState, type FormEvent } from 'react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { exportBoardImage } from '../lib/board-image';
import { boardObjects, getBoardRole } from '../lib/yjs';
import { useCanvasStore } from '../stores/canvasStore';
import { ModalDialog } from './ModalDialog';
import { useTheme } from './ThemeProvider';

export function BoardImageExportDialog({
  title,
  onClose,
  onExported,
}: {
  title: string;
  onClose: () => void;
  onExported: (message: string) => void;
}) {
  const titleId = useId();
  const { theme } = useTheme();
  const frames = useCanvasObjects().filter((object) => object.type === 'frame');
  const [frameId, setFrameId] = useState(() => {
    const selected = frames.filter((frame) =>
      useCanvasStore.getState().selectedIds.includes(frame.id),
    );
    return selected.length === 1 ? selected[0].id : '';
  });
  const [background, setBackground] = useState<'original' | 'white' | 'transparent'>('original');
  const [format, setFormat] = useState<'png' | 'svg'>('png');
  const [scale, setScale] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const frame = frames.find((object) => object.id === frameId);
  const formatLabel = format.toUpperCase();

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const checkAccess = () => {
        if (getBoardRole() === null) throw new Error('Доступ к доске закрыт.');
      };
      checkAccess();
      const { blob, width, height, frameName } = await exportBoardImage(boardObjects(), {
        format,
        frameId,
        background,
        canvasColor: theme.canvas,
        scale,
      });
      checkAccess();
      const filename = (frameName || title)
        .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_')
        .trim()
        .slice(0, 100);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `amartu-${filename || 'доска'}.${format}`;
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      link.click();
      const size = format === 'png' ? ` (${width} × ${height} пикселей)` : '';
      onExported(`${formatLabel} сохранён${size}.`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось сохранить изображение.');
      setBusy(false);
    }
  }

  return (
    <ModalDialog
      labelledBy={titleId}
      className="theme-dialog max-w-[440px]"
      busy={busy}
      onClose={onClose}
    >
      <form className="theme-dialog-content" onSubmit={download}>
        <h2 id={titleId}>Экспорт изображения</h2>
        <fieldset className="mt-3 grid gap-3" disabled={busy}>
          <label className="grid gap-1">
            <span>Область</span>
            <select
              className="field w-full"
              value={frameId}
              onChange={(event) => setFrameId(event.target.value)}
            >
              <option value="">Вся доска</option>
              {frames.map((object, index) => (
                <option key={object.id} value={object.id}>
                  {object.text || 'Фрейм'} ({index + 1})
                </option>
              ))}
            </select>
          </label>
          {frameId && (
            <p className="text-sm">В файл попадут объекты, целиком расположенные во фрейме.</p>
          )}
          <label className="grid gap-1">
            <span>Формат</span>
            <select
              className="field w-full"
              value={format}
              onChange={(event) => setFormat(event.target.value === 'svg' ? 'svg' : 'png')}
            >
              <option value="png">PNG</option>
              <option value="svg">SVG</option>
            </select>
          </label>
          <label className="grid gap-1">
            <span>Фон</span>
            <select
              className="field w-full"
              value={background}
              onChange={(event) => setBackground(event.target.value as typeof background)}
            >
              <option value="original">{frameId ? 'Цвет фрейма' : 'Цвет доски'}</option>
              <option value="white">Белый</option>
              <option value="transparent">Прозрачный</option>
            </select>
          </label>
          {format === 'png' && (
            <label className="grid gap-1">
              <span>Масштаб PNG</span>
              <select
                className="field w-full"
                value={scale}
                onChange={(event) => setScale(event.target.value === '2' ? 2 : 1)}
              >
                <option value={1}>1×</option>
                <option value={2}>2×</option>
              </select>
            </label>
          )}
        </fieldset>
        {error && (
          <div className="form-error mt-3" role="alert">
            {error}
          </div>
        )}
        <footer className="gap-2">
          <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button
            type="submit"
            className="button-primary"
            disabled={busy || Boolean(frameId && !frame)}
          >
            {busy ? 'Подготовка…' : `Скачать ${formatLabel}`}
          </button>
        </footer>
      </form>
    </ModalDialog>
  );
}
