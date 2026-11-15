import { Uint8ArrayWriter, TextReader, ZipWriter } from '@zip.js/zip.js/lib/zip-core-native.js';

const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (contents) => `<Relationships xmlns="${relationships}">${contents}</Relationships>`;
const worksheet = (data, columns = '') =>
  `<worksheet xmlns="${spreadsheet}">${columns}<sheetData>${data}</sheetData></worksheet>`;

export async function makeWorkbook(overrides = {}) {
  const parts = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    '_rels/.rels': rels(
      `<Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/>`,
    ),
    'xl/workbook.xml': `<workbook xmlns="${spreadsheet}" xmlns:r="${rel}"><sheets><sheet name="Исходный" sheetId="1" r:id="rId1"/><sheet name="Отчёт" sheetId="2" r:id="rId2"/><sheet name="Личный" state="hidden" sheetId="3" r:id="rId3"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      `<Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/worksheet" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${rel}/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/>`,
    ),
    'xl/sharedStrings.xml': `<sst xmlns="${spreadsheet}"><si><r><t>Сум</t></r><r><t>ма</t></r><rPh sb="0" eb="1"><t>Сноска</t></rPh></si></sst>`,
    'xl/worksheets/sheet1.xml': worksheet(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Другой лист</t></is></c></row>',
    ),
    'xl/worksheets/sheet2.xml': worksheet(
      '<row r="1"><c r="B1" t="s"><v>0</v></c><c r="C1" t="b"><v>1</v></c><c r="D1"><v>444</v></c></row><row r="2" hidden="true"><c r="A2"><v>222</v></c></row><row r="3"><c r="A3"><f>3+4</f><v>7</v></c><c r="B3"><f>9+4</f><v></v></c><c r="C3" t="inlineStr"><is><t>&lt;метка&gt;_x000A_строка</t></is></c></row>',
      '<cols><col min="4" max="4" hidden="1"/></cols>',
    ),
    'xl/worksheets/sheet3.xml': worksheet(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Скрытый лист</t></is></c></row>',
    ),
    ...overrides,
  };
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, text] of Object.entries(parts)) await writer.add(name, new TextReader(text));
  return writer.close();
}
