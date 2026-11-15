import { useId, useState, type FormEvent } from 'react';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { exportBoardImage, exportFramesPdf, MAX_PDF_PAGES } from '../lib/board-image';
import { syncConfig } from '../lib/config';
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
  const [pdfFrameIds, setPdfFrameIds] = useState(() => {
    const selected = new Set(useCanvasStore.getState().selectedIds);
    return frames.filter((frame) => selected.has(frame.id)).map((frame) => frame.id);
  });
  const [frameId, setFrameId] = useState(() => {
    return pdfFrameIds.length === 1 ? pdfFrameIds[0] : '';
  });
  const [background, setBackground] = useState<'original' | 'white' | 'transparent'>('original');
  const [format, setFormat] = useState<'png' | 'svg' | 'pdf'>('png');
  const [scale, setScale] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const frame = frames.find((object) => object.id === frameId);
  const formatLabel = format.toUpperCase();
  const isPdf = format === 'pdf';
  const selectedPdfIds = new Set(pdfFrameIds);
  const orderedPdfIds = frames
    .filter((object) => selectedPdfIds.has(object.id))
    .map(({ id }) => id);
  const pdfCount = orderedPdfIds.length;
  const pdfReady = pdfCount > 0 && pdfCount === pdfFrameIds.length && pdfCount <= MAX_PDF_PAGES;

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
      const boardId = syncConfig.managed ? syncConfig.boardId : undefined;
      let blob: Blob;
      let fileTitle = title;
      let message = `${formatLabel} сохранён.`;
      if (format === 'pdf') {
        if (!pdfReady) throw new Error('Проверьте список выбранных фреймов.');
        const pdf = await exportFramesPdf(
          boardObjects(),
          orderedPdfIds,
          background === 'white' ? 'white' : 'original',
          checkAccess,
          boardId,
        );
        blob = pdf.blob;
        message = `PDF сохранён. Страниц — ${pdf.count}.`;
      } else {
        const image = await exportBoardImage(boardObjects(), {
          format,
          frameId,
          background,
          canvasColor: theme.canvas,
          scale,
          boardId,
        });
        blob = image.blob;
        fileTitle = image.frameName || title;
        if (format === 'png') message = `PNG сохранён (${image.width} × ${image.height} пикселей).`;
      }
      checkAccess();
      const filename = fileTitle
        .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_')
        .trim()
        .slice(0, 100);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `amartu-${filename || 'доска'}.${format}`;
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      link.click();
      onExported(message);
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
            <span>Формат</span>
            <select
              className="field w-full"
              value={format}
              onChange={(event) => {
                const next = event.target.value;
                setFormat(next === 'pdf' || next === 'svg' ? next : 'png');
                setError('');
              }}
            >
              <option value="png">PNG</option>
              <option value="svg">SVG</option>
              <option value="pdf">PDF</option>
            </select>
          </label>
          {isPdf ? (
            <fieldset className="grid gap-2">
              <legend>Фреймы для PDF</legend>
              {frames.length ? (
                <>
                  <p className="text-sm">
                    Каждый выбранный фрейм займёт страницу. Страницы идут по порядку в списке.
                  </p>
                  <div className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border border-[var(--border)] p-2">
                    {frames.map((object, index) => (
                      <label key={object.id} className="flex items-start gap-2 rounded-md p-1.5">
                        <input
                          className="mt-1 shrink-0 accent-[var(--accent)]"
                          type="checkbox"
                          checked={selectedPdfIds.has(object.id)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setPdfFrameIds((ids) =>
                              checked ? [...ids, object.id] : ids.filter((id) => id !== object.id),
                            );
                          }}
                        />
                        <span className="min-w-0 break-words">
                          {object.text || 'Фрейм'} ({index + 1})
                        </span>
                      </label>
                    ))}
                  </div>
                  {pdfCount !== pdfFrameIds.length && (
                    <p className="text-sm">
                      Некоторые выбранные фреймы удалены.{' '}
                      <button
                        type="button"
                        className="underline"
                        onClick={() => setPdfFrameIds(orderedPdfIds)}
                      >
                        Обновить выбор
                      </button>
                    </p>
                  )}
                  {pdfCount > MAX_PDF_PAGES && (
                    <p className="text-sm">Выберите до {MAX_PDF_PAGES} фреймов.</p>
                  )}
                </>
              ) : (
                <p className="text-sm">На доске пока нет фреймов.</p>
              )}
            </fieldset>
          ) : (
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
          )}
          {(isPdf || frameId) && (
            <p className="text-sm">В файл попадут объекты, целиком расположенные во фреймах.</p>
          )}
          <label className="grid gap-1">
            <span>Фон</span>
            <select
              className="field w-full"
              value={isPdf && background === 'transparent' ? 'original' : background}
              onChange={(event) => setBackground(event.target.value as typeof background)}
            >
              <option value="original">{isPdf || frameId ? 'Цвет фрейма' : 'Цвет доски'}</option>
              <option value="white">Белый</option>
              {!isPdf && <option value="transparent">Прозрачный</option>}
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
            disabled={busy || (isPdf ? !pdfReady : Boolean(frameId && !frame))}
          >
            {busy ? 'Подготовка…' : `Скачать ${formatLabel}`}
          </button>
        </footer>
      </form>
    </ModalDialog>
  );
}
