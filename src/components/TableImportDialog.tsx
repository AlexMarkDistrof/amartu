import { useId, useState, type FormEvent } from 'react';
import { MAX_SPREADSHEET_BYTES, readCsv } from '../lib/import-csv.js';
import type { TableData } from '../types';
import { ModalDialog } from './ModalDialog';

type Source =
  | { kind: 'csv'; bytes: Uint8Array; title: string }
  | { kind: 'xlsx'; bytes: Uint8Array; sheets: string[] };

export function TableImportDialog({
  onClose,
  onImported,
  onCreate,
}: {
  onClose: () => void;
  onImported: (table: TableData) => void;
  onCreate: () => void;
}) {
  const id = useId();
  const [source, setSource] = useState<Source>();
  const [delimiter, setDelimiter] = useState('');
  const [sheet, setSheet] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function selectFile(file?: File) {
    setSource(undefined);
    setSheet(0);
    setError('');
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > MAX_SPREADSHEET_BYTES || !file.size)
        throw new Error('Выберите непустой файл до 2 МиБ.');
      const extension = file.name.split('.').at(-1)?.toLowerCase();
      if (extension !== 'csv' && extension !== 'xlsx')
        throw new Error('Выберите файл CSV или XLSX.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (extension === 'csv') {
        setSource({ kind: 'csv', title: file.name.slice(0, -4), bytes });
      } else {
        const { listXlsxSheets } = await import('../lib/import-xlsx.js');
        setSource({ kind: 'xlsx', bytes, sheets: await listXlsxSheets(bytes) });
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось открыть файл таблицы.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !source) return;
    setBusy(true);
    setError('');
    try {
      if (source.kind === 'csv') onImported(readCsv(source.bytes, source.title, delimiter));
      else {
        const { readXlsxSheet } = await import('../lib/import-xlsx.js');
        onImported(await readXlsxSheet(source.bytes, sheet));
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось импортировать таблицу.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog
      labelledBy={id}
      className="theme-dialog max-w-[480px]"
      onClose={onClose}
      busy={busy}
    >
      <form className="theme-dialog-content" onSubmit={submit}>
        <h2 id={id}>Импорт таблицы</h2>
        <fieldset className="mt-3 grid gap-3" disabled={busy}>
          <label className="grid gap-1">
            <span>Файл CSV или XLSX</span>
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="field w-full"
              onChange={(event) => void selectFile(event.target.files?.[0])}
            />
          </label>
          <p className="!m-0 text-sm">До 2 МиБ и 4 096 ячеек. Ячейки добавляются как текст.</p>
          {source?.kind === 'csv' && (
            <label className="grid gap-1">
              <span>Разделитель CSV</span>
              <select
                className="field"
                value={delimiter}
                onChange={(event) => setDelimiter(event.target.value)}
              >
                <option value="">Определить автоматически</option>
                <option value=",">Запятая</option>
                <option value=";">Точка с запятой</option>
                <option value={'\t'}>Табуляция</option>
              </select>
            </label>
          )}
          {source?.kind === 'xlsx' && (
            <label className="grid gap-1">
              <span>Лист XLSX</span>
              <select
                className="field"
                value={sheet}
                onChange={(event) => setSheet(Number(event.target.value))}
              >
                {source.sheets.map((name, index) => (
                  <option key={index} value={index}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
        {error && (
          <p className="form-error mt-3" role="alert">
            {error}
          </p>
        )}
        <footer className="flex-wrap gap-2">
          <button
            type="button"
            className="button-secondary mr-auto"
            onClick={onCreate}
            disabled={busy}
          >
            Создать пустую таблицу
          </button>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>
              Отмена
            </button>
            <button type="submit" className="button-primary" disabled={busy || !source}>
              {busy ? 'Читаем файл…' : 'Добавить на доску'}
            </button>
          </div>
        </footer>
      </form>
    </ModalDialog>
  );
}
