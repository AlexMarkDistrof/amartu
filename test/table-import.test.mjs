import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { MAX_SPREADSHEET_BYTES, readCsv } from '../src/lib/import-csv.js';
import { listXlsxSheets, readXlsxSheet } from '../src/lib/import-xlsx.js';
import { readTable, writeTable } from '../src/lib/board-table.js';
import { parseBoardFile, serializeBoardFile } from '../src/lib/board-file.js';
import { projectBoardObject } from '../src/lib/structured-board.js';
import { makeWorkbook } from './xlsx-fixture.mjs';

const utf8 = (text) => new TextEncoder().encode(text);

test('CSV reads Unicode, quoted delimiters, escaped quotes and multiline text without executing formulas', () => {
  const file =
    '\uFEFFНазвание;Значение;Статус\r\n"отчёт; ""осень""";"два\r\nряда";=1+2\r\nследующая;@метка';
  assert.deepEqual(readCsv(utf8(file), 'Данные'), {
    title: 'Данные',
    rows: [
      ['Название', 'Значение', 'Статус'],
      ['отчёт; "осень"', 'два\nряда', '=1+2'],
      ['следующая', '@метка', ''],
    ],
  });
  const utf16 = Buffer.concat([Buffer.from([255, 254]), Buffer.from('Имя\tОтдел', 'utf16le')]);
  assert.deepEqual(readCsv(utf16, 'TSV').rows, [['Имя', 'Отдел']]);
  assert.deepEqual(readCsv(utf8('a;b,c'), 'Ручной', ';').rows, [['a', 'b,c']]);
  assert.deepEqual(readCsv(utf8('Цена;Налог\n15,30;2,50\n16,10;2,50'), 'Расходы').rows, [
    ['Цена', 'Налог'],
    ['15,30', '2,50'],
    ['16,10', '2,50'],
  ]);
  assert.deepEqual(readCsv(utf8('a,b,'), 'Конец').rows, [['a', 'b', '']]);
});

test('CSV rejects malformed and oversized inputs before creating a table', () => {
  assert.throws(() => readCsv(utf8('a,"b'), 'Кавычки'), /кавычки/i);
  assert.throws(() => readCsv(utf8('a,"b"c'), 'Кавычки'), /кавычки/i);
  assert.throws(() => readCsv(new Uint8Array([0xc2, 0x00]), 'Файл'), /UTF-8/);
  assert.throws(() => readCsv(utf8('a\0b'), 'Двоичный'), /двоичные/i);
  assert.throws(() => readCsv(utf8('  \n'), 'Пустой'), /не содержит/);
  assert.throws(() => readCsv(new Uint8Array(MAX_SPREADSHEET_BYTES + 1), 'Размер'), /2 МиБ/);
  assert.throws(() => readCsv(utf8('a,'.repeat(33)), 'Столбцы'), /32 столбцов/);
  assert.throws(() => readCsv(utf8('a\n'.repeat(201)), 'Строки'), /200 строк/);
  assert.throws(() => readCsv(utf8('a'.repeat(513)), 'Ячейка'), /512 символов/);
  assert.throws(
    () =>
      readCsv(
        utf8(`${Array.from({ length: 16 }, () => 'a'.repeat(512)).join(',')}\n`.repeat(16)),
        'Текст',
      ),
    /128 000/,
  );
});

test('XLSX lists visible sheets and reads shared strings, sparse cells and saved values', async () => {
  const file = await makeWorkbook();
  assert.deepEqual(await listXlsxSheets(file), ['Исходный', 'Отчёт']);
  assert.deepEqual(await readXlsxSheet(file, 1), {
    title: 'Отчёт',
    rows: [
      ['', 'Сумма', 'TRUE'],
      ['', '', ''],
      ['7', '=9+4', '<метка>\nстрока'],
    ],
  });
  await assert.rejects(readXlsxSheet(file, 2), /выберите лист/i);
});

test('XLSX rejects DTDs, external connections, active parts and expansion beyond limits', async () => {
  const external = await makeWorkbook({
    'xl/worksheets/_rels/sheet1.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="outside" Type="https://example.invalid/relations/hyperlink" TargetMode="External" Target="https://example.invalid/"/></Relationships>',
  });
  await assert.rejects(listXlsxSheets(external), /внешние связи/);
  await assert.rejects(
    listXlsxSheets(await makeWorkbook({ 'xl/vbaProject.bin': 'unused test part' })),
    /макросы/,
  );
  await assert.rejects(
    listXlsxSheets(await makeWorkbook({ 'xl/workbook.xml': '<!DOCTYPE workbook><workbook/>' })),
    /DTD/,
  );
  await assert.rejects(
    listXlsxSheets(await makeWorkbook({ 'xl/large.xml': 'x'.repeat(4 * 1024 * 1024 + 1) })),
    /лимит распаковки/,
  );
  const part = 'x'.repeat(3 * 1024 * 1024);
  await assert.rejects(
    listXlsxSheets(
      await makeWorkbook(
        Object.fromEntries(Array.from({ length: 4 }, (_, n) => [`xl/part${n}.xml`, part])),
      ),
    ),
    /лимит распаковки/,
  );
  await assert.rejects(listXlsxSheets(utf8('not a workbook')), /Некорректный файл XLSX/);
});

test('separate table cells merge through Yjs and survive JSON round-trips', () => {
  const doc = new Y.Doc();
  const second = new Y.Doc();
  try {
    const object = {
      id: 'sheet',
      type: 'table',
      color: '#ffffff',
      x: 0,
      y: 0,
      width: 240,
      height: 103,
      zIndex: 0,
    };
    const map = new Y.Map();
    writeTable(map, { title: 'Отчёт', rows: [['a', 'b']] });
    doc.getMap('tables').set(object.id, map);
    Y.applyUpdate(second, Y.encodeStateAsUpdate(doc));
    map.set('0:0', 'новая');
    second.getMap('tables').get(object.id).set('0:1', 'ячейка');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(second));
    assert.deepEqual(readTable(map).rows, [['новая', 'ячейка']]);
    const projected = projectBoardObject(object, doc);
    assert.deepEqual(parseBoardFile(serializeBoardFile('board', [projected])), [projected]);
    map.set('rows', 100000);
    assert.equal(projectBoardObject(object, doc).table, undefined);
  } finally {
    doc.destroy();
    second.destroy();
  }
});
