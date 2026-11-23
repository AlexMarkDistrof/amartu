import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { test } from './fixture.mjs';
import { makeWorkbook } from '../xlsx-fixture.mjs';

async function register(page, app, email, name) {
  await page.addInitScript((config) => (window.__AMARTU_CONFIG__ = config), app.config);
  await page.goto(`${app.origin}/?dashboard=1&auth=register`);
  await page.getByLabel('Как к вам обращаться').fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill('test-browser-password');
  const workspaces = page.waitForResponse(
    (response) => response.url().endsWith('/api/workspaces') && response.ok(),
  );
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await workspaces;
  await expect(page.getByRole('button', { name: /Мои доски/ })).toBeVisible();
}

async function createBoard(page, suffix, title) {
  await page.getByLabel('Название пространства').fill('Тестовое пространство');
  await page.getByLabel('Адрес пространства').fill(`browser-${suffix}`);
  await page.getByRole('button', { name: 'Создать пространство' }).click();
  await page.getByRole('button', { name: 'Новая доска', exact: true }).click();
  await page.getByLabel('Название новой доски').fill(title);
  await page.getByRole('button', { name: 'Создать доску', exact: true }).click();
  await expect(
    page.getByRole('button', { name: `Переименовать доску «${title}»`, exact: true }),
  ).toBeVisible();
  await expectSaved(page);
}

function expectSaved(page) {
  return expect(page.getByRole('status').getByText('Сохранено на сервере')).toBeVisible();
}

async function exportObjects(page, shortcut = false) {
  const pending = page.waitForEvent('download');
  if (shortcut) await page.keyboard.press('KeyE');
  else await page.getByRole('button', { name: 'Экспорт доски в JSON' }).click();
  const path = await (await pending).path();
  const { objects } = JSON.parse(await readFile(path, 'utf8'));
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  return objects;
}

async function chooseShape(page, name) {
  await page.keyboard.press('KeyS');
  await page.getByRole('region', { name: 'Выбор фигуры' }).getByRole('button', { name }).click();
}

async function importExportFixture(page, extra = []) {
  const objects = [
    {
      id: 'frame',
      type: 'frame',
      x: 300,
      y: 210,
      width: 360,
      height: 220,
      color: '#ffe7a0',
      text: 'Обзор',
    },
    {
      id: 'inside',
      type: 'rect',
      x: 330,
      y: 240,
      width: 90,
      height: 70,
      color: '#126a4a',
      isLocked: true,
      text: '<идеи> &\nВнутри\n\nНевидимый текст',
      fontSize: 14,
    },
    {
      id: 'edge',
      type: 'sticky',
      x: 630,
      y: 300,
      width: 80,
      height: 60,
      color: '#df2040',
      text: 'На границе фрейма',
    },
    {
      id: 'outside',
      type: 'rect',
      x: -1200,
      y: 270,
      width: 120,
      height: 60,
      color: '#245ad1',
      text: 'За пределами фрейма',
      comments: ['Служебный комментарий'],
    },
    ...extra,
  ];
  await page.getByLabel('Импорт файла доски').setInputFiles({
    name: 'export-fixture.amartu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'amartu',
        version: 1,
        objects: objects.map((object, zIndex) => ({ ...object, zIndex })),
      }),
    ),
  });
  await expect(
    page.getByRole('status').getByText(`Добавлено объектов — ${objects.length}.`, { exact: false }),
  ).toBeVisible();
}

async function downloadImage(page, dialog, format) {
  const pending = page.waitForEvent('download');
  await dialog.getByRole('button', { name: `Скачать ${format}` }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`));
  return readFile(await download.path());
}

test('export PNG of a selected frame and the full board beyond the viewport', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `png-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Проверка PNG');
  await importExportFixture(page);

  // The import selected multiple objects. Select only the frame in an empty part of it.
  await page.mouse.click(550, 390);
  const open = page.getByRole('button', { name: 'Экспорт изображения' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Экспорт изображения' });
  await expect(dialog.getByLabel('Область').locator('option:checked')).toHaveText('Обзор (1)');
  await dialog.getByLabel('Масштаб PNG').selectOption('2');
  const frame = await downloadImage(page, dialog, 'PNG');
  expect(frame.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([frame.readUInt32BE(16), frame.readUInt32BE(20)]).toEqual([720, 440]);
  const pixels = await page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(bytes)], { type: 'image/png' }),
      );
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      return [
        [10, 10],
        [70, 70],
        [700, 220],
      ].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
    },
    [...frame],
  );
  expect(pixels).toEqual([
    [255, 231, 160, 255],
    [18, 106, 74, 255],
    [255, 231, 160, 255],
  ]);

  await open.click();
  await dialog.getByLabel('Область').selectOption('');
  await dialog.getByLabel('Фон').selectOption('transparent');
  const board = await downloadImage(page, dialog, 'PNG');
  expect(board.readUInt32BE(16)).toBeGreaterThan(1900);
  expect(board.readUInt32BE(20)).toBeGreaterThan(220);
  expect(await exportObjects(page, true)).toHaveLength(4);
});

test('export SVG vectors without hidden board data and reject an oversized PNG', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `svg-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Проверка SVG');
  await importExportFixture(page, [
    {
      id: 'wide',
      type: 'frame',
      x: 1600,
      y: 210,
      width: 9000,
      height: 300,
      color: '#ffffff',
      text: 'Широкий',
    },
    {
      id: 'rotated-frame',
      type: 'frame',
      x: -300,
      y: 550,
      width: 160,
      height: 100,
      rotation: 90,
      color: '#ffffff',
      text: 'Поворот',
    },
    {
      id: 'rotated-child',
      type: 'rect',
      x: -315,
      y: 565,
      width: 60,
      height: 35,
      rotation: 90,
      color: '#6b247c',
      text: 'Да',
      fontSize: 10,
    },
    { id: 'circle', type: 'circle', x: 520, y: 240, width: 60, height: 60, color: '#ff7400' },
    {
      id: 'pen',
      type: 'pen',
      x: 400,
      y: 353,
      width: 60,
      height: 20,
      color: '#314ca8',
      points: [0, 0, 20, 20, 60, 0],
    },
    {
      id: 'invisible-pen',
      type: 'pen',
      x: -5000,
      y: 250,
      width: 50,
      height: 15,
      color: '#bb0088',
      opacity: 0,
      points: [0, 0, 50, 15],
    },
    {
      id: 'link',
      type: 'arrow',
      x: 400,
      y: 260,
      width: 145,
      height: 15,
      color: '#5e4978',
      points: [0, 0, 145, 15],
      startObjectId: 'inside',
      endObjectId: 'circle',
      connectorLabel: 'Вместе',
      connectorStyle: 'dashed',
    },
    {
      id: 'external-link',
      type: 'arrow',
      x: 300,
      y: 265,
      width: 90,
      height: 30,
      color: '#5e4978',
      points: [0, 0, 90, 30],
      startObjectId: 'outside',
      endObjectId: 'inside',
      connectorLabel: 'Внешняя связь',
    },
    {
      id: 'mind',
      type: 'mindmap',
      x: 780,
      y: 310,
      width: 300,
      height: 200,
      color: '#aabbcc',
      mindMapNodes: [
        {
          id: 'root',
          parentId: null,
          order: 0,
          text: 'Карта идей',
          collapsed: false,
          style: 'round',
        },
        {
          id: 'branch',
          parentId: 'root',
          order: 0,
          text: 'Видимая ветвь',
          collapsed: true,
          style: 'box',
        },
        {
          id: 'hidden',
          parentId: 'branch',
          order: 0,
          text: 'Свёрнутая ветвь',
          collapsed: false,
          style: 'plain',
        },
      ],
    },
    {
      id: 'kanban',
      type: 'kanban',
      x: 780,
      y: 520,
      width: 300,
      height: 310,
      color: '#aabbcc',
      kanban: {
        columns: [{ id: 'planned', title: 'В планах', order: 0, limit: null }],
        cards: Array.from({ length: 7 }, (_, order) => ({
          id: `card-${order}`,
          columnId: 'planned',
          order,
          title: order === 6 ? 'Скрытая карточка' : `Задача ${order}`,
        })),
      },
    },
  ]);

  const open = page.getByRole('button', { name: 'Экспорт изображения' });
  const dialog = page.getByRole('dialog', { name: 'Экспорт изображения' });
  await open.click();
  await dialog.getByLabel('Область').selectOption({ label: 'Широкий (2)' });
  await dialog.getByRole('button', { name: 'Скачать PNG' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Изображение слишком большое для PNG');
  await dialog.getByLabel('Область').selectOption({ label: 'Обзор (1)' });
  await dialog.getByLabel('Формат').selectOption('svg');
  await dialog.getByLabel('Фон').selectOption('white');
  const frame = (await downloadImage(page, dialog, 'SVG')).toString('utf8');

  const details = await page.evaluate(async (markup) => {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const svg = doc.documentElement;
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return {
        viewBox: svg.getAttribute('viewBox'),
        size: [image.width, image.height],
        ellipse: svg.querySelectorAll('ellipse').length,
        dash: svg.querySelector('path[stroke-dasharray]')?.getAttribute('stroke-dasharray'),
        text: [...svg.querySelectorAll('tspan')].map((span) => span.textContent).join(' '),
        pixels: [
          [10, 10],
          [35, 35],
        ].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]),
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }, frame);
  expect(details).toMatchObject({
    viewBox: '0 0 360 220',
    size: [360, 220],
    ellipse: 1,
    dash: '9 6',
    pixels: [
      [255, 255, 255, 255],
      [18, 106, 74, 255],
    ],
  });
  expect(details.text).toContain('<идеи> &');
  expect(details.text).toContain('Вместе');
  expect(frame).toContain('Q ');
  expect(frame).not.toMatch(/На границе|За пределами|Внешняя связь|Служебный комментарий/);

  await open.click();
  await dialog.getByLabel('Область').selectOption('');
  await dialog.getByLabel('Формат').selectOption('svg');
  await dialog.getByLabel('Фон').selectOption('transparent');
  const board = (await downloadImage(page, dialog, 'SVG')).toString('utf8');
  expect(board).toMatch(/viewBox="-12\d\d /);
  expect(board).toContain('Карта идей');
  expect(board).toContain('Видимая ветвь');
  expect(board).toContain('Внешняя связь');
  expect(board).toContain('Задача 0');
  expect(board).not.toMatch(
    /Свёрнутая ветвь|Скрытая карточка|Служебный комментарий|Невидимый текст/,
  );
  expect(board).not.toMatch(/<(?:image|style|script|foreignObject|a)\b|\bhref=|<!DOCTYPE/i);
  expect(board).toContain('&lt;идеи&gt;');

  await open.click();
  await dialog.getByLabel('Область').selectOption({ label: 'Поворот (3)' });
  await dialog.getByLabel('Формат').selectOption('svg');
  const rotated = (await downloadImage(page, dialog, 'SVG')).toString('utf8');
  expect(rotated).toContain('viewBox="0 0 160 100"');
  expect(rotated).toContain('fill="#6b247c"');
  expect(rotated).not.toContain('Вместе');
});

async function editText(page, x, y, text) {
  await page.mouse.dblclick(x, y);
  const editor = page.getByRole('textbox');
  await editor.fill(text);
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
}

test('create structured documents with safe links and collaborate by block', async ({
  page,
  app,
  browser,
}, testInfo) => {
  const suffix = randomUUID();
  const boardTitle = 'Редакция';
  await register(page, app, `docs-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, boardTitle);
  const editorUrl = page.url();
  const boardId = new URL(editorUrl).searchParams.get('board');
  await page.getByRole('button', { name: `Действия с доской «${boardTitle}»` }).click();
  await page.getByRole('menuitem', { name: 'Создать документ', exact: true }).click();
  const initialDialog = page.getByRole('dialog', { name: 'Документ', exact: true });
  await initialDialog.getByRole('button', { name: 'Переименовать документ' }).click();
  await initialDialog.getByLabel('Название документа').fill('План редакции');
  await initialDialog.getByRole('button', { name: 'Сохранить название' }).click();
  const dialogOn = (tab) => tab.getByRole('dialog', { name: 'План редакции', exact: true });
  const document = dialogOn(page);
  const openBlock = () =>
    document.getByRole('button', { name: 'Добавить блок', exact: true }).click();
  const saveBlock = (dialog = document) =>
    dialog.getByRole('button', { name: 'Сохранить блок' }).click();
  async function add(kind, text) {
    await openBlock();
    await document.getByLabel('Формат блока').selectOption(kind);
    await document.getByLabel('Текст блока').fill(text);
    await saveBlock();
  }
  await add('heading', 'Цель');
  await openBlock();
  await document.getByLabel('Формат блока').selectOption('link');
  await document.getByLabel('Название ссылки').fill('Справка');
  await document.getByLabel('Адрес ссылки').fill('file:///guide');
  await saveBlock();
  await expect(document.getByRole('alert')).toContainText('http:// или https://');
  await expect(document.getByRole('link', { name: 'Справка' })).toHaveCount(0);
  const linkRequests = [];
  page.on('request', (request) => {
    if (new URL(request.url()).hostname === 'example.test') linkRequests.push(request.url());
  });
  const safeUrl = 'https://example.test/guide?view=plan';
  await document.getByLabel('Адрес ссылки').fill(safeUrl);
  await saveBlock();
  const link = document.getByRole('link', { name: 'Справка' });
  await expect(link).toHaveAttribute('href', safeUrl);
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
  await add('subheading', 'Подготовка');
  await add('bullet-list', 'Собрать данные\nОбсудить сроки');
  await add('numbered-list', 'Черновик\nПроверка');
  await add('paragraph', '<em>Скрытая строка</em> & текст');
  await expect(document.getByRole('heading', { name: 'Цель' })).toBeVisible();
  await expect(document.getByRole('heading', { name: 'Подготовка' })).toBeVisible();
  await expect(document.locator('ul > li')).toHaveText(['Собрать данные', 'Обсудить сроки']);
  await expect(document.locator('ol > li')).toHaveText(['Черновик', 'Проверка']);
  await expect(document.getByText('<em>Скрытая строка</em> & текст')).toBeVisible();
  await expect(document.locator('em')).toHaveCount(0);
  expect(linkRequests).toEqual([]);

  const context = page.context();
  let referrer;
  await context.route(safeUrl, async (route) => {
    referrer = (await route.request().allHeaders()).referer;
    await route.fulfill({ contentType: 'text/plain; charset=utf-8', body: 'Открытая справка' });
  });
  const opened = context.waitForEvent('page');
  await link.click();
  const destination = await opened;
  try {
    await expect(destination.getByText('Открытая справка')).toBeVisible();
    expect(await destination.evaluate(() => window.opener === null)).toBe(true);
    expect(referrer).toBeUndefined();
  } finally {
    await destination.close();
    await context.unroute(safeUrl);
  }

  await document.getByRole('button', { name: 'Удалить блок 6', exact: true }).click();
  await expect(document.getByText('<em>Скрытая строка</em> & текст')).toHaveCount(0);
  await document.getByRole('button', { name: 'Отменить действие на доске' }).click();
  await expect(document.getByText('<em>Скрытая строка</em> & текст')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('document-editor.png') });

  await document.getByRole('button', { name: 'Закрыть документ' }).click();
  await expectSaved(page);
  const [object] = await exportObjects(page);
  const peerContext = await browser.newContext();
  try {
    const peer = await peerContext.newPage();
    const email = `docs-peer-${suffix}@example.test`;
    await register(peer, app, email, 'Коллега');
    const { board } = await (
      await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}`)
    ).json();
    async function grant(role) {
      const response = await page.request.post(
        `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
        { headers: { origin: app.origin }, data: { email, role } },
      );
      expect(response.ok()).toBe(true);
    }
    const peerDocument = dialogOn(peer);
    const clickDocument = () => peer.mouse.click(object.x + 50, object.y + 50);
    await grant('viewer');
    await peer.goto(editorUrl);
    await expect(peer.getByRole('status').getByText('Просмотр')).toBeVisible();
    await expect(async () => {
      await clickDocument();
      await expect(peerDocument.getByRole('heading', { name: 'Цель' })).toBeVisible({
        timeout: 650,
      });
    }).toPass({ timeout: 12000 });
    await expect(peerDocument.getByRole('link', { name: 'Справка' })).toHaveAttribute(
      'href',
      safeUrl,
    );
    await expect(peerDocument.getByRole('button', { name: 'Добавить блок' })).toHaveCount(0);
    await expect(
      peer.getByRole('button', { name: `Действия с доской «${boardTitle}»` }),
    ).toHaveCount(0);
    await peerDocument.getByRole('button', { name: 'Закрыть документ' }).click();

    await grant('editor');
    await expectSaved(peer);
    await clickDocument();
    await peer.getByRole('button', { name: 'Открыть документ' }).click();
    await page.getByRole('button', { name: 'Открыть документ' }).click();
    await document.getByRole('button', { name: 'Изменить блок 1', exact: true }).click();
    await document.getByLabel('Текст блока').fill('Общая цель');
    await peerDocument.getByRole('button', { name: 'Изменить блок 3', exact: true }).click();
    await peerDocument.getByLabel('Текст блока').fill('Этапы');
    await Promise.all([saveBlock(), saveBlock(peerDocument)]);
    for (const participant of [document, peerDocument]) {
      await expect(participant.getByRole('heading', { name: 'Общая цель' })).toBeVisible();
      await expect(participant.getByRole('heading', { name: 'Этапы' })).toBeVisible();
    }
    await peerDocument.getByRole('button', { name: 'Изменить блок 1', exact: true }).click();
    await grant('viewer');
    await expect(peer.getByRole('status').getByText('Просмотр')).toBeVisible();
    await expect(peerDocument).toBeHidden();
  } finally {
    await peerContext.close();
  }

  await document.getByRole('button', { name: 'Закрыть документ' }).click();
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  const [persisted] = await exportObjects(page);
  expect(persisted.document.blocks).toEqual([
    expect.objectContaining({ kind: 'heading', text: 'Общая цель' }),
    expect.objectContaining({ kind: 'link', text: 'Справка', href: safeUrl }),
    expect.objectContaining({ kind: 'subheading', text: 'Этапы' }),
    expect.objectContaining({ kind: 'bullet-list' }),
    expect.objectContaining({ kind: 'numbered-list' }),
    expect.objectContaining({ kind: 'paragraph', text: '<em>Скрытая строка</em> & текст' }),
  ]);
  const cover = await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}/cover`);
  const coverObject = (await cover.json()).objects[0];
  expect(coverObject.document).toBeUndefined();
  expect(coverObject.documentPreview.lines).toHaveLength(6);
  expect(JSON.stringify(coverObject)).not.toContain(safeUrl);
  expect(JSON.stringify(coverObject)).not.toContain('Скрытая строка');
  await page.getByRole('button', { name: 'Экспорт изображения' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Экспорт изображения' });
  await exportDialog.getByLabel('Формат').selectOption('svg');
  const svg = (await downloadImage(page, exportDialog, 'SVG')).toString('utf8');
  expect(svg).toContain('Справка');
  expect(svg).not.toContain(safeUrl);
  expect(svg).not.toContain('Скрытая строка');
});

test('page through a full-size document and edit a result from the last page', async ({
  page,
  browser,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  const title = 'План запуска';
  const lastMarker = 'Контрольная точка в конце';
  const details =
    'Команда сверяет сроки, обновляет список задач и фиксирует результат каждой проверки. ';
  const blocks = Array.from({ length: 80 }, (_, index) => ({
    id: randomUUID(),
    kind: index % 20 === 0 || index === 79 ? 'heading' : 'paragraph',
    text: (`${index === 79 ? lastMarker : `Раздел ${index + 1}.`} ` + details.repeat(4)).slice(
      0,
      300,
    ),
  }));
  await register(page, app, `long-doc-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Длинный документ');
  const boardUrl = page.url();
  await importExportFixture(page, [
    {
      id: 'long-doc',
      type: 'document',
      x: 310,
      y: 330,
      width: 400,
      height: 236,
      color: '#ffffff',
      document: { title, blocks },
    },
  ]);
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  await expectSaved(page);

  const dialog = (tab) => tab.getByRole('dialog', { name: title });
  const article = (tab) => dialog(tab).getByRole('article', { name: 'Содержимое документа' });
  const search = async (tab, query) => {
    await tab.getByRole('button', { name: 'Поиск по доске', exact: true }).click();
    const results = tab.getByRole('dialog', { name: 'Поиск по доске' });
    await results.getByRole('searchbox').fill(query);
    await results
      .getByRole('list', { name: 'Результаты поиска' })
      .getByRole('button')
      .first()
      .click();
  };
  const close = (tab) => dialog(tab).getByRole('button', { name: 'Закрыть документ' }).click();
  const pageStatus = (tab, pageNumber) =>
    dialog(tab).getByText(`Страница ${pageNumber} из 4`, { exact: true });
  const action = (tab, name) => dialog(tab).getByRole('button', { name, exact: true });
  await search(page, title);
  await expect(pageStatus(page, 1)).toBeVisible();
  await expect(article(page).locator(':scope > section')).toHaveCount(20);
  await expect(article(page).getByText(lastMarker, { exact: false })).toHaveCount(0);
  await expect(action(page, 'Добавить блок')).toBeDisabled();
  await action(page, 'Следующая страница документа').click();
  await expect(pageStatus(page, 2)).toBeVisible();
  await expect(article(page).getByText(blocks[20].text)).toBeInViewport();
  await close(page);

  await search(page, lastMarker);
  await expect(pageStatus(page, 4)).toBeVisible();
  const match = (tab) => dialog(tab).locator('[data-board-search-match]');
  await expect(match(page)).toHaveText(blocks[79].text);
  await expect(match(page)).toBeInViewport();

  const peerContext = await browser.newContext({ viewport: { width: 360, height: 740 } });
  try {
    const peer = await peerContext.newPage();
    const email = `long-doc-viewer-${suffix}@example.test`;
    await register(peer, app, email, 'Читатель');
    const boardId = new URL(boardUrl).searchParams.get('board');
    const { board } = await (
      await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}`)
    ).json();
    const access = await page.request.post(
      `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
      {
        headers: { origin: app.origin },
        data: { email, role: 'viewer' },
      },
    );
    expect(access.ok()).toBeTruthy();
    await peer.goto(boardUrl);
    await expect(peer.getByRole('status').getByText('Просмотр')).toBeVisible();
    await search(peer, lastMarker);
    await expect(pageStatus(peer, 4)).toBeVisible();
    await expect(match(peer)).toHaveText(blocks[79].text);
    await expect(match(peer)).toBeInViewport();
    await expect(action(peer, 'Изменить блок 80')).toHaveCount(0);
    await peer.screenshot({ path: testInfo.outputPath('long-document-reader-mobile.png') });

    await action(page, 'Изменить блок 80').click();
    await dialog(page).getByRole('textbox', { name: 'Текст блока' }).fill('Заключение обновлено');
    await action(page, 'Сохранить блок').click();
    await expect(match(page)).toBeInViewport();
    await expect(match(peer)).toHaveText('Заключение обновлено');
    await action(page, 'Отменить действие на доске').click();
    await expect(match(peer)).toHaveText(blocks[79].text);
    await page.screenshot({ path: testInfo.outputPath('long-document-editor.png') });
  } finally {
    await peerContext.close();
  }

  await action(page, 'Удалить блок 80').click();
  for (let index = 0; index < 3; index++)
    await action(page, 'Предыдущая страница документа').click();
  await expect(pageStatus(page, 1)).toBeVisible();
  await action(page, 'Вставить после блока 20').click();
  await dialog(page).getByRole('textbox', { name: 'Текст блока' }).fill('Блок на границе страниц');
  await action(page, 'Сохранить блок').click();
  await expect(pageStatus(page, 2)).toBeVisible();
  await expect(article(page).getByText('Блок на границе страниц')).toBeInViewport();
  await expect(action(page, 'Изменить блок 21')).toBeVisible();
  await action(page, 'Отменить действие на доске').click();
  await action(page, 'Отменить действие на доске').click();
  await close(page);
  await expectSaved(page);
  const exported = (await exportObjects(page)).find((object) => object.type === 'document');
  expect(exported.document).toEqual({ title, blocks });
});

test('import CSV as a collaborative table and show readers a read-only grid', async ({
  page,
  app,
  browser,
}) => {
  const suffix = randomUUID();
  const title = 'Таблицы команды';
  await register(page, app, `csv-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, title);
  const editorUrl = page.url();
  const boardId = new URL(editorUrl).searchParams.get('board');

  await page.getByRole('button', { name: 'Импорт таблицы' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Импорт таблицы' });
  const contents = [
    'Имя;Число;Заметка',
    'Тест;=1+2;"<метка>; текст"',
    ...Array.from({ length: 6 }, (_, i) => `Имя ${i};${i};описание`),
    'Только в таблице;9;скрыто в превью',
  ].join('\n');
  await importDialog
    .getByLabel('Файл CSV или XLSX')
    .setInputFiles({ name: 'Расходы.csv', mimeType: 'text/csv', buffer: Buffer.from(contents) });
  await importDialog.getByRole('button', { name: 'Добавить на доску' }).click();
  await expect(page.getByRole('status').getByText('Таблица добавлена на доску.')).toBeVisible();
  await expectSaved(page);
  const [object] = await exportObjects(page);
  expect(object.type).toBe('table');
  expect(object.table.rows[1]).toEqual(['Тест', '=1+2', '<метка>; текст']);

  const peerContext = await browser.newContext();
  try {
    const peer = await peerContext.newPage();
    const email = `csv-peer-${suffix}@example.test`;
    await register(peer, app, email, 'Коллега');
    const { board } = await (
      await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}`)
    ).json();
    async function grant(role) {
      const result = await page.request.post(
        `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
        { headers: { origin: app.origin }, data: { email, role } },
      );
      expect(result.ok()).toBe(true);
    }
    const tableDialog = (tab) => tab.getByRole('dialog', { name: 'Расходы', exact: true });
    const clickTable = (tab) => tab.mouse.click(object.x + 35, object.y + 50);

    await grant('viewer');
    await peer.goto(editorUrl);
    await expect(peer.getByRole('status').getByText('Просмотр')).toBeVisible();
    await expect(peer.getByRole('button', { name: 'Импорт таблицы' })).toHaveCount(0);
    await expect(async () => {
      await clickTable(peer);
      await expect(tableDialog(peer).getByText('=1+2', { exact: true })).toBeVisible({
        timeout: 600,
      });
    }).toPass({ timeout: 12000 });
    await expect(tableDialog(peer).getByRole('button', { name: 'Изменить B2' })).toHaveCount(0);
    await expect(
      tableDialog(peer).getByRole('button', { name: 'Действия со столбцом B' }),
    ).toHaveCount(0);
    await expect(
      tableDialog(peer).getByRole('button', { name: 'Действия со строкой 2' }),
    ).toHaveCount(0);
    await tableDialog(peer).getByRole('button', { name: 'Закрыть таблицу' }).click();

    await grant('editor');
    await expectSaved(peer);
    await clickTable(peer);
    await peer.getByRole('button', { name: 'Открыть таблицу' }).click();
    await page.getByRole('button', { name: 'Открыть таблицу' }).click();
    const ownerEditor = tableDialog(page);
    const peerEditor = tableDialog(peer);
    await ownerEditor.getByRole('button', { name: 'Изменить B2' }).click();
    await ownerEditor.getByLabel('Ячейка B2').fill('52');
    await peerEditor.getByRole('button', { name: 'Изменить C2' }).click();
    await peerEditor.getByLabel('Ячейка C2').fill('Проверено');
    await Promise.all(
      [ownerEditor, peerEditor].map((dialog) =>
        dialog.getByRole('button', { name: 'Сохранить ячейку' }).click(),
      ),
    );
    for (const dialog of [ownerEditor, peerEditor]) {
      await expect(dialog.getByRole('button', { name: 'Изменить B2' })).toHaveText('52');
      await expect(dialog.getByRole('button', { name: 'Изменить C2' })).toHaveText('Проверено');
    }
    await peerEditor.getByRole('button', { name: 'Изменить C2' }).click();
    await peerEditor.getByLabel('Ячейка C2').fill('Обновлено');
    await ownerEditor.getByRole('button', { name: 'Действия со строкой 2', exact: true }).click();
    await ownerEditor.getByRole('button', { name: 'Вставить выше', exact: true }).click();
    await expect(peerEditor.getByLabel('Ячейка C3')).toHaveValue('Обновлено');
    await peerEditor.getByRole('button', { name: 'Сохранить ячейку' }).click();
    await expect(ownerEditor.getByRole('button', { name: 'Изменить C3' })).toHaveText('Обновлено');
    await page.screenshot({ path: test.info().outputPath('table-editor.png') });
  } finally {
    await peerContext.close();
  }

  await page.getByRole('button', { name: 'Закрыть таблицу' }).click();
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  const [persisted] = await exportObjects(page);
  expect(persisted.table.rows[1]).toEqual(['', '', '']);
  expect(persisted.table.rows[2]).toEqual(['Тест', '52', 'Обновлено']);
  const cover = await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}/cover`);
  expect((await cover.json()).objects[0].table.rows).toHaveLength(8);
  await page.getByRole('button', { name: 'Экспорт изображения' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Экспорт изображения' });
  await exportDialog.getByLabel('Формат').selectOption('svg');
  const svg = (await downloadImage(page, exportDialog, 'SVG')).toString('utf8');
  expect(svg).toContain('Обновлено');
  expect(svg).not.toContain('Только в таблице');
});

test('create a blank table, add and remove axes, sort whole rows, and undo changes', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `empty-table-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Чистый лист');
  await page.getByRole('button', { name: 'Импорт таблицы' }).click();
  await page
    .getByRole('dialog', { name: 'Импорт таблицы' })
    .getByRole('button', { name: 'Создать пустую таблицу' })
    .click();
  const table = page.getByRole('dialog', { name: 'Таблица', exact: true });
  const row = (index) =>
    table.getByRole('button', { name: `Действия со строкой ${index}`, exact: true });
  const column = (label) =>
    table.getByRole('button', { name: `Действия со столбцом ${label}`, exact: true });
  const cell = (address) => table.getByRole('button', { name: `Изменить ${address}`, exact: true });
  const action = (name) => table.getByRole('button', { name, exact: true });
  const undo = () => action('Отменить действие на доске').click();
  const redo = () => action('Повторить действие на доске').click();
  const set = async (address, value) => {
    await cell(address).click();
    await table.getByLabel(`Ячейка ${address}`, { exact: true }).fill(value);
    await action('Сохранить ячейку').click();
  };

  await expect(cell('C3')).toHaveText('');
  await set('A1', 'Название');
  await set('B1', 'Цена');
  await set('A2', 'Бета');
  await set('B2', '1,20');
  await set('A3', 'Альфа');
  await set('B3', '1,10');
  await column('B').click();
  await table.getByLabel('Сохранить первую строку').check();
  await action('По возрастанию').click();
  await expect(cell('A1')).toHaveText('Название');
  await expect(cell('A2')).toHaveText('Альфа');
  await expect(cell('B3')).toHaveText('1,20');
  await action('По убыванию').click();
  await expect(cell('A2')).toHaveText('Бета');
  await undo();
  await expect(cell('A2')).toHaveText('Альфа');
  await redo();
  await expect(cell('A2')).toHaveText('Бета');

  await row(2).click();
  await action('Вставить выше').click();
  await expect(cell('A2')).toHaveText('');
  await expect(cell('A3')).toHaveText('Бета');
  await action('Удалить строку').click();
  await expect(cell('A2')).toHaveText('Бета');
  await row(2).click();
  await action('Вставить ниже').click();
  await expect(cell('A3')).toHaveText('');
  await expect(cell('A4')).toHaveText('Альфа');
  await row(4).click();
  await action('Удалить строку').click();
  await expect(cell('A4')).toHaveCount(0);
  await undo();
  await expect(cell('A4')).toHaveText('Альфа');

  await column('B').click();
  await action('Вставить слева').click();
  await expect(cell('B1')).toHaveText('');
  await expect(cell('C1')).toHaveText('Цена');
  await action('Вставить справа').click();
  await expect(cell('D1')).toHaveText('Цена');
  await column('D').click();
  await action('Удалить столбец').click();
  await expect(cell('D1')).toHaveText('');
  await undo();
  await expect(cell('D1')).toHaveText('Цена');
  await action('Закрыть таблицу').click();
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  const [object] = await exportObjects(page);
  expect(object.type).toBe('table');
  expect(object.width).toBe(600);
  expect(object.table.rows).toEqual([
    ['Название', '', '', 'Цена', ''],
    ['Бета', '', '', '1,20', ''],
    ['', '', '', '', ''],
    ['Альфа', '', '', '1,10', ''],
  ]);
});

test('choose a visible XLSX sheet, reject invalid files, and undo the complete import', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `xlsx-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Импорт XLSX');
  await page.getByRole('button', { name: 'Импорт таблицы' }).click();
  const dialog = page.getByRole('dialog', { name: 'Импорт таблицы' });
  const input = dialog.getByLabel('Файл CSV или XLSX');
  const add = dialog.getByRole('button', { name: 'Добавить на доску' });
  const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  await input.setInputFiles({
    name: 'too-large.csv',
    mimeType: 'text/csv',
    buffer: Buffer.alloc(2 * 1024 * 1024 + 1),
  });
  await expect(dialog.getByRole('alert')).toContainText('2 МиБ');
  await expect(add).toBeDisabled();
  const unsafe = await makeWorkbook({ 'xl/workbook.xml': '<!DOCTYPE workbook><workbook/>' });
  await input.setInputFiles({ name: 'invalid.xlsx', mimeType, buffer: Buffer.from(unsafe) });
  await expect(dialog.getByRole('alert')).toContainText('DTD');
  await expect(add).toBeDisabled();
  await input.setInputFiles({
    name: 'books.xlsx',
    mimeType,
    buffer: Buffer.from(await makeWorkbook()),
  });
  const sheets = dialog.getByLabel('Лист XLSX');
  await expect(sheets.locator('option')).toHaveText(['Исходный', 'Отчёт']);
  await sheets.selectOption({ label: 'Отчёт' });
  await add.click();
  await expect(page.getByRole('status').getByText('Таблица добавлена на доску.')).toBeVisible();
  const [object] = await exportObjects(page);
  expect(object.table).toMatchObject({
    title: 'Отчёт',
    rows: [
      ['', 'Сумма', 'TRUE'],
      ['', '', ''],
      ['7', '=9+4', '<метка>\nстрока'],
    ],
  });
  await page.keyboard.press('Control+z');
  expect(await exportObjects(page)).toHaveLength(0);
  await page.keyboard.press('Control+Shift+z');
  expect((await exportObjects(page))[0].table).toEqual(object.table);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.getByRole('button', { name: 'Действия с доской «Импорт XLSX»' }).click();
  const mobileImport = page.getByRole('menuitem', { name: 'Импорт таблицы' });
  await expect(mobileImport).toBeInViewport({ ratio: 1 });
  await mobileImport.click();
  await expect(dialog).toBeVisible();
});

test('upload and export a board image with signed, board-scoped access', async ({
  page,
  app,
  browser,
}) => {
  const suffix = randomUUID();
  await register(page, app, `image-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Доска с фото');
  const editorUrl = page.url();
  const boardId = new URL(editorUrl).searchParams.get('board');
  const boardPath = `${app.config.apiUrl}/api/boards/${boardId}`;
  const imagesPath = `${boardPath}/images`;
  const requestHeaders = { origin: app.origin, 'content-type': 'image/png' };
  const image = await sharp({
    create: { width: 120, height: 80, channels: 3, background: '#bd3f55' },
  })
    .withMetadata()
    .png()
    .toBuffer();
  const upload = page.getByLabel('Файл изображения');

  await upload.setInputFiles({
    name: 'fake.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await expect(
    page
      .getByRole('status')
      .getByText('Файл не является корректным статическим PNG, JPEG или WebP.'),
  ).toBeVisible();
  expect(
    (
      await page.request.post(imagesPath, {
        headers: requestHeaders,
        data: Buffer.alloc(8 * 1024 * 1024 + 1),
      })
    ).status(),
  ).toBe(413);
  expect(
    (
      await page.request.post(imagesPath, {
        headers: { ...requestHeaders, origin: 'https://other.example.test' },
        data: image,
      })
    ).status(),
  ).toBe(403);
  expect(await exportObjects(page)).toHaveLength(0);

  await upload.setInputFiles({ name: 'board-photo.png', mimeType: 'image/png', buffer: image });
  await expect(page.getByRole('status').getByText('Изображение добавлено на доску.')).toBeVisible();
  await expectSaved(page);
  const [object] = await exportObjects(page);
  expect(object).toMatchObject({ type: 'image', width: 120, height: 80 });
  expect(object.imageId).toMatch(/^[\da-f-]{36}$/);
  const assetPath = `${imagesPath}/${object.imageId}`;
  expect((await page.request.get(assetPath)).status()).toBe(404);
  const issued = await page.request.get(`${assetPath}/access`);
  expect(issued.ok()).toBe(true);
  const { expires, signature } = await issued.json();
  const signed = `${assetPath}?expires=${expires}&signature=${signature}`;
  const asset = await page.request.get(signed);
  expect(asset.status()).toBe(200);
  expect(asset.headers()).toMatchObject({
    'content-type': 'image/png',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  expect((await sharp(await asset.body()).metadata()).exif).toBeUndefined();
  expect((await page.request.get(`${assetPath}?expires=1&signature=${signature}`)).status()).toBe(
    404,
  );
  expect(
    (
      await page.request.get(`${assetPath}?expires=${expires}&signature=${'A'.repeat(43)}`)
    ).status(),
  ).toBe(404);

  const { board } = await (await page.request.get(boardPath)).json();
  const readerContext = await browser.newContext();
  try {
    const reader = await readerContext.newPage();
    const readerEmail = `image-reader-${suffix}@example.test`;
    await register(reader, app, readerEmail, 'Читатель');
    expect((await reader.request.get(signed)).status()).toBe(404);
    const member = await page.request.post(
      `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
      { headers: { origin: app.origin }, data: { email: readerEmail, role: 'viewer' } },
    );
    expect(member.ok()).toBe(true);
    expect((await reader.request.get(signed)).status()).toBe(404);
    expect((await reader.request.get(`${assetPath}/access`)).ok()).toBe(true);
    expect(
      (await reader.request.post(imagesPath, { headers: requestHeaders, data: image })).status(),
    ).toBe(403);
    await reader.goto(editorUrl);
    await expect(reader.getByRole('button', { name: 'Добавить изображение' })).toHaveCount(0);
    await expect
      .poll(() =>
        reader
          .locator('.konvajs-content canvas')
          .nth(1)
          .evaluate((canvas) => [...canvas.getContext('2d').getImageData(640, 430, 1, 1).data]),
      )
      .toEqual([189, 63, 85, 255]);
  } finally {
    await readerContext.close();
  }

  const frame = {
    id: 'image-frame',
    type: 'frame',
    x: object.x - 10,
    y: object.y - 10,
    width: 140,
    height: 100,
    color: '#ffffff',
    text: 'Фото',
    zIndex: 0,
  };
  await page.getByLabel('Импорт файла доски').setInputFiles({
    name: 'frame.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects: [frame] })),
  });
  await expect(
    page.getByRole('status').getByText('Добавлено объектов — 1.', { exact: false }),
  ).toBeVisible();
  const open = page.getByRole('button', { name: 'Экспорт изображения' });
  const dialog = page.getByRole('dialog', { name: 'Экспорт изображения' });
  await open.click();
  await dialog.getByLabel('Формат').selectOption('svg');
  const svg = (await downloadImage(page, dialog, 'SVG')).toString('utf8');
  expect(svg).toMatch(/<image[^>]+href="data:image\/png;base64,/);
  expect(svg).not.toContain(assetPath);
  await open.click();
  const png = await downloadImage(page, dialog, 'PNG');
  expect([
    ...(await sharp(png)
      .extract({ left: 70, top: 50, width: 1, height: 1 })
      .removeAlpha()
      .raw()
      .toBuffer()),
  ]).toEqual([189, 63, 85]);
  await open.click();
  await dialog.getByLabel('Формат').selectOption('pdf');
  const pdfBytes = await downloadImage(page, dialog, 'PDF');
  const pdf = pdfBytes.toString('latin1');
  const stream = /\/Subtype \/Image \/Width 280 \/Height 200 .*? \/Length (\d+) >>\nstream\n/.exec(
    pdf,
  );
  expect(stream).not.toBeNull();
  const start = stream.index + stream[0].length;
  const pixels = inflateSync(pdfBytes.subarray(start, start + Number(stream[1])));
  const offset = (280 * 100 + 140) * 3;
  expect([...pixels.subarray(offset, offset + 3)]).toEqual([189, 63, 85]);

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт доски в JSON' }).click();
  const portable = await readFile(await (await pending).path());
  expect(JSON.parse(portable).images[object.imageId]).toMatchObject({ type: 'image/png' });
  const create = await page.request.post(`${app.config.apiUrl}/api/boards`, {
    headers: { origin: app.origin },
    data: { workspaceId: board.workspaceId, title: 'Копия фото' },
  });
  expect(create.status()).toBe(201);
  const { board: target } = await create.json();
  expect(
    (
      await page.request.get(
        `${app.config.apiUrl}/api/boards/${target.id}/images/${object.imageId}/access`,
      )
    ).status(),
  ).toBe(404);
  const targetUrl = new URL(editorUrl);
  targetUrl.searchParams.set('board', target.id);
  await page.goto(targetUrl.href);
  await expectSaved(page);
  await page
    .getByLabel('Импорт файла доски')
    .setInputFiles({ name: 'portable.json', mimeType: 'application/json', buffer: portable });
  await expect(
    page.getByRole('status').getByText('Добавлено объектов — 2.', { exact: false }),
  ).toBeVisible();
  const copy = (await exportObjects(page)).find(({ type }) => type === 'image');
  expect(copy.imageId).not.toBe(object.imageId);
});

test('export selected frames as separate lossless PDF pages in board order', async ({
  page,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `pdf-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Проверка PDF');
  const open = page.getByRole('button', { name: 'Экспорт изображения' });
  const dialog = page.getByRole('dialog', { name: 'Экспорт изображения' });
  const save = dialog.getByRole('button', { name: 'Скачать PDF' });
  await open.click();
  await dialog.getByLabel('Формат').selectOption('pdf');
  await expect(dialog.getByText('На доске пока нет фреймов.')).toBeVisible();
  await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: 'Отмена' }).click();

  await importExportFixture(page, [
    {
      id: 'excluded',
      type: 'frame',
      x: 700,
      y: 600,
      width: 200,
      height: 200,
      color: '#ff1111',
      text: 'Пропустить',
    },
    {
      id: 'portrait',
      type: 'frame',
      x: 940,
      y: 220,
      width: 220,
      height: 340,
      color: '#c3e6fa',
      text: 'Итоги',
    },
    {
      id: 'result-note',
      type: 'sticky',
      x: 960,
      y: 255,
      width: 175,
      height: 92,
      color: '#64529a',
      text: 'Итоги встречи\nПлан готов',
      fontSize: 19,
    },
    {
      id: 'result-circle',
      type: 'circle',
      x: 1070,
      y: 455,
      width: 70,
      height: 70,
      color: '#ff922b',
    },
    {
      id: 'oversize',
      type: 'frame',
      x: 1500,
      y: 500,
      width: 9000,
      height: 300,
      color: '#ffffff',
      text: 'Слишком большой',
    },
  ]);
  await open.click();
  await dialog.getByLabel('Формат').selectOption('pdf');
  const frameNames = ['Обзор (1)', 'Пропустить (2)', 'Итоги (3)', 'Слишком большой (4)'];
  for (const name of frameNames) {
    const frame = dialog.getByRole('checkbox', { name });
    await expect(frame).toBeChecked();
    await frame.uncheck();
  }
  await expect(save).toBeDisabled();
  const oversized = dialog.getByRole('checkbox', { name: frameNames[3] });
  await oversized.check();
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('слишком большой для PDF');
  await oversized.uncheck();
  await dialog.getByRole('checkbox', { name: frameNames[2] }).check();
  await dialog.getByRole('checkbox', { name: frameNames[0] }).check();

  const pending = page.waitForEvent('download');
  await save.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('amartu-Проверка PDF.pdf');
  const path = testInfo.outputPath('frames.pdf');
  await download.saveAs(path);
  await expect(page.getByRole('status').getByText('PDF сохранён. Страниц — 2.')).toBeVisible();

  const file = await readFile(path);
  const pdf = file.toString('latin1');
  expect(pdf).toMatch(/^%PDF-1\.4/);
  expect(pdf).toContain('/Count 2 /Kids [3 0 R 6 0 R]');
  expect(
    [...pdf.matchAll(/\/MediaBox \[0 0 (\S+) (\S+)\]/g)].map((match) => [
      Number(match[1]),
      Number(match[2]),
    ]),
  ).toEqual([
    [270, 165],
    [165, 255],
  ]);
  expect(pdf).not.toMatch(/\/(?:OpenAction|JavaScript|EmbeddedFile|Annots)\b/);
  const xrefOffset = Number(pdf.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  const xref = pdf.slice(xrefOffset).split('\n');
  expect(xref.slice(0, 3)).toEqual(['xref', '0 9', '0000000000 65535 f ']);
  for (let id = 1; id <= 8; id++) {
    const offset = Number(xref[id + 2].slice(0, 10));
    const header = `${id} 0 obj\n`;
    expect(pdf.slice(offset, offset + header.length)).toBe(header);
  }

  const images = [
    ...pdf.matchAll(
      /\/Subtype \/Image \/Width (\d+) \/Height (\d+) \/BitsPerComponent 8 \/ColorSpace \/DeviceRGB \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/g,
    ),
  ].map((match) => {
    const [width, height, length] = match.slice(1).map(Number);
    const start = match.index + match[0].length;
    const pixels = inflateSync(file.subarray(start, start + length));
    expect(pixels.byteLength).toBe(width * height * 3);
    return {
      width,
      height,
      pixel: (x, y) => [...pixels.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)],
    };
  });
  expect(images.map(({ width, height }) => [width, height])).toEqual([
    [720, 440],
    [440, 680],
  ]);
  expect(images[0].pixel(10, 10)).toEqual([255, 231, 160]);
  expect(images[0].pixel(70, 70)).toEqual([18, 106, 74]);
  expect(images[0].pixel(700, 220)).toEqual([255, 231, 160]);
  expect(images[1].pixel(10, 10)).toEqual([195, 230, 250]);
  expect(images[1].pixel(60, 100)).toEqual([100, 82, 154]);
  expect(images[1].pixel(325, 540)).toEqual([255, 146, 43]);
});

test('create, format, undo, redo and reconnect a shared board', async ({ page, browser, app }) => {
  const suffix = randomUUID();
  const title = 'Совместная доска';
  await register(page, app, `owner-${suffix}@example.test`, 'Автор');
  const colleagueContext = await browser.newContext();
  try {
    const colleague = await colleagueContext.newPage();
    const email = `editor-${suffix}@example.test`;
    await register(colleague, app, email, 'Коллега');
    await createBoard(page, suffix, title);
    const boardUrl = page.url();
    await page.getByRole('link', { name: 'Выйти из доски к списку досок' }).click();
    await page.getByRole('button', { name: 'Участники', exact: true }).click();
    await page.getByLabel('Email участника').fill(email);
    await page.getByRole('button', { name: 'Сохранить роль' }).click();
    await expect(page.getByText(`Коллега · ${email}`, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Мои доски/ }).click();
    await page.getByRole('link', { name: new RegExp(title) }).click();
    await expectSaved(page);

    let online = true;
    let socket;
    await colleague.routeWebSocket(`${app.config.websocketUrl}/**`, (route) => {
      if (!online) return route.close({ code: 1011 });
      socket = route;
      route.connectToServer();
    });
    await colleague.goto(boardUrl);
    await expectSaved(colleague);

    await page.getByRole('button', { name: 'Стикер', exact: true }).click();
    await page.mouse.click(350, 350);
    await page.getByRole('button', { name: 'Выделение', exact: true }).click();
    await editText(page, 375, 380, 'План команды');
    await expect.poll(async () => (await exportObjects(colleague))[0]?.text).toBe('План команды');

    await page.getByRole('button', { name: 'По правому краю' }).click();
    await expect.poll(async () => (await exportObjects(colleague))[0]?.align).toBe('right');
    await page.getByTitle('Отменить (Ctrl+Z)').click();
    await expect(page.getByRole('button', { name: 'По центру' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTitle('Повторить (Ctrl+Shift+Z)').click();
    await expect.poll(async () => (await exportObjects(colleague))[0]?.align).toBe('right');

    online = false;
    await socket.close({ code: 1011 });
    await expect(
      colleague.getByText('Нет подключения — изменения остаются локально'),
    ).toBeVisible();
    await editText(colleague, 375, 380, 'Правка без связи');
    expect((await exportObjects(colleague))[0].text).toBe('Правка без связи');
    expect((await exportObjects(page))[0].text).toBe('План команды');
    online = true;
    await expectSaved(colleague);
    await expect.poll(async () => (await exportObjects(page))[0]?.text).toBe('Правка без связи');
    await page.reload();
    await expectSaved(page);
    expect((await exportObjects(page))[0]).toMatchObject({
      text: 'Правка без связи',
      align: 'right',
    });
  } finally {
    await colleagueContext.close();
  }
});

test('revoke other account sessions and close their already open boards', async ({
  page,
  browser,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  const email = `sessions-${suffix}@example.test`;
  await register(page, app, email, 'Владелец');
  await createBoard(page, suffix, 'Доска активных сессий');
  const boardUrl = page.url();
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const openBoards = await Promise.all(
      contexts.map(async (context) => {
        const device = await context.newPage();
        await device.addInitScript((config) => (window.__AMARTU_CONFIG__ = config), app.config);
        await device.goto(`${app.origin}/?dashboard=1`);
        await expect(device.getByRole('button', { name: 'Активные сессии' })).toHaveCount(0);
        await device.getByLabel('Email', { exact: true }).fill(email);
        await device.getByLabel('Пароль', { exact: true }).fill('test-browser-password');
        await device.getByRole('button', { name: 'Войти в пространство' }).click();
        await expect(device.getByRole('button', { name: /Мои доски/ })).toBeVisible();
        await device.goto(boardUrl);
        await expectSaved(device);
        return device;
      }),
    );
    await page.getByRole('link', { name: 'Выйти из доски к списку досок' }).click();
    const openSessions = page.getByRole('button', { name: 'Активные сессии', exact: true });
    await openSessions.click();
    const dialog = page.getByRole('dialog', { name: 'Активные сессии' });
    const sessions = dialog.getByRole('list', { name: 'Сессии аккаунта' });
    await expect(sessions.getByRole('listitem')).toHaveCount(3);
    await expect(sessions.getByRole('listitem').first()).toContainText('Текущая сессия');
    await expect(sessions.getByRole('listitem').first().getByRole('button')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('account-sessions-desktop.png') });

    await page.setViewportSize({ width: 360, height: 740 });
    await dialog.getByRole('button', { name: 'Завершить все другие сессии' }).click();
    const confirm = dialog.getByRole('button', { name: 'Подтвердить завершение' });
    await expect(confirm).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('account-sessions-mobile.png') });
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(sessions.getByRole('listitem')).toHaveCount(3);
    await dialog.getByRole('button', { name: 'Завершить все другие сессии' }).click();
    await confirm.click();
    await expect(dialog.getByRole('status')).toHaveText('Завершено сессий — 2.');
    await expect(sessions.getByRole('listitem')).toHaveCount(1);
    await Promise.all(
      openBoards.map((device) =>
        expect(device.getByRole('heading', { name: 'Доска недоступна' })).toBeVisible(),
      ),
    );
    await dialog.getByRole('button', { name: 'Закрыть активные сессии' }).click();
    await expect(openSessions).toBeFocused();
    await page.reload();
    await expect(openSessions).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test('update board permissions in an open tab after the owner changes a role', async ({
  page,
  browser,
  app,
}) => {
  const suffix = randomUUID();
  const title = 'Доска с обновлением прав';
  const email = `colleague-${suffix}@example.test`;
  const colleagueContext = await browser.newContext();
  try {
    const colleague = await colleagueContext.newPage();
    await register(colleague, app, email, 'Коллега');
    await register(page, app, `owner-${suffix}@example.test`, 'Автор');
    await createBoard(page, suffix, title);
    const boardUrl = page.url();
    await page.getByRole('link', { name: 'Выйти из доски к списку досок' }).click();
    await page.getByRole('button', { name: 'Участники', exact: true }).click();
    async function setRole(role, label) {
      await page.getByLabel('Email участника').fill(email);
      await page.getByLabel('Роль участника').selectOption(role);
      await page.getByRole('button', { name: 'Сохранить роль' }).click();
      await expect(page.getByText(`Коллега · ${email}`).locator('..')).toContainText(label);
    }
    await setRole('editor', 'Редактор');
    await colleague.goto(boardUrl);
    await expectSaved(colleague);
    await colleague.getByRole('button', { name: 'Стикер', exact: true }).click();
    await colleague.mouse.click(350, 350);
    await expectSaved(colleague);
    await expect.poll(async () => (await exportObjects(colleague)).length).toBe(1);

    const navigations = [];
    colleague.on('framenavigated', (frame) => {
      if (frame === colleague.mainFrame()) navigations.push(frame.url());
    });
    await setRole('viewer', 'Читатель');
    await expect(colleague.getByRole('status').getByText('Просмотр')).toBeVisible();
    await expect(colleague.getByRole('button', { name: 'Стикер', exact: true })).toHaveCount(0);
    await expect(colleague.getByRole('button', { name: 'Добавить объекты из JSON' })).toHaveCount(
      0,
    );
    await expect(colleague.getByLabel('Импорт файла доски')).toHaveCount(0);
    expect(await exportObjects(colleague, true)).toHaveLength(1);
    await colleague.getByRole('button', { name: 'Экспорт изображения' }).click();
    const imageDialog = colleague.getByRole('dialog', { name: 'Экспорт изображения' });
    await imageDialog.getByLabel('Формат').selectOption('svg');
    expect((await downloadImage(colleague, imageDialog, 'SVG')).toString('utf8')).toContain(
      '<rect',
    );
    await colleague.getByRole('button', { name: 'Комментарии', exact: true }).click();
    await expect(colleague.getByLabel('Новый комментарий')).toHaveCount(0);

    const ownerBoard = await page.context().newPage();
    await ownerBoard.addInitScript((config) => (window.__AMARTU_CONFIG__ = config), app.config);
    await ownerBoard.goto(boardUrl);
    await expectSaved(ownerBoard);
    await ownerBoard.getByRole('button', { name: 'Стикер', exact: true }).click();
    await ownerBoard.mouse.click(600, 350);
    await expectSaved(ownerBoard);
    await expect.poll(async () => (await exportObjects(colleague)).length).toBe(2);

    await setRole('commenter', 'Комментатор');
    await expect(colleague.getByLabel('Новый комментарий')).toBeVisible();
    await expect(colleague.getByRole('button', { name: 'Стикер', exact: true })).toHaveCount(0);
    await colleague.getByRole('button', { name: 'Закрыть комментарии' }).click();
    await setRole('editor', 'Редактор');
    await expectSaved(colleague);
    await colleague.getByRole('button', { name: 'Стикер', exact: true }).click();
    await colleague.mouse.click(850, 350);
    await expectSaved(colleague);
    await expect.poll(async () => (await exportObjects(ownerBoard)).length).toBe(3);
    expect(navigations).toEqual([]);
  } finally {
    await colleagueContext.close();
  }
});

test('drag a selection with a frame and connector, then undo and redo it as one step', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Доска для переноса');
  const fixture = [
    { id: 'frame', type: 'frame', x: 260, y: 230, width: 380, height: 320, text: 'Фрейм' },
    { id: 'child', type: 'sticky', x: 300, y: 310, width: 120, height: 100, text: 'Внутри' },
    { id: 'other', type: 'sticky', x: 690, y: 310, width: 120, height: 100, text: 'Снаружи' },
    { id: 'locked', type: 'rect', x: 450, y: 410, width: 90, height: 70, isLocked: true },
    {
      id: 'arrow',
      type: 'arrow',
      x: 420,
      y: 360,
      width: 0,
      height: 0,
      points: [0, 0, 270, 0],
      startObjectId: 'child',
      endObjectId: 'other',
    },
  ].map((object, zIndex) => ({ ...object, color: '#d4e5f2', zIndex }));
  await page.getByLabel('Импорт файла доски').setInputFiles({
    name: 'selection.amartu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects: fixture })),
  });
  await expect(page.getByRole('status').getByText(/Добавлено объектов/)).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  const original = await exportObjects(page);
  const expected = original.map((object) =>
    object.isLocked ? object : { ...object, x: object.x + 100, y: object.y + 80 },
  );

  // Marquee selection followed by dragging one of the selected objects.
  await page.mouse.move(220, 200);
  await page.mouse.down();
  await page.mouse.move(830, 565, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(327, 335);
  await page.mouse.down();
  await page.mouse.move(427, 415, { steps: 8 });
  await page.mouse.up();
  expect(await exportObjects(page)).toEqual(expected);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect(await exportObjects(page)).toEqual(original);
  await page.getByTitle('Повторить (Ctrl+Shift+Z)').click();
  expect(await exportObjects(page)).toEqual(expected);
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  expect(await exportObjects(page)).toEqual(expected);
});

test('create a colored note and shape, format their connector and move the note', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `diagram-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Схема из двух объектов');

  await page.getByRole('button', { name: 'Стикер', exact: true }).click();
  await page.getByRole('button', { name: 'Цвет стикера #bbf7d0', exact: true }).click();
  await page.mouse.click(360, 340);

  await page.keyboard.press('KeyS');
  const shapes = page.getByRole('region', { name: 'Выбор фигуры' });
  await shapes.getByLabel('Свой цвет фигуры').fill('#c4b5fd');
  await shapes.getByRole('button', { name: 'Круг', exact: true }).click();
  await page.mouse.click(590, 345);

  await page.keyboard.press('KeyA');
  await page.mouse.move(420, 400);
  await page.mouse.down();
  await page.mouse.move(650, 400, { steps: 8 });
  await page.mouse.up();
  await expectSaved(page);
  const [sticky, circle, arrow] = await exportObjects(page, true);
  expect(sticky).toMatchObject({ type: 'sticky', color: '#bbf7d0' });
  expect(circle).toMatchObject({ type: 'circle', color: '#c4b5fd' });
  expect(arrow).toMatchObject({ type: 'arrow', startObjectId: sticky.id, endObjectId: circle.id });

  await page.keyboard.press('KeyV');
  await expect(page.getByRole('button', { name: 'Выделение', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.mouse.click(550, 410);
  const formatting = page.getByRole('button', { name: 'Оформление связи' });
  await formatting.click();
  await page.getByRole('combobox', { name: 'Траектория' }).selectOption('elbow');
  await page.getByRole('combobox', { name: 'Линия', exact: true }).selectOption('dashed');
  await page.getByRole('combobox', { name: 'Окончание' }).selectOption('none');
  await page.getByRole('combobox', { name: 'Толщина' }).selectOption('5');
  await page.getByRole('button', { name: 'Цвет связи #0f766e' }).click();
  const label = page.getByLabel('Подпись связи');
  await label.fill('Передать задачу');
  await label.press('Enter');
  await expectSaved(page);
  await formatting.press('Control+KeyZ');
  await expect(label).toHaveValue('');
  await formatting.press('Control+Shift+KeyZ');
  await expect(label).toHaveValue('Передать задачу');
  const expectedConnector = {
    ...arrow,
    connectorRoute: 'elbow',
    connectorStyle: 'dashed',
    connectorEnd: 'none',
    strokeWidth: 5,
    color: '#0f766e',
    connectorLabel: 'Передать задачу',
  };
  await formatting.click();
  await page.mouse.click(900, 610);
  await expect(formatting).toHaveCount(0);
  await page.mouse.click(550, 397);
  await expect(formatting).toBeVisible();

  await page.mouse.move(420, 400);
  await page.mouse.down();
  await page.mouse.move(410, 295, { steps: 8 });
  await page.mouse.up();
  await expectSaved(page);
  const [movedSticky, unchangedCircle, attachedArrow] = await exportObjects(page, true);
  expect(movedSticky).toMatchObject({ id: sticky.id, x: sticky.x - 10, y: sticky.y - 105 });
  expect(unchangedCircle).toEqual(circle);
  expect(attachedArrow).toEqual(expectedConnector);

  await page.getByRole('button', { name: 'Форма и размер' }).click();
  await page.getByRole('combobox', { name: 'Ширина объекта' }).selectOption('220');
  await page.getByRole('combobox', { name: 'Скругление' }).selectOption('16');
  await page.getByTitle('Цвет фона', { exact: true }).click();
  await page.getByRole('button', { name: 'Цвет фона #000000', exact: true }).click();
  await expectSaved(page);
  await page.mouse.dblclick(390, 285);
  const editor = page.getByRole('textbox');
  await expect(editor).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(editor).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await editor.press('Escape');
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  const afterReload = await exportObjects(page, true);
  expect(afterReload).toContainEqual(expectedConnector);
  expect(afterReload).toContainEqual({
    ...movedSticky,
    width: 220,
    height: 220,
    cornerRadius: 16,
    color: '#000000',
    isTransparent: false,
  });
});

test('edit a mind map tree on the canvas and undo a branch deletion', async ({ page, app }) => {
  const suffix = randomUUID();
  await register(page, app, `mindmap-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Ветви проекта');
  await page.getByRole('button', { name: 'Карта идей', exact: true }).click();
  await page.mouse.click(310, 260);
  const controls = page.getByRole('region', { name: 'Редактирование карты идей' });
  const text = controls.getByRole('textbox', { name: 'Текст ветви' });
  const branches = controls.getByRole('combobox', { name: 'Ветвь карты' });
  const rename = async (value) => {
    await text.fill(value);
    await text.press('Enter');
    await expect(text).toHaveValue(value);
  };
  await rename('Запуск проекта');
  await page.getByRole('button', { name: 'Добавить ветвь справа' }).click();
  await expect(text).toHaveValue('Новая ветвь');
  await rename('Исследование');
  const research = await branches.inputValue();
  await page.mouse.click(620, 282);
  await page.keyboard.press('Tab');
  await expect(text).toHaveValue('Новая ветвь');
  await rename('Поговорить с командой');
  await page.mouse.click(620, 282);
  await expect(branches).toHaveValue(research);
  await page.keyboard.press('Enter');
  await expect(text).toHaveValue('Новая ветвь');
  await rename('Разработка');
  const development = await branches.inputValue();
  await controls.getByRole('button', { name: 'Ветвь выше' }).click();
  await expect(branches.getByRole('option')).toHaveText([
    'Запуск проекта',
    '– Разработка',
    '– Исследование',
    '– – Поговорить с командой',
  ]);

  await branches.selectOption(research);
  await controls.getByRole('button', { name: 'Свернуть ветвь' }).click();
  await expect(branches.getByRole('option', { name: /Поговорить/ })).toHaveCount(0);
  await controls.getByRole('button', { name: 'Раскрыть ветвь' }).click();
  await branches.selectOption({ label: '– – Поговорить с командой' });
  await controls.getByRole('combobox', { name: 'Родительская ветвь' }).selectOption(development);
  await controls.getByRole('combobox', { name: 'Стиль узла' }).selectOption('plain');
  await controls.getByRole('button', { name: 'Удалить ветвь' }).click();
  await expect(branches.getByRole('option', { name: /Поговорить/ })).toHaveCount(0);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  await expect(branches.getByRole('option', { name: /Поговорить/ })).toHaveCount(1);
  await page.mouse.move(351, 282);
  await page.mouse.down();
  await page.mouse.move(385, 312, { steps: 6 });
  await page.mouse.up();
  await expectSaved(page);
  const [map] = await exportObjects(page);
  expect(map).toMatchObject({ type: 'mindmap', text: 'Запуск проекта', x: 344, y: 290 });
  expect(map.mindMapNodes).toContainEqual(
    expect.objectContaining({
      text: 'Поговорить с командой',
      parentId: development,
      style: 'plain',
    }),
  );
  await page.reload();
  await expectSaved(page);
  expect(await exportObjects(page)).toEqual([map]);
});

test('open linked documents and tables from a mind map as editor and viewer', async ({
  page,
  browser,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `link-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Материалы карты');
  const boardUrl = page.url();
  const boardId = new URL(boardUrl).searchParams.get('board');
  const boardApi = `${app.config.apiUrl}/api/boards/${boardId}`;
  const { board } = await (await page.request.get(boardApi)).json();
  const geometry = { width: 216, height: 80, color: '#55448e' };
  const map = { ...geometry, id: 'map', type: 'mindmap', x: 280, y: 210, zIndex: 1 };
  const fixture = [
    {
      ...map,
      mindMapNodes: [
        {
          id: 'root',
          parentId: null,
          text: 'Запуск',
          style: 'round',
          order: 0,
          collapsed: false,
          linkedObjectIds: ['outside', 'note'],
        },
      ],
    },
    {
      ...geometry,
      id: 'brief',
      type: 'document',
      x: 570,
      y: 210,
      zIndex: 2,
      document: { title: 'Требования', blocks: [] },
    },
    {
      ...geometry,
      id: 'budget',
      type: 'table',
      x: 930,
      y: 210,
      zIndex: 3,
      table: { title: 'Бюджет', rows: [['120']] },
    },
    { ...geometry, id: 'note', type: 'sticky', x: 570, y: 370, zIndex: 4 },
  ];
  async function importObjects(objects) {
    await page.getByLabel('Импорт файла доски').setInputFiles({
      name: 'mind-map-links.amartu.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects })),
    });
    await expect(
      page.getByText(`Добавлено объектов — ${objects.length}.`, { exact: false }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
    await expectSaved(page);
  }
  await importObjects(fixture);
  await page.mouse.click(map.x + 40, map.y + 22);
  const linksDialog = (tab) => tab.getByRole('dialog', { name: 'Связи узла' });
  const links = linksDialog(page);
  const clickMarker = (tab, offset = 0) => tab.mouse.click(map.x + 201, map.y + 22 + offset);
  const openLinks = (tab) => tab.getByRole('button', { name: 'Связи узла', exact: true }).click();
  const closeLinks = (tab) =>
    linksDialog(tab).getByRole('button', { name: 'Закрыть связи узла' }).click();
  const add = async (label) => {
    await links.getByLabel('Документ или таблица').selectOption({ label });
    await links.getByRole('button', { name: 'Добавить связь' }).click();
  };
  await openLinks(page);
  await expect(links.getByText('У узла пока нет связей.')).toBeVisible();
  await expect(links.getByLabel('Документ или таблица').locator('option')).toHaveCount(3);
  await add('Документ · Требования');
  await add('Таблица · Бюджет');
  await page.screenshot({ path: testInfo.outputPath('mind-map-links.png') });
  await links.getByRole('button', { name: 'Открыть Документ · Требования' }).click();
  const doc = (tab) => tab.getByRole('dialog', { name: 'Требования' });
  await expect(doc(page).getByRole('button', { name: 'Добавить блок', exact: true })).toBeVisible();
  await doc(page).getByRole('button', { name: 'Закрыть документ' }).click();
  await expectSaved(page);
  const original = await exportObjects(page);
  const idOf = (objects, type) => objects.find((object) => object.type === type).id;
  const rootOf = (objects) => objects.find((object) => object.type === 'mindmap').mindMapNodes[0];
  expect(rootOf(original).linkedObjectIds).toEqual(
    [idOf(original, 'document'), idOf(original, 'table')].sort(),
  );
  const cover = await (await page.request.get(`${boardApi}/cover`)).json();
  expect(rootOf(cover.objects).linkedObjectIds).toBeUndefined();

  await importObjects(original.map((object) => ({ ...object, y: object.y + 300 })));
  const all = await exportObjects(page);
  const copies = all.filter((object) => !original.some(({ id }) => id === object.id));
  expect(rootOf(copies).linkedObjectIds).toEqual(
    [idOf(copies, 'document'), idOf(copies, 'table')].sort(),
  );
  await page.reload();
  await expectSaved(page);
  await clickMarker(page, 300);
  await expect(links.getByRole('button', { name: 'Открыть Таблица · Бюджет' })).toBeVisible();
  await closeLinks(page);

  const peerContext = await browser.newContext();
  try {
    const peer = await peerContext.newPage();
    const email = `link-reader-${suffix}@example.test`;
    await register(peer, app, email, 'Читатель');
    async function grant(role) {
      const response = await page.request.post(
        `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
        { headers: { origin: app.origin }, data: { email, role } },
      );
      expect(response.ok()).toBeTruthy();
    }
    await grant('editor');
    await peer.goto(boardUrl);
    await expectSaved(peer);
    await clickMarker(peer);
    await expect(linksDialog(peer).getByLabel('Документ или таблица')).toBeVisible();
    await grant('viewer');
    await expect(peer.getByRole('status').getByText('Просмотр')).toBeVisible();
    await expect(linksDialog(peer)).toHaveCount(0);
    await clickMarker(peer);
    await expect(linksDialog(peer).getByLabel('Документ или таблица')).toHaveCount(0);
    await expect(linksDialog(peer).getByRole('button', { name: /Убрать связь/ })).toHaveCount(0);
    await linksDialog(peer).getByRole('button', { name: 'Открыть Таблица · Бюджет' }).click();
    const table = peer.getByRole('dialog', { name: 'Бюджет' });
    await expect(table.getByRole('cell', { name: '120' })).toBeVisible();
    await expect(table.getByRole('textbox')).toHaveCount(0);
    await table.getByRole('button', { name: 'Закрыть таблицу' }).click();

    await page.mouse.click(960, 230);
    await page.keyboard.press('Delete');
    await clickMarker(peer);
    await expect(linksDialog(peer).getByText('Объект недоступен')).toBeVisible();
    await expect(
      linksDialog(peer).getByRole('button', { name: 'Открыть Таблица · Бюджет' }),
    ).toHaveCount(0);
    await page.getByTitle('Отменить (Ctrl+Z)').click();
    await expect(
      linksDialog(peer).getByRole('button', { name: 'Открыть Таблица · Бюджет' }),
    ).toBeVisible();

    await clickMarker(page);
    await links.getByRole('button', { name: /Убрать связь.*Требования/ }).click();
    await expect(
      linksDialog(peer).getByRole('button', { name: 'Открыть Документ · Требования' }),
    ).toHaveCount(0);
    await closeLinks(page);
    await expectSaved(page);
    expect(rootOf(await exportObjects(page)).linkedObjectIds).toEqual([idOf(original, 'table')]);
  } finally {
    await peerContext.close();
  }
});

test('search the open board and jump to matching branches, document blocks and table cells', async ({
  page,
  browser,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `search-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Поиск материалов');
  const boardUrl = page.url();
  const geometry = { width: 216, height: 90, color: '#55448e', x: 2700, y: 1700 };
  const root = {
    id: 'root',
    parentId: null,
    text: 'Обзор',
    style: 'round',
    order: 0,
    collapsed: true,
  };
  const term = '<b>План запуска</b>';
  await importExportFixture(page, [
    {
      ...geometry,
      id: 'ideas',
      type: 'mindmap',
      mindMapNodes: [
        root,
        { ...root, id: 'hidden', parentId: 'root', text: 'Ёлочные идеи', collapsed: false },
      ],
    },
    {
      ...geometry,
      id: 'brief',
      type: 'document',
      document: {
        title: 'Требования',
        blocks: [
          ...Array.from({ length: 14 }, (_, index) => ({
            id: randomUUID(),
            kind: 'paragraph',
            text: `Подробности проекта ${index + 1}`,
          })),
          { id: randomUUID(), kind: 'heading', text: term },
        ],
      },
    },
    {
      ...geometry,
      id: 'budget',
      type: 'table',
      table: {
        title: 'Бюджет',
        rows: Array.from({ length: 24 }, (_, index) => [index === 23 ? 'Резерв бюджета' : '']),
      },
    },
    {
      ...geometry,
      id: 'tasks',
      type: 'kanban',
      kanban: {
        columns: [{ id: randomUUID(), title: 'Готово', order: 0, limit: null }],
        cards: [],
      },
    },
  ]);
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  await expectSaved(page);
  const searchDialog = (tab) => tab.getByRole('dialog', { name: 'Поиск по доске' });
  const searchInput = (tab) => searchDialog(tab).getByRole('searchbox');
  const openSearch = (tab) =>
    tab.getByRole('button', { name: 'Поиск по доске', exact: true }).click();
  await page.keyboard.press('Control+f');
  await expect(searchInput(page)).toBeFocused();
  await searchInput(page).fill('елочные');
  await expect(
    searchDialog(page).getByRole('button', { name: /свёрнутая ветвь.*Ёлочные идеи/ }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('board-search-results.png') });
  await searchInput(page).press('Enter');
  await expect(searchDialog(page)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Текст ветви' })).toHaveValue('Обзор');
  await expect(page.getByRole('button', { name: 'Раскрыть ветвь' })).toBeVisible();

  await openSearch(page);
  await searchInput(page).fill('готово');
  await searchDialog(page)
    .getByRole('button', { name: /Канбан · колонка.*Готово/ })
    .click();
  const kanban = page.getByRole('dialog', { name: 'Канбан' });
  await expect(kanban.locator('[data-board-search-match]')).toContainText('Готово');
  await kanban.getByRole('button', { name: 'Закрыть Канбан' }).click();

  const boardId = new URL(boardUrl).searchParams.get('board');
  const { board } = await (
    await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}`)
  ).json();
  const context = await browser.newContext();
  try {
    const viewer = await context.newPage();
    const email = `search-viewer-${suffix}@example.test`;
    await register(viewer, app, email, 'Читатель');
    const access = await page.request.post(
      `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
      {
        headers: { origin: app.origin },
        data: { email, role: 'viewer' },
      },
    );
    expect(access.ok()).toBeTruthy();
    await viewer.goto(boardUrl);
    await expect(viewer.getByRole('status').getByText('Просмотр')).toBeVisible();
    await openSearch(viewer);
    await searchInput(viewer).fill('план запуска');
    const match = searchDialog(viewer).getByRole('button', { name: /Требования.*План запуска/ });
    await expect(match.locator('b')).toHaveCount(0);
    await match.click();
    const document = viewer.getByRole('dialog', { name: 'Требования' });
    const block = document.locator('[data-board-search-match]');
    await expect(block.getByRole('heading', { name: term })).toBeVisible();
    await expect(block).toBeInViewport();
    await expect(document.getByRole('button', { name: 'Добавить блок', exact: true })).toHaveCount(
      0,
    );
    await document.getByRole('button', { name: 'Закрыть документ' }).click();

    await openSearch(viewer);
    await searchInput(viewer).fill('резерв бюджета');
    await searchDialog(viewer)
      .getByRole('button', { name: /строка 24, столбец 1/ })
      .click();
    const table = viewer.getByRole('dialog', { name: 'Бюджет' });
    await expect(table.locator('[data-board-search-match]')).toHaveText('Резерв бюджета');
    await expect(table.getByRole('button', { name: 'Изменить A24' })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('present frames with keyboard, restore the camera and allow mobile readers', async ({
  page,
  browser,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `presentation-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Презентация проекта');
  const boardUrl = page.url();
  const launch = (tab) => tab.getByRole('button', { name: 'Презентация фреймов', exact: true });
  const dialog = (tab) => tab.getByRole('dialog', { name: 'Презентация фреймов' });
  const picker = (tab) => dialog(tab).getByRole('combobox', { name: 'Фрейм презентации' });
  await expect(launch(page)).toHaveCount(0);

  const objects = [
    {
      id: 'first',
      type: 'frame',
      x: 300,
      y: 210,
      width: 480,
      height: 300,
      text: 'План',
      zIndex: 1,
      color: '#ffe7a0',
    },
    {
      id: 'second',
      type: 'frame',
      x: 2400,
      y: -300,
      width: 1200,
      height: 220,
      text: 'Обсуждение',
      zIndex: 2,
      color: '#bfdbfe',
    },
    {
      id: 'third',
      type: 'frame',
      x: -1500,
      y: 1800,
      width: 260,
      height: 800,
      text: 'Итоги',
      zIndex: 3,
      color: '#bbf7d0',
    },
    {
      id: 'sticky',
      type: 'sticky',
      x: 340,
      y: 250,
      width: 140,
      height: 120,
      text: 'Цель встречи',
      zIndex: 4,
      color: '#ffffff',
    },
    {
      id: 'wide-sticky',
      type: 'sticky',
      x: 2490,
      y: -260,
      width: 280,
      height: 140,
      text: 'Вопросы команды',
      zIndex: 5,
      color: '#ffffff',
    },
    {
      id: 'tall-sticky',
      type: 'sticky',
      x: -1470,
      y: 1840,
      width: 190,
      height: 160,
      text: 'Следующие шаги',
      zIndex: 6,
      color: '#ffffff',
    },
  ];
  await page.getByLabel('Импорт файла доски').setInputFiles({
    name: 'presentation.amartu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects })),
  });
  await expect(page.getByText('Добавлено объектов — 6.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  await expectSaved(page);
  const original = await exportObjects(page);
  await page.getByRole('button', { name: 'Увеличить масштаб' }).click();
  await page.getByRole('button', { name: 'Миникарта', exact: true }).click();
  const outline = page.locator('.minimap-viewport');
  const originalView = await outline.getAttribute('style');
  await expect(page.getByTitle('Сбросить масштаб')).toHaveText('120%');
  await launch(page).click();
  await expect(picker(page).locator('option:checked')).toHaveText('1. План');
  await expect(dialog(page).getByRole('button', { name: 'Предыдущий фрейм' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Стикер', exact: true })).toBeHidden();
  await dialog(page).getByRole('button', { name: 'Следующий фрейм' }).click();
  await expect(picker(page).locator('option:checked')).toHaveText('2. Обсуждение');
  const mask = dialog(page).locator('.presentation-mask');
  const wide = await mask.boundingBox();
  expect(wide.width / wide.height).toBeCloseTo(1200 / 220, 2);
  await dialog(page).getByRole('button', { name: 'Следующий фрейм' }).press('End');
  await expect(picker(page).locator('option:checked')).toHaveText('3. Итоги');
  await expect(dialog(page).getByRole('button', { name: 'Следующий фрейм' })).toBeDisabled();
  await dialog(page).getByRole('button', { name: 'Завершить презентацию' }).press('Home');
  await expect(picker(page).locator('option:checked')).toHaveText('1. План');
  await dialog(page).getByRole('button', { name: 'Завершить презентацию' }).press('ArrowRight');
  await expect(picker(page).locator('option:checked')).toHaveText('2. Обсуждение');
  await page.screenshot({ path: testInfo.outputPath('frame-presentation-desktop.png') });
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(launch(page)).toBeFocused();
  await expect(page.getByTitle('Сбросить масштаб')).toHaveText('120%');
  await expect(outline).toHaveAttribute('style', originalView);
  expect(await exportObjects(page)).toEqual(original);

  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  try {
    const reader = await context.newPage();
    const email = `presentation-reader-${suffix}@example.test`;
    await register(reader, app, email, 'Читатель');
    const boardId = new URL(boardUrl).searchParams.get('board');
    const { board } = await (
      await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}`)
    ).json();
    const response = await page.request.post(
      `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
      {
        headers: { origin: app.origin },
        data: { email, role: 'viewer' },
      },
    );
    expect(response.ok()).toBeTruthy();
    await reader.goto(boardUrl);
    await expect(reader.getByRole('status').getByText('Просмотр')).toBeVisible();
    await launch(reader).click();
    await picker(reader).selectOption({ label: '3. Итоги' });
    const fit = async () => {
      const box = await dialog(reader).locator('.presentation-mask').boundingBox();
      return (
        box &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= 360 &&
        box.y + box.height <= reader.viewportSize().height - 80
      );
    };
    await expect.poll(fit).toBeTruthy();
    await reader.screenshot({ path: testInfo.outputPath('frame-presentation-mobile.png') });
    await reader.setViewportSize({ width: 360, height: 580 });
    await expect.poll(fit).toBeTruthy();
    await reader.keyboard.press('Delete');
    await reader.keyboard.press('KeyN');
    await dialog(reader).getByRole('button', { name: 'Завершить презентацию' }).click();
    await expect(dialog(reader)).toHaveCount(0);
    expect(await exportObjects(reader)).toEqual(original);
    await launch(reader).click();
    await page.keyboard.press('Delete');
    await expect(dialog(reader).getByText('На доске больше нет фреймов.')).toBeVisible();
    await reader.keyboard.press('Escape');
    await expect(dialog(reader)).toHaveCount(0);
    await page.getByTitle('Отменить (Ctrl+Z)').click();
    expect(await exportObjects(page)).toEqual(original);
  } finally {
    await context.close();
  }
});

test('navigate the board minimap with zoom, keyboard and a reader tap', async ({
  page,
  browser,
  browserName,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `minimap-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Обзор большой доски');
  const boardUrl = page.url();
  const toggle = (tab) => tab.getByRole('button', { name: 'Миникарта', exact: true });
  const region = (tab) => tab.getByRole('region', { name: 'Миникарта доски' });
  const navigation = (tab) => region(tab).getByRole('button', { name: 'Навигация по миникарте' });
  const outline = (tab) => region(tab).locator('.minimap-viewport');
  const outlineStyle = (tab) => outline(tab).getAttribute('style');
  await toggle(page).click();
  await expect(outline(page)).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Будущий помощник' })).toBeHidden();
  await navigation(page).press('Escape');
  await expect(region(page)).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Будущий помощник' })).toBeVisible();
  await expect(toggle(page)).toBeFocused();

  await importExportFixture(page, [
    {
      id: 'far-document',
      type: 'document',
      x: 3500,
      y: 1560,
      width: 400,
      height: 236,
      color: '#35e789',
      document: { title: 'Дальний документ', blocks: [] },
    },
  ]);
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  await expectSaved(page);
  const original = await exportObjects(page);
  await toggle(page).click();
  await page.screenshot({ path: testInfo.outputPath('minimap-desktop.png') });
  const before = await outlineStyle(page);
  await page.getByRole('button', { name: 'Увеличить масштаб' }).click();
  await expect.poll(() => outlineStyle(page)).not.toBe(before);
  const zoomed = await outlineStyle(page);
  await navigation(page).press('ArrowRight');
  await expect.poll(() => outlineStyle(page)).not.toBe(zoomed);
  const shifted = await outlineStyle(page);
  await page.mouse.move(780, 360);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(960, 395, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(() => outlineStyle(page)).not.toBe(shifted);
  await expect(page.getByTitle('Сбросить масштаб')).toHaveText('120%');
  expect(await exportObjects(page)).toEqual(original);

  const mobile = { width: 360, height: 740 };
  const touch = browserName === 'chromium';
  const context = await browser.newContext({ viewport: mobile, hasTouch: touch });
  try {
    const reader = await context.newPage();
    const email = `minimap-reader-${suffix}@example.test`;
    await register(reader, app, email, 'Читатель');
    const boardId = new URL(boardUrl).searchParams.get('board');
    const { board } = await (
      await page.request.get(`${app.config.apiUrl}/api/boards/${boardId}`)
    ).json();
    const response = await page.request.post(
      `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`,
      {
        headers: { origin: app.origin },
        data: { email, role: 'viewer' },
      },
    );
    expect(response.ok()).toBeTruthy();
    await reader.goto(boardUrl);
    await expect(reader.getByRole('status').getByText('Просмотр')).toBeVisible();
    await expect(toggle(reader)).toBeInViewport({ ratio: 1 });
    if (touch) await toggle(reader).tap();
    else await toggle(reader).click();
    await expect(region(reader)).toBeInViewport({ ratio: 1 });

    const findDocument = () =>
      region(reader)
        .locator('canvas')
        .evaluate((canvas) => {
          const { width, height } = canvas;
          const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
          let count = 0;
          let x = 0;
          let y = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (
              Math.abs(data[i] - 53) > 3 ||
              Math.abs(data[i + 1] - 231) > 3 ||
              Math.abs(data[i + 2] - 137) > 3 ||
              data[i + 3] < 90
            )
              continue;
            count++;
            x += (i / 4) % width;
            y += Math.floor(i / 4 / width);
          }
          return count ? { x: (x / count + 0.5) / width, y: (y / count + 0.5) / height } : null;
        });
    await expect.poll(findDocument).not.toBeNull();
    const target = await findDocument();
    const map = await navigation(reader).boundingBox();
    await reader.screenshot({ path: testInfo.outputPath('minimap-mobile.png') });
    const startingView = await outlineStyle(reader);
    const point = { x: target.x * map.width, y: target.y * map.height };
    if (touch) await navigation(reader).tap({ position: point });
    else await navigation(reader).click({ position: point });
    await expect.poll(() => outlineStyle(reader)).not.toBe(startingView);
    await expect(reader.getByTitle('Сбросить масштаб')).toHaveText('100%');
    await toggle(reader).click();
    await reader.mouse.click(mobile.width / 2, mobile.height / 2);
    const document = reader.getByRole('dialog', { name: 'Дальний документ' });
    await expect(document).toBeVisible();
    await expect(document.getByRole('button', { name: 'Добавить блок' })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('use a mind map template, share edits and retain its branches in snapshots and JSON', async ({
  page,
  browser,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `mindmap-owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Совместная карта идей');
  const boardUrl = page.url();
  const boardPath = `/api/boards/${new URL(boardUrl).searchParams.get('board')}`;
  const readBoard = (path) =>
    page.evaluate(async (url) => {
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    }, `${app.config.apiUrl}${boardPath}${path}`);

  const templates = page.getByRole('dialog', { name: 'Библиотека шаблонов' });
  async function openMindMap() {
    await page.getByRole('button', { name: 'Шаблоны', exact: true }).click();
    await templates.getByRole('button', { name: 'Карта идей', exact: true }).click();
  }
  await openMindMap();
  const preview = templates.getByRole('region', { name: 'Предпросмотр карты идей' });
  await expect(preview.getByRole('status')).toHaveText('Узлов видно — 7');
  await preview.getByRole('button', { name: 'Свернуть пример' }).click();
  await expect(preview.getByRole('status')).toHaveText('Узлов видно — 1');
  await preview.getByRole('button', { name: 'Раскрыть пример' }).click();
  await templates.getByRole('radio', { name: 'Пустой' }).check();
  await templates.getByRole('button', { name: 'Добавить на доску' }).click();
  expect((await exportObjects(page))[0].mindMapNodes).toEqual([
    expect.objectContaining({ id: 'root', text: 'Центральная идея' }),
  ]);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  await openMindMap();
  await templates.getByRole('radio', { name: 'С примером' }).check();
  await templates.getByRole('button', { name: 'Добавить на доску' }).click();
  await expectSaved(page);
  const [map] = await exportObjects(page);
  expect(map.mindMapNodes).toHaveLength(7);

  const { board } = await readBoard('');
  const peerContext = await browser.newContext();
  try {
    const peer = await peerContext.newPage();
    const email = `mindmap-peer-${suffix}@example.test`;
    await register(peer, app, email, 'Коллега');
    const setRole = async (role) => {
      const status = await page.evaluate(
        async ({ url, email, role }) => {
          const response = await fetch(url, {
            credentials: 'include',
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, role }),
          });
          return response.status;
        },
        { url: `${app.config.apiUrl}/api/workspaces/${board.workspaceId}/members`, email, role },
      );
      expect(status).toBe(200);
    };
    await setRole('editor');
    await peer.goto(boardUrl);
    await expectSaved(peer);
    await peer.mouse.click(map.x + 55, map.y + 20);
    const ownerControls = page.getByRole('region', { name: 'Редактирование карты идей' });
    const peerControls = peer.getByRole('region', { name: 'Редактирование карты идей' });
    const ownerTitle = ownerControls.getByRole('textbox', { name: 'Текст ветви' });
    const peerTitle = peerControls.getByRole('textbox', { name: 'Текст ветви' });
    await expect(peerTitle).toHaveValue('Запуск новой функции');
    await ownerTitle.fill('План запуска');
    await Promise.all([
      ownerTitle.press('Enter'),
      peerControls.getByRole('combobox', { name: 'Стиль узла' }).selectOption('box'),
    ]);
    await expect(peerTitle).toHaveValue('План запуска');
    await expect(ownerControls.getByRole('combobox', { name: 'Стиль узла' })).toHaveValue('box');
    await ownerControls.getByRole('button', { name: 'Свернуть ветвь' }).click();
    await expect(
      peerControls.getByRole('combobox', { name: 'Ветвь карты' }).getByRole('option'),
    ).toHaveCount(1);
    await expectSaved(page);
    expect((await readBoard('/cover')).objects[0].mindMapNodes).toHaveLength(1);

    await page.getByRole('button', { name: 'История', exact: true }).click();
    const history = page.getByRole('dialog', { name: 'Снимки холста' });
    await history.getByLabel('Название снимка').fill('Карта с ветвями');
    await history.getByRole('button', { name: 'Создать снимок' }).click();
    await expect(history.getByText('Карта с ветвями', { exact: true })).toBeVisible();
    const { snapshots } = await readBoard('/snapshots');
    const snapshot = await readBoard(`/snapshots/${snapshots[0].id}`);
    expect(snapshot.objects[0].mindMapNodes).toHaveLength(7);
    await history.getByRole('button', { name: 'Закрыть историю' }).click();
    await ownerTitle.fill('Изменение после снимка');
    await ownerTitle.press('Enter');
    await expect(peerTitle).toHaveValue('Изменение после снимка');
    await page.getByRole('button', { name: 'История', exact: true }).click();
    page.once('dialog', (dialog) => void dialog.accept());
    await history.getByRole('button', { name: 'Восстановить' }).click();
    await expect(history).toHaveCount(0);
    await expect(peerTitle).toHaveValue('План запуска');

    await setRole('viewer');
    await expect(peer.getByRole('status').getByText('Просмотр')).toBeVisible();
    await expect(peerControls).toHaveCount(0);
    const [exported] = await exportObjects(page);
    expect(exported.mindMapNodes).toEqual(snapshot.objects[0].mindMapNodes);
    await page.getByLabel('Импорт файла доски').setInputFiles({
      name: 'mind-map.amartu.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects: [exported] })),
    });
    await expectSaved(page);
    await expect.poll(async () => (await exportObjects(peer)).length).toBe(2);
    const [original, copy] = await exportObjects(page);
    expect(copy.id).not.toBe(original.id);
    expect(copy.mindMapNodes).toEqual(original.mindMapNodes);
  } finally {
    await peerContext.close();
  }
});

test('board dialogs contain keyboard focus and return it on Escape', async ({ page, app }) => {
  await page.setViewportSize({ width: 580, height: 640 });
  const suffix = randomUUID();
  await register(page, app, `owner-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Доска для клавиатуры');
  for (const theme of ['graphite', 'pearl']) {
    await page.evaluate((theme) => localStorage.setItem('amartu-theme', theme), theme);
    await page.reload();
    await expectSaved(page);
    for (const [trigger, title] of [
      ['История', 'Снимки холста'],
      ['Шаблоны', 'Библиотека шаблонов'],
      ['Оформление', 'Ваше настроение. Ваша Amartu.'],
    ]) {
      const button = page.getByRole('button', { name: trigger, exact: true });
      await button.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      await expect(dialog.locator(':focus')).toHaveCount(1);
      await page.keyboard.press('Tab');
      await expect(dialog.locator(':focus')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(button).toBeFocused();
    }
  }
});

test('rename a board from its header and reopen it from the workspace', async ({ page, app }) => {
  await page.setViewportSize({ width: 430, height: 760 });
  const suffix = randomUUID();
  const originalTitle = 'Черновик';
  const newTitle = 'План команды на следующую рабочую неделю';
  await register(page, app, `rename-${suffix}@example.test`, 'Редактор проекта');
  await createBoard(page, suffix, originalTitle);
  const boardUrl = page.url();
  const rename = page.getByRole('button', { name: /Переименовать доску «/ });
  await rename.click();
  const dialog = page.getByRole('dialog', { name: 'Переименовать доску' });
  const input = dialog.getByRole('textbox', { name: 'Название доски' });
  const save = dialog.getByRole('button', { name: 'Сохранить' });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(originalTitle);
  await input.fill('   ');
  await expect(save).toBeDisabled();
  await input.fill('Отменённая правка');
  await page.keyboard.press('Escape');
  await expect(rename).toBeFocused();
  await expect(rename).toHaveText(originalTitle);

  await rename.click();
  await input.fill(`  ${newTitle}  `);
  await input.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(rename).toBeFocused();
  await expect(rename).toHaveText(newTitle);
  expect(page.url()).toBe(boardUrl);

  await page.getByRole('link', { name: 'Выйти из доски к списку досок' }).click();
  await page.getByRole('link', { name: new RegExp(newTitle) }).click();
  await expect(rename).toHaveText(newTitle);
  expect(page.url()).toBe(boardUrl);
});

function coverHasColor(cover, rgb) {
  return cover
    .locator('canvas')
    .last()
    .evaluate((canvas, color) => {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 255 && color.every((value, channel) => data[i + channel] === value))
          return true;
      }
      return false;
    }, rgb);
}

test('workspace cards render saved canvas contents and reflect board edits', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  const title = 'Доска с обложкой';
  await register(page, app, `cover-${suffix}@example.test`, 'Автор доски');
  await createBoard(page, suffix, title);
  const card = page.getByRole('link', { name: new RegExp(title) });
  const cover = card.locator('.board-thumbnail');
  async function backToCover() {
    const response = page.waitForResponse((response) => response.url().endsWith('/cover'));
    await page.getByRole('link', { name: 'Выйти из доски к списку досок' }).click();
    await card.scrollIntoViewIfNeeded();
    return response;
  }
  const blank = await backToCover();
  expect(await blank.json()).toEqual({ objects: [] });
  await expect(cover.locator('canvas')).toHaveCount(0);
  await card.click();
  await expectSaved(page);
  await page.keyboard.press('KeyN');
  await page.mouse.click(320, 350);
  await chooseShape(page, 'Круг');
  await page.mouse.click(550, 380);
  await expectSaved(page);

  const loaded = await backToCover();
  expect((await loaded.json()).objects.map((object) => object.type)).toEqual(['sticky', 'circle']);
  await expect.poll(() => coverHasColor(cover, [254, 240, 138])).toBe(true);
  await expect.poll(() => coverHasColor(cover, [191, 219, 254])).toBe(true);
  const desktop = await cover.boundingBox();
  await page.setViewportSize({ width: 450, height: 800 });
  await expect.poll(async () => (await cover.boundingBox()).height).toBe(120);
  expect(desktop.height).toBeGreaterThan(120);
  await expect.poll(() => coverHasColor(cover, [191, 219, 254])).toBe(true);
  await page.setViewportSize({ width: 1280, height: 860 });

  await card.click();
  await expectSaved(page);
  await page.mouse.click(350, 381);
  await page.keyboard.press('Delete');
  await expectSaved(page);
  const updated = await backToCover();
  expect((await updated.json()).objects.map((object) => object.type)).toEqual(['circle']);
  await expect.poll(() => coverHasColor(cover, [191, 219, 254])).toBe(true);
  expect(await coverHasColor(cover, [254, 240, 138])).toBe(false);
});

test('favorite boards from their cards and find them with the workspace filter', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 430, height: 800 });
  const suffix = randomUUID();
  const featured = 'План команды';
  const regular = 'Общие заметки';
  await register(page, app, `favorite-${suffix}@example.test`, 'Автор доски');
  await createBoard(page, suffix, featured);
  const back = page.getByRole('link', { name: 'Выйти из доски к списку досок' });
  await back.click();
  await page.getByRole('button', { name: 'Новая доска', exact: true }).click();
  await page.getByRole('textbox', { name: 'Название новой доски' }).fill(regular);
  await page.getByRole('button', { name: 'Создать доску', exact: true }).click();
  await expectSaved(page);
  await back.click();
  const dashboardUrl = page.url();
  const firstCard = page.getByRole('link', { name: new RegExp(featured) });
  const secondCard = page.getByRole('link', { name: new RegExp(regular) });
  const star = page.getByRole('button', { name: `Избранное: ${featured}` });
  const filter = page.getByRole('button', { name: 'Избранное', exact: true });
  const search = page.getByRole('textbox', { name: 'Найти доску' });
  await expect(firstCard).toBeVisible();
  await expect(secondCard).toBeVisible();
  await expect(star).toHaveAttribute('aria-pressed', 'false');

  await page.route('**/favorite', (route) => route.abort(), { times: 1 });
  await star.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await expect(star).toHaveAttribute('aria-disabled', 'false');
  await star.press('Space');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  expect(page.url()).toBe(dashboardUrl);

  await filter.click();
  await expect(firstCard).toBeVisible();
  await expect(secondCard).toHaveCount(0);
  await search.fill('заметки');
  await expect(page.getByRole('heading', { name: 'Такой доски пока нет' })).toBeVisible();
  await search.fill('команды');
  await expect(firstCard).toBeVisible();

  await page.evaluate(() => localStorage.setItem('amartu-theme', 'pearl'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'pearl');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(secondCard).toBeVisible();
  await filter.click();
  await star.press('Enter');
  await expect(page.getByRole('heading', { name: 'В избранном пока пусто' })).toBeVisible();
  await expect(filter).toBeFocused();
  await page.getByRole('button', { name: 'Показать все доски' }).click();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await expect(secondCard).toBeVisible();
  await page.reload();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
});

test('recent boards follow personal opening order, including direct links', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 430, height: 800 });
  const suffix = randomUUID();
  const first = 'План запуска';
  const second = 'Материалы занятия';
  const unopened = 'Доска без открытий';
  await register(page, app, `recent-${suffix}@example.test`, 'Автор доски');
  await createBoard(page, suffix, first);
  const directLink = page.url();
  const back = page.getByRole('link', { name: 'Выйти из доски к списку досок' });
  await back.click();
  const workspaceId = new URL(page.url()).searchParams.get('workspace');
  await page.getByRole('button', { name: 'Новая доска', exact: true }).click();
  await page.getByRole('textbox', { name: 'Название новой доски' }).fill(second);
  await page.getByRole('button', { name: 'Создать доску', exact: true }).click();
  await expectSaved(page);
  await back.click();

  const response = await page.request.post(`${app.config.apiUrl}/api/boards`, {
    data: { workspaceId, title: unopened },
  });
  expect(response.status()).toBe(201);
  await page.reload();
  const titles = page.locator('.board-card h3');
  await expect(titles).toHaveText([unopened, second, first]);
  const recent = page.getByRole('button', { name: 'Недавние', exact: true });
  await recent.press('Space');
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await expect(titles).toHaveText([second, first]);
  await expect(page.locator('.board-card p').first()).toHaveText(/^Открыто /);
  await page.getByRole('textbox', { name: 'Найти доску' }).fill('запуска');
  await expect(titles).toHaveText([first]);

  await page.goto(directLink);
  await expectSaved(page);
  await back.click();
  await recent.click();
  await expect(titles).toHaveText([first, second]);
  await page.getByRole('button', { name: 'Избранное', exact: true }).click();
  await expect(recent).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: 'В избранном пока пусто' })).toBeVisible();
});

test('create and reopen a board when the API lacks the open route', async ({ page, app }) => {
  const suffix = randomUUID();
  await register(page, app, `compat-${suffix}@example.test`, 'Автор');
  await page.route('**/api/boards/*/open', (route) =>
    route.fulfill({
      status: 404,
      headers: {
        'access-control-allow-origin': app.origin,
        'access-control-allow-credentials': 'true',
      },
      json: { error: 'Route not found.' },
    }),
  );
  await createBoard(page, suffix, 'Совместимый запуск');
  await page.reload();
  await expectSaved(page);
  await expect(page.getByTitle('Совместимый запуск', { exact: true })).toBeVisible();
});

test('manage boards from the context menu on cards and inside the editor', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `archive-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'До переименования');
  const boardUrl = page.url();
  const back = page.getByRole('link', { name: 'Выйти из доски к списку досок' });
  const menu = page.getByRole('menu', { name: 'Действия с доской' });
  const openMenu = async (target) => {
    await target.click({ button: 'right' });
    await expect(menu).toBeVisible();
  };
  await page.keyboard.press('KeyN');
  await page.mouse.click(320, 350);
  await expectSaved(page);
  await back.click();
  await openMenu(page.getByRole('link', { name: /До переименования/ }));
  await menu.getByRole('menuitem', { name: 'Переименовать' }).press('Enter');
  const name = page.getByRole('textbox', { name: 'Название доски' });
  await name.fill('Рабочий план');
  await name.press('Enter');
  const card = page.getByRole('link', { name: /Рабочий план/ });
  await expect(card).toBeVisible();
  await openMenu(card);
  await menu.getByRole('menuitem', { name: 'Удалить доску' }).click();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(card).toBeVisible();
  await card.click();
  await expectSaved(page);
  await openMenu(page.getByTitle('Рабочий план', { exact: true }));
  await menu.getByRole('menuitem', { name: 'Удалить доску' }).click();
  await page.getByRole('button', { name: 'Удалить в архив' }).click();
  await expect(page.getByRole('heading', { name: 'Место для первой идеи' })).toBeVisible();

  await page.goto(boardUrl);
  await expect(page.getByRole('heading', { name: 'Не удалось открыть доску' })).toBeVisible();
  await page.getByRole('link', { name: 'Войти или выбрать доску' }).click();
  const archive = page.getByRole('button', { name: 'Архив', exact: true });
  await archive.click();
  await page.getByRole('button', { name: /Действия с доской «Рабочий план»/ }).click();
  await menu.getByRole('menuitem', { name: 'Восстановить доску' }).click();
  await page.getByRole('button', { name: 'Восстановить', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Архив пока пуст' })).toBeVisible();
  await archive.click();
  await card.click();
  await expectSaved(page);
  expect(page.url()).toBe(boardUrl);
  expect((await exportObjects(page))[0]).toMatchObject({ type: 'sticky', x: 320, y: 350 });
  await openMenu(page.getByTitle('Рабочий план', { exact: true }));
  await menu.getByRole('menuitem', { name: 'Удалить доску' }).click();
  await page.getByRole('button', { name: 'Удалить в архив' }).click();
  await archive.click();
  await page.getByRole('button', { name: /Действия с доской «Рабочий план»/ }).click();
  await menu.getByRole('menuitem', { name: 'Удалить навсегда' }).click();
  const permanent = page.getByRole('dialog', { name: 'Удалить доску навсегда?' });
  const confirm = permanent.getByRole('button', { name: 'Удалить навсегда', exact: true });
  await expect(confirm).toBeDisabled();
  await permanent.getByRole('textbox').fill('УДАЛИТЬ');
  await confirm.click();
  await expect(page.getByRole('heading', { name: 'Архив пока пуст' })).toBeVisible();
});

test('scrollbar colors follow the selected theme', async ({ page, app }) => {
  await page.addInitScript((config) => (window.__AMARTU_CONFIG__ = config), app.config);
  await page.goto(app.origin);
  const root = page.locator('html');
  const colors = () => root.evaluate((element) => getComputedStyle(element).scrollbarColor);
  const graphite = await colors();
  await page.getByRole('button', { name: 'Оформление', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Жемчуг', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'pearl');
  expect(graphite).not.toBe('auto');
  expect(await colors()).not.toBe(graphite);
});

test('preview templates, insert real objects and choose a tool from its example', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 575, height: 730 });
  const suffix = randomUUID();
  await register(page, app, `library-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Доска с шаблонами');
  const trigger = page.getByRole('button', { name: 'Шаблоны', exact: true });
  const modal = page.getByRole('dialog', { name: /Библиотека (шаблонов|инструментов)/ });
  await trigger.click();
  const retro = modal.getByRole('button', { name: 'Ретроспектива', exact: true });
  await expect(retro.locator('canvas')).toBeVisible();
  await expect.poll(() => coverHasColor(retro, [187, 247, 208])).toBe(true);
  await retro.click();
  await expect(modal.getByRole('heading', { name: 'Ретроспектива', exact: true })).toBeFocused();
  await expect
    .poll(() => coverHasColor(modal.locator('.board-library-detail'), [187, 247, 208]))
    .toBe(true);
  await modal.getByRole('button', { name: 'Все шаблоны' }).click();
  await expect(retro).toBeFocused();
  await page.keyboard.press('Escape');
  expect(await exportObjects(page)).toEqual([]);
  await trigger.click();

  await retro.click();
  await modal.getByRole('button', { name: 'Добавить на доску' }).click();
  await expect(modal).toHaveCount(0);
  const objects = await exportObjects(page);
  expect(objects.filter((object) => object.type === 'frame').map((object) => object.text)).toEqual([
    'Что получилось',
    'Что мешало',
    'Что попробуем',
  ]);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect(await exportObjects(page)).toEqual([]);

  await trigger.click();
  await modal.getByRole('button', { name: 'Инструменты', exact: true }).click();
  await modal.getByRole('button', { name: 'Треугольник', exact: true }).click();
  await expect(modal.getByRole('heading', { name: 'Треугольник', exact: true })).toBeFocused();
  await modal.getByRole('button', { name: 'Выбрать инструмент' }).click();
  await expect(modal).toHaveCount(0);
  await page.mouse.click(260, 300);
  expect(await exportObjects(page)).toEqual([expect.objectContaining({ type: 'triangle' })]);
});

test('search the catalog and insert every illustrated template as editable objects', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `catalog-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Каталог шаблонов');
  const trigger = page.getByRole('button', { name: 'Шаблоны', exact: true });
  const modal = page.getByRole('dialog', { name: 'Библиотека шаблонов' });
  await trigger.click();
  const search = modal.getByRole('searchbox', { name: 'Поиск по библиотеке' });
  await search.fill('mind map');
  await expect(modal.getByRole('button', { name: 'Карта идей', exact: true })).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Канбан-доска', exact: true })).toHaveCount(0);
  await search.fill('несуществующий шаблон');
  await expect(modal.getByRole('status')).toHaveText('По этому запросу ничего не найдено.');
  await search.clear();
  await modal.getByRole('button', { name: 'Задачи', exact: true }).click();
  await expect(modal.getByRole('button', { name: 'Чек-лист', exact: true })).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Карта идей', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  const templates = [
    ['Карта идей', 'Запуск новой функции'],
    ['Канбан-доска', 'Канбан-доска'],
    ['SWOT-анализ', 'Возможности'],
    ['Ретроспектива', 'Что получилось'],
    ['Карта пути клиента', 'Первый результат'],
    ['Цели и результаты', 'Цель периода'],
    ['План занятия', 'Практика'],
    ['Чек-лист', 'Сообщить команде'],
    ['План на неделю', 'Понедельник'],
    ['План действий', 'Ответственный'],
    ['План проекта', 'Риски'],
    ['Матрица Эйзенхауэра', 'Сделать · срочно и важно'],
    ['Диаграмма Ганта', 'Неделя 1'],
    ['Дорожная карта', 'Сейчас'],
    ['Блок-схема процесса', 'Готово?'],
    ['Повестка встречи', 'Решения'],
    ['Мозговой штурм', 'Как мы можем решить задачу?'],
    ['Планирование спринта', 'Цель спринта'],
  ];
  for (const [name, label] of templates) {
    await test.step(name, async () => {
      await trigger.click();
      await modal.getByRole('button', { name, exact: true }).click();
      await modal.getByRole('button', { name: 'Добавить на доску' }).click();
      const objects = await exportObjects(page);
      expect(objects.some((object) => object.text === label)).toBe(true);
      const ids = new Set(objects.map((object) => object.id));
      for (const object of objects.filter((object) => object.type === 'arrow')) {
        expect(ids.has(object.startObjectId)).toBe(true);
        expect(ids.has(object.endObjectId)).toBe(true);
      }
      await page.getByTitle('Отменить (Ctrl+Z)').click();
      expect(await exportObjects(page)).toEqual([]);
    });
  }
});

test('operate a kanban template with drag, limits, undo and JSON', async ({
  page,
  browser,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `kanban-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Доска для задач');
  const boardUrl = page.url();
  const boardId = new URL(boardUrl).searchParams.get('board');
  const library = page.getByRole('dialog', { name: 'Библиотека шаблонов' });
  async function insert(example) {
    await page.getByRole('button', { name: 'Шаблоны', exact: true }).click();
    await library.getByRole('button', { name: 'Канбан-доска', exact: true }).click();
    await library.getByRole('radio', { name: example ? 'С примером' : 'Пустой' }).check();
    await library.getByRole('button', { name: 'Добавить на доску' }).click();
  }
  await insert(false);
  const [empty] = await exportObjects(page);
  expect(empty.kanban.columns).toHaveLength(3);
  expect(empty.kanban.cards).toHaveLength(0);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  await insert(true);
  await page.getByRole('button', { name: 'Открыть Канбан' }).click();
  const dialog = page.getByRole('dialog', { name: 'Канбан', exact: true });
  const column = (name) => dialog.getByRole('region', { name: `Колонка ${name}`, exact: true });
  await dialog.getByRole('button', { name: 'Колонка', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Новая колонка' }).fill('Перепроверка');
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const review = column('Перепроверка');
  await review.getByRole('button', { name: 'Настроить колонку Перепроверка' }).click();
  await review.getByRole('spinbutton', { name: 'Лимит задач' }).fill('1');
  await review.getByRole('button', { name: 'Сохранить', exact: true }).click();

  const task = column('В планах').getByRole('button', {
    name: 'Подготовить материалы',
    exact: true,
  });
  await task.dragTo(review, { targetPosition: { x: 200, y: 9 } });
  await expect(
    review.getByRole('button', { name: 'Подготовить материалы', exact: true }),
  ).toBeVisible();
  await review.getByRole('button', { name: 'Добавить карточку' }).click();
  await review.getByRole('textbox', { name: 'Новая карточка' }).fill('Сверить отчёт');
  await review.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(review.getByText('Лимит превышен')).toBeVisible();
  await dialog.getByRole('button', { name: 'Отменить действие Канбана' }).click();
  await expect(review.getByText('Лимит превышен')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Повторить действие Канбана' }).click();
  await expect(review.getByText('Лимит превышен')).toBeVisible();

  await review.getByRole('button', { name: 'Сверить отчёт' }).press('Enter');
  await review.getByRole('button', { name: 'Карточку выше' }).press('Enter');
  const title = review.getByRole('textbox', { name: 'Название карточки' });
  await title.fill('Сверить итоговый отчёт');
  await title.press('Enter');
  await expect(review.getByRole('listitem').first()).toHaveText('Сверить итоговый отчёт');
  await review.getByRole('button', { name: 'Сверить итоговый отчёт' }).press('Enter');
  await review.getByRole('combobox', { name: 'Статус карточки' }).selectOption({ label: 'Готово' });
  await expect(
    column('Готово').getByRole('button', { name: 'Сверить итоговый отчёт' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Закрыть Канбан' }).click();
  await expectSaved(page);
  const [stored] = await exportObjects(page);
  expect(stored.kanban.cards).toContainEqual(
    expect.objectContaining({ title: 'Сверить итоговый отчёт', columnId: 'status-2' }),
  );
  await page.reload();
  await expectSaved(page);
  expect(await exportObjects(page)).toEqual([stored]);

  const peerContext = await browser.newContext();
  try {
    const peer = await peerContext.newPage();
    const email = `kanban-view-${suffix}@example.test`;
    await register(peer, app, email, 'Коллега');
    const grantStatus = await page.evaluate(
      async ({ apiUrl, boardId, email }) => {
        const response = await fetch(`${apiUrl}/api/boards/${boardId}`, { credentials: 'include' });
        const { board } = await response.json();
        const grant = await fetch(`${apiUrl}/api/workspaces/${board.workspaceId}/members`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, role: 'viewer' }),
        });
        return grant.status;
      },
      { apiUrl: app.config.apiUrl, boardId, email },
    );
    expect(grantStatus).toBe(200);
    await peer.goto(boardUrl);
    await expect(peer.getByRole('status').getByText('Просмотр')).toBeVisible();
    const view = peer.getByRole('dialog', { name: 'Канбан' });
    // The read-only status can arrive before the Kanban object is drawn.
    await expect
      .poll(async () => {
        if (!(await view.isVisible())) await peer.mouse.click(stored.x + 40, stored.y + 25);
        return view.isVisible();
      })
      .toBe(true);
    await expect(view.getByRole('listitem').getByText('Сверить итоговый отчёт')).toBeVisible();
    await expect(view.getByRole('button', { name: 'Добавить карточку' })).toHaveCount(0);
    await view.getByRole('button', { name: 'Закрыть Канбан' }).click();
    expect(await exportObjects(peer)).toEqual([stored]);
  } finally {
    await peerContext.close();
  }

  const history = page.getByRole('dialog', { name: 'Снимки холста' });
  const openHistory = page.getByRole('button', { name: 'История', exact: true });
  await openHistory.click();
  await history.getByLabel('Название снимка').fill('Первоначальный Канбан');
  await history.getByRole('button', { name: 'Создать снимок' }).click();
  await expect(history.getByText('Первоначальный Канбан', { exact: true })).toBeVisible();
  await history.getByRole('button', { name: 'Закрыть историю' }).click();

  await page.getByLabel('Импорт файла доски').setInputFiles({
    name: 'kanban.amartu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects: [stored] })),
  });
  await expectSaved(page);
  const [original, copied] = await exportObjects(page);
  expect(copied.id).not.toBe(original.id);
  expect(copied.kanban).toEqual(original.kanban);

  await openHistory.click();
  page.once('dialog', (message) => void message.accept());
  await history.getByRole('button', { name: 'Восстановить', exact: true }).click();
  await expect(history).toHaveCount(0);
  await expectSaved(page);
  expect(await exportObjects(page)).toEqual([stored]);
});

test('edit and check a blank checklist and persist pinned tools', async ({ page, app }) => {
  const suffix = randomUUID();
  await register(page, app, `checklist-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Проверка каталога');
  await page.getByRole('button', { name: 'Шаблоны', exact: true }).click();
  const templates = page.getByRole('dialog', { name: 'Библиотека шаблонов' });
  await templates.getByRole('button', { name: 'Чек-лист', exact: true }).click();
  await templates.getByRole('radio', { name: 'Пустой' }).check();
  await templates.getByRole('button', { name: 'Добавить на доску' }).click();
  const tasks = (await exportObjects(page)).filter((object) => object.type === 'checkbox');
  expect(tasks).toHaveLength(4);
  expect(tasks.every((task) => task.text === '' && task.checked === false)).toBe(true);
  const [first] = tasks;
  await editText(page, first.x + 60, first.y + 21, 'Проверить материалы');
  await page.mouse.click(first.x + 20, first.y + 21);
  expect((await exportObjects(page)).find((object) => object.id === first.id)).toMatchObject({
    text: 'Проверить материалы',
    checked: true,
  });
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect((await exportObjects(page)).find((object) => object.id === first.id).checked).toBe(false);
  await page.getByTitle('Повторить (Ctrl+Shift+Z)').click();

  const openTools = page.getByRole('button', { name: 'Библиотека инструментов', exact: true });
  const tools = page.getByRole('dialog', { name: 'Библиотека инструментов' });
  await openTools.click();
  await tools
    .getByRole('group', { name: 'Категории' })
    .getByRole('button', { name: 'Рисование', exact: true })
    .click();
  await tools.getByRole('button', { name: 'Маркер', exact: true }).click();
  await tools.getByRole('button', { name: 'Закрепить' }).click();
  await expect(tools.getByRole('button', { name: 'Закрепить' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await tools.getByRole('button', { name: 'Выбрать инструмент' }).click();
  await page.mouse.move(880, 325);
  await page.mouse.down();
  await page.mouse.move(980, 365, { steps: 6 });
  await page.mouse.up();
  expect(await exportObjects(page)).toContainEqual(
    expect.objectContaining({ type: 'pen', strokeWidth: 18, opacity: 0.38 }),
  );
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  expect((await exportObjects(page)).find((object) => object.id === first.id).checked).toBe(true);
  await openTools.click();
  await tools.getByRole('button', { name: 'Закреплённые', exact: true }).click();
  await expect(tools.getByRole('button', { name: 'Маркер', exact: true })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Ромб', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await chooseShape(page, 'Ромб');
  await page.mouse.move(920, 470);
  await page.mouse.down();
  await page.mouse.move(1060, 550, { steps: 6 });
  await page.mouse.up();
  expect(await exportObjects(page)).toContainEqual(
    expect.objectContaining({ type: 'diamond', width: 140, height: 80 }),
  );

  const original = await exportObjects(page);
  await page.getByRole('button', { name: 'Шаблоны', exact: true }).click();
  await templates.getByRole('searchbox').fill('gantt');
  await templates.getByRole('button', { name: 'Диаграмма Ганта', exact: true }).click();
  await templates.getByRole('button', { name: 'Добавить на доску' }).click();
  const chart = (await exportObjects(page)).find((object) => object.text === 'Диаграмма Ганта');
  expect(chart.x).toBeGreaterThan(Math.max(...original.map((object) => object.x + object.width)));
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect(await exportObjects(page)).toEqual(original);
});

test('group, move, reorder and copy objects while preserving group identity', async ({
  page,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `groups-${suffix}@example.test`, 'Владелец');
  await createBoard(page, suffix, 'Группы объектов');
  const input = page.getByLabel('Импорт файла доски');
  const shape = (id, x, y, zIndex, color) => ({
    id,
    type: 'rect',
    text: id,
    x,
    y,
    width: 100,
    height: 80,
    zIndex,
    color,
  });
  const load = async (objects) => {
    await input.setInputFiles({
      name: 'groups.amartu.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects })),
    });
    await expect(
      page.getByText(`Добавлено объектов — ${objects.length}.`, { exact: false }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
    await expectSaved(page);
  };
  await load([
    shape('A', 250, 270, 1, '#eab308'),
    shape('B', 470, 270, 2, '#16a34a'),
    shape('C', 310, 300, 3, '#dc2626'),
  ]);
  await page.mouse.click(270, 290);
  await page.keyboard.down('Shift');
  await page.mouse.click(510, 305);
  await page.keyboard.up('Shift');
  const panel = page.getByRole('dialog', { name: 'Группы и слои' });
  const action = (name) => panel.getByRole('button', { name, exact: true });
  const open = async () => {
    await page.getByRole('button', { name: /Действия с доской/ }).click();
    await page.getByRole('menuitem', { name: 'Группы и слои' }).click();
  };
  const close = () => action('Закрыть группы и слои').click();
  await open();
  await action('Сгруппировать').click();
  await expect(panel.getByText('Выбрано объектов — 2 в одной группе.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('object-arrangement.png') });
  await action('На передний план').click();
  await expect(panel.getByRole('status')).toHaveText('Порядок слоёв обновлён.');
  await close();
  await expectSaved(page);
  const inLayerOrder = (objects) => [...objects].sort((a, b) => a.zIndex - b.zIndex);
  const ordered = inLayerOrder(await exportObjects(page));
  expect(ordered.map((item) => item.text)).toEqual(['C', 'A', 'B']);
  const group = ordered[1].groupId;
  expect(group).toBeTruthy();
  expect(ordered[2].groupId).toBe(group);
  await page.mouse.click(330, 320);
  await open();
  await expect(panel.getByText('Выбрано объектов — 2 в одной группе.')).toBeVisible();
  await close();
  await page.mouse.move(510, 305);
  await page.mouse.down();
  await page.mouse.move(565, 345, { steps: 5 });
  await page.mouse.up();
  await expectSaved(page);
  const moved = inLayerOrder(await exportObjects(page));
  expect(moved[1]).toMatchObject({ x: 305, y: 310, groupId: group });
  expect(moved[2]).toMatchObject({ x: 525, y: 310, groupId: group });
  expect(moved[0]).toMatchObject({ x: 310, y: 300 });
  await page.keyboard.press('Control+KeyC');
  await page.keyboard.press('Control+KeyV');
  await expectSaved(page);
  const copied = inLayerOrder(await exportObjects(page));
  expect(copied).toHaveLength(5);
  expect(copied[3].groupId).toBeTruthy();
  expect(copied[3].groupId).not.toBe(group);
  expect(copied[4].groupId).toBe(copied[3].groupId);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  expect(inLayerOrder(await exportObjects(page))).toEqual(moved);
  await load(moved);
  const imported = (await exportObjects(page)).filter(
    (item) => !moved.some((original) => original.id === item.id),
  );
  expect(imported[1].groupId).toBeTruthy();
  expect(imported[1].groupId).not.toBe(group);
  expect(imported[2].groupId).toBe(imported[1].groupId);
  await page.mouse.click(800, 470);
  await page.mouse.click(560, 340, { button: 'right' });
  await page.getByRole('button', { name: 'Группы и слои', exact: true }).click();
  await expect(panel.getByText('Выбрано объектов — 2 в одной группе.')).toBeVisible();
  await action('Разгруппировать').click();
  await close();
  await expectSaved(page);
  expect((await exportObjects(page)).filter((item) => item.groupId)).toHaveLength(2);
});

test('align selected objects from both canvas menus and undo in one step', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `align-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Доска для выравнивания');
  await chooseShape(page, 'Прямоугольник');
  await page.mouse.click(320, 310);
  await page.mouse.click(540, 450);
  const original = await exportObjects(page);
  await page.keyboard.press('KeyV');
  await page.mouse.click(350, 339);
  await page.keyboard.down('Shift');
  await page.mouse.click(565, 477);
  await page.keyboard.up('Shift');
  const alignment = page.getByRole('group', { name: 'Выравнивание объектов' });
  await alignment.getByRole('button', { name: 'По левому краю', exact: true }).press('Enter');
  expect((await exportObjects(page)).map(({ x, y }) => [x, y])).toEqual([
    [320, 310],
    [320, 450],
  ]);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect(await exportObjects(page)).toEqual(original);
  await page.mouse.click(350, 339, { button: 'right' });
  await expect(alignment).toHaveCount(0);
  await page.getByText('Выровнять', { exact: true }).click();
  await page.getByRole('button', { name: 'По верхнему краю', exact: true }).click();
  expect((await exportObjects(page)).map(({ x, y }) => [x, y])).toEqual([
    [320, 310],
    [540, 310],
  ]);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect(await exportObjects(page)).toEqual(original);
});

test('align a group with structured objects and format its shapes as one selection', async ({
  page,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `group-align-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Выравнивание групп');
  const groupId = randomUUID();
  const lockedGroup = randomUUID();
  const rect = (id, x, y, groupId, extra = {}) => ({
    id,
    x,
    y,
    width: 110,
    height: 70,
    zIndex: 1,
    type: 'rect',
    color: '#dc2626',
    text: id,
    groupId,
    ...extra,
  });
  const objects = [
    rect('A', 260, 330, groupId, { type: 'sticky', color: '#eab308' }),
    rect('B', 470, 430, groupId, { isTransparent: true }),
    rect('C', 750, 230, undefined, {
      type: 'kanban',
      kanban: {
        columns: [{ id: 'todo', title: 'К выполнению', order: 0, limit: null }],
        cards: [],
      },
    }),
    rect('D', 280, 650, lockedGroup),
    rect('E', 500, 650, lockedGroup, { isLocked: true }),
    rect('Карта', 1000, 430, undefined, {
      type: 'mindmap',
      mindMapNodes: [
        { id: 'root', parentId: null, order: 0, text: 'Центр', style: 'round', collapsed: false },
      ],
    }),
    rect('Связь', 360, 360, undefined, {
      type: 'arrow',
      points: [0, 0, 350, -100],
      startObjectId: 'A',
      endObjectId: 'C',
    }),
  ];
  await page.getByLabel('Импорт файла доски').setInputFiles({
    name: 'group-alignment.amartu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'amartu', version: 1, objects })),
  });
  await expect(page.getByText('Добавлено объектов — 7.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  await expectSaved(page);
  const original = await exportObjects(page);
  const item = (items, text) => items.find((object) => object.text === text);
  const align = page.getByRole('group', { name: 'Выравнивание объектов' });
  const selection = page.getByRole('group', { name: 'Действия с выделением' });
  const fill = selection.getByRole('button', { name: 'Цвет заливки выделения' });
  const undo = page.getByTitle('Отменить (Ctrl+Z)');

  await page.mouse.click(290, 365);
  await expect(align).toHaveCount(0);
  await selection.getByRole('button', { name: 'Группы и слои' }).click();
  await expect(page.getByText('Выбрано объектов — 2 в одной группе.')).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть группы и слои' }).click();
  await fill.click();
  await page.screenshot({ path: testInfo.outputPath('selection-fill.png') });
  await selection.getByRole('button', { name: 'Цвет заливки #bfdbfe' }).click();
  const filled = await exportObjects(page);
  for (const name of ['A', 'B']) {
    expect(item(filled, name)).toEqual({
      ...item(original, name),
      color: '#bfdbfe',
      isTransparent: false,
    });
  }
  expect(item(filled, 'C')).toEqual(item(original, 'C'));
  await undo.click();
  expect(await exportObjects(page)).toEqual(original);

  await page.keyboard.down('Shift');
  await page.mouse.click(795, 255);
  await page.keyboard.up('Shift');
  await expect(fill).toHaveCount(0);
  await align.getByRole('button', { name: 'По верхнему краю' }).click();
  await expectSaved(page);
  const aligned = await exportObjects(page);
  expect(item(aligned, 'A')).toEqual({ ...item(original, 'A'), y: 230 });
  expect(item(aligned, 'B')).toEqual({ ...item(original, 'B'), y: 330 });
  expect(item(aligned, 'C')).toEqual(item(original, 'C'));
  expect(item(aligned, 'Связь')).toMatchObject({
    startObjectId: item(aligned, 'A').id,
    endObjectId: item(aligned, 'C').id,
  });
  await undo.click();
  expect(await exportObjects(page)).toEqual(original);

  await page.mouse.click(290, 365);
  await page.keyboard.down('Shift');
  await page.mouse.click(1050, 450);
  await page.keyboard.up('Shift');
  await align.getByRole('button', { name: 'По левому краю' }).click();
  const map = (items) => items.find((object) => object.type === 'mindmap');
  expect(map(await exportObjects(page))).toEqual({ ...map(original), x: 260 });
  await undo.click();
  expect(await exportObjects(page)).toEqual(original);

  await page.mouse.click(310, 680);
  await expect(selection).toBeVisible();
  await expect(fill).toHaveCount(0);
  await page.keyboard.down('Shift');
  await page.mouse.click(795, 255);
  await page.keyboard.up('Shift');
  await expect(align).toHaveCount(0);
  expect(await exportObjects(page)).toEqual(original);
});

test('move mind-map handles with the canvas drag and keep independent branch directions', async ({
  page,
  app,
}, testInfo) => {
  const suffix = randomUUID();
  await register(page, app, `map-directions-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Направления ветвей');
  await page.getByRole('button', { name: 'Карта идей', exact: true }).click();
  await page.mouse.click(320, 260);
  const handle = (direction) => page.getByRole('button', { name: `Добавить ветвь ${direction}` });
  const right = handle('справа');
  const before = await right.boundingBox();
  await page.mouse.move(350, 280);
  await page.mouse.down();
  await page.mouse.move(414, 320, { steps: 5 });
  const moved = { x: before.x + 64, y: before.y + 40 };
  await expect.poll(() => right.boundingBox()).toMatchObject(moved);
  await page.mouse.up();
  await expectSaved(page);
  await expect.poll(() => right.boundingBox()).toMatchObject(moved);

  const branches = page.getByRole('combobox', { name: 'Ветвь карты' });
  const direction = page.getByRole('combobox', { name: 'Направление ветви' });
  await handle('слева').click();
  await expect(direction).toHaveValue('left');
  await direction.selectOption('down');
  await expect(direction).toHaveValue('down');
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  await expect(direction).toHaveValue('left');
  await page.getByTitle('Повторить (Ctrl+Shift+Z)').click();
  await expect(direction).toHaveValue('down');
  for (const side of ['слева', 'справа', 'сверху']) {
    await branches.selectOption('root');
    await handle(side).click();
  }
  await branches.selectOption('root');
  await page.screenshot({ path: testInfo.outputPath('four-sided-mind-map.png') });
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
  const [map] = await exportObjects(page);
  expect(map).toMatchObject({ x: 384, y: 300 });
  expect(
    map.mindMapNodes
      .filter(({ parentId }) => parentId === 'root')
      .map(({ direction }) => direction)
      .sort(),
  ).toEqual(['down', 'left', 'right', 'up']);
});

async function touchInput(page) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return (type, ...points) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([id, x, y]) => ({ id, x, y })),
    });
}

test.describe('touch canvas', () => {
  test.use({ hasTouch: true, viewport: { width: 820, height: 760 } });

  test('touch taps, edits and moves objects, pans and zooms without drawing during a pinch', async ({
    page,
    app,
  }) => {
    const suffix = randomUUID();
    await register(page, app, `touch-${suffix}@example.test`, 'Сенсорный экран');
    await createBoard(page, suffix, 'Сенсорная доска');
    const touch = await touchInput(page);
    async function tap(x, y) {
      await touch('touchStart', [0, x, y]);
      await touch('touchEnd');
    }
    const tool = (name) => page.getByRole('button', { name, exact: true });
    const zoom = page.getByTitle('Сбросить масштаб', { exact: true });
    await tool('Стикер').tap();
    await tap(340, 320);
    await tap(560, 320);
    await tool('Выделение').tap();
    await tap(370, 350);
    await tap(370, 350);
    const editor = page.getByRole('textbox');
    await expect(editor).toBeFocused();
    await editor.fill('Правка касанием');
    await editor.press('Enter');
    await touch('touchStart', [0, 370, 350]);
    await touch('touchMove', [0, 420, 390]);
    await touch('touchEnd');
    expect((await exportObjects(page))[0]).toMatchObject({
      x: 390,
      y: 360,
      text: 'Правка касанием',
    });

    await touch('touchStart', [0, 220, 520]);
    await touch('touchMove', [0, 265, 550]);
    await touch('touchEnd');
    await tap(470, 415);
    await expect(page.getByRole('button', { name: 'По центру' })).toBeVisible();
    await zoom.click();

    for (const name of ['Стикер', 'Рисование']) {
      await tool(name).tap();
      await touch('touchStart', [0, 350, 515]);
      await touch('touchMove', [0, 390, 525]);
      await touch('touchStart', [0, 390, 525], [1, 590, 525]);
      await touch('touchMove', [0, 330, 565], [1, 650, 565]);
      await expect(zoom).toHaveText('160%');
      await touch('touchEnd', [0, 330, 565]);
      await touch('touchMove', [0, 305, 575]);
      await touch('touchEnd');
      expect(await exportObjects(page)).toHaveLength(2);
      await zoom.click();
    }

    await tool('Стрелка').tap();
    await touch('touchStart', [0, 460, 405]);
    await touch('touchMove', [0, 620, 363]);
    await touch('touchEnd');
    const [first, second, arrow] = await exportObjects(page);
    expect(arrow).toMatchObject({
      type: 'arrow',
      startObjectId: first.id,
      endObjectId: second.id,
    });

    await tool('Выделение').tap();
    await tap(600, 350);
    await touch('touchStart', [0, 711, 471]);
    await touch('touchMove', [0, 750, 510]);
    await touch('touchEnd');
    const resized = (await exportObjects(page)).find((object) => object.id === second.id);
    expect(resized.width).toBeGreaterThan(second.width);
    expect(resized.height).toBeGreaterThan(second.height);

    const x = Math.round(resized.x + resized.width);
    const y = Math.round(resized.y + resized.height);
    await touch('touchStart', [0, x, y]);
    await touch('touchMove', [0, x + 15, y + 15]);
    await touch('touchStart', [0, x + 15, y + 15], [1, x - 150, y - 40]);
    await touch('touchMove', [0, x + 29, y + 29], [1, x - 175, y - 50]);
    await touch('touchEnd');
    expect((await exportObjects(page)).find((object) => object.id === second.id)).toEqual(resized);
  });
});

test('stylus draws one stroke and discards cancelled pointer gestures', async ({ page, app }) => {
  const suffix = randomUUID();
  await register(page, app, `pen-${suffix}@example.test`, 'Стилус');
  await createBoard(page, suffix, 'Доска для стилуса');
  const session = await page.context().newCDPSession(page);
  const pen = (type, x, y, pressure = 0.5) =>
    session.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      pointerType: 'pen',
      button: type === 'mouseMoved' ? 'none' : 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      force: pressure,
    });
  await page.getByRole('button', { name: 'Рисование', exact: true }).click();
  await pen('mousePressed', 350, 370);
  await pen('mouseMoved', 380, 390, 0.8);
  await pen('mouseReleased', 440, 420, 0);
  const [stroke] = await exportObjects(page);
  expect(stroke).toMatchObject({ type: 'pen', x: 350, y: 370, points: [0, 0, 30, 20, 90, 50] });

  const touch = await touchInput(page);
  await touch('touchStart', [0, 530, 470]);
  await touch('touchMove', [0, 580, 500]);
  await touch('touchCancel');
  expect(await exportObjects(page)).toEqual([stroke]);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect(await exportObjects(page)).toEqual([]);

  await page.keyboard.press('KeyN');
  await pen('mousePressed', 350, 370);
  await pen('mouseReleased', 350, 370, 0);
  await expect
    .poll(() => coverHasColor(page.locator('.konvajs-content'), [254, 240, 138]))
    .toBe(true);
  await page.keyboard.press('KeyV');
  await pen('mousePressed', 380, 400);
  await pen('mouseMoved', 420, 445);
  await pen('mouseReleased', 440, 450, 0);
  expect(await exportObjects(page)).toEqual([
    expect.objectContaining({ type: 'sticky', x: 410, y: 420 }),
  ]);
});

test('tool shortcuts select tools by physical key and respect text fields and dialogs', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `keys-${suffix}@example.test`, 'Клавиатура');
  await createBoard(page, suffix, 'Горячие клавиши');
  const tool = (name) => page.getByRole('button', { name, exact: true });

  for (const [key, name] of [
    ['N', 'Стикер'],
    ['T', 'Текст'],
    ['A', 'Стрелка'],
    ['P', 'Рисование'],
    ['F', 'Фрейм'],
    ['V', 'Выделение'],
  ]) {
    await page.keyboard.press(`Key${key}`);
    await expect(tool(name)).toHaveAttribute('aria-pressed', 'true');
    await expect(tool(name)).toHaveAttribute('aria-keyshortcuts', key);
  }
  await page.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ы', code: 'KeyS' })),
  );
  const shapes = page.getByRole('region', { name: 'Выбор фигуры' });
  await expect(tool('Фигуры')).toHaveAttribute('aria-keyshortcuts', 'S');
  await expect(tool('Фигуры')).toHaveAttribute('aria-expanded', 'true');
  await expect(tool('Выделение')).toHaveAttribute('aria-pressed', 'true');
  await expect(shapes.getByRole('button', { name: 'Прямоугольник' })).toBeFocused();
  await expect(shapes.getByRole('button', { name: 'Круг' })).not.toHaveAttribute(
    'aria-keyshortcuts',
  );
  await page.keyboard.press('Escape');
  await expect(shapes).toHaveCount(0);
  await expect(tool('Фигуры')).toBeFocused();
  await page.keyboard.press('KeyS');
  await page.keyboard.press('Tab');
  await expect(shapes.getByRole('button', { name: 'Круг' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tool('Фигуры')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(320, 330);
  await chooseShape(page, 'Треугольник');
  await page.mouse.click(510, 330);
  await page.keyboard.press('KeyT');
  await expect(tool('Текст')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(720, 330);
  await expectSaved(page);
  await page.keyboard.press('KeyV');
  await expect(tool('Выделение')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.dblclick(740, 350);
  const editor = page.getByRole('textbox');
  await expect(editor).toBeFocused();
  await editor.fill('Текст');
  await page.keyboard.press('KeyP');
  await expect(editor).toHaveValue('Текстp');
  await expect(tool('Выделение')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(930, 500);
  await expect(editor).toHaveCount(0);

  await page.keyboard.press('Control+KeyP');
  await expect(tool('Выделение')).toHaveAttribute('aria-pressed', 'true');
  await tool('Шаблоны').click();
  await page.keyboard.press('KeyN');
  await page.keyboard.press('Escape');
  await expect(tool('Выделение')).toHaveAttribute('aria-pressed', 'true');
  expect(await exportObjects(page)).toEqual([
    expect.objectContaining({ type: 'circle' }),
    expect.objectContaining({ type: 'triangle' }),
    expect.objectContaining({ type: 'text', text: 'Текстp' }),
  ]);
});

test('remap and disable shortcuts and use the existing JSON transfer actions', async ({
  page,
  app,
}) => {
  const suffix = randomUUID();
  await register(page, app, `keyboard-${suffix}@example.test`, 'Клавиатура');
  await createBoard(page, suffix, 'Настройки клавиш');
  const settings = page.getByRole('button', { name: 'Горячие клавиши', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Горячие клавиши' });
  const sticky = page.getByRole('button', { name: 'Стикер', exact: true });

  await settings.click();
  const stickyBinding = dialog.getByLabel('Стикер', { exact: true });
  await expect(stickyBinding.locator('option[value="V"]')).toBeDisabled();
  await stickyBinding.selectOption('B');
  await dialog.getByLabel('Фрейм', { exact: true }).selectOption('');
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(settings).toBeFocused();
  await page.reload();
  await expectSaved(page);
  await expect(sticky).toHaveAttribute('aria-keyshortcuts', 'B');
  await expect(page.getByRole('button', { name: 'Фрейм', exact: true })).not.toHaveAttribute(
    'aria-keyshortcuts',
  );
  await page.keyboard.press('KeyN');
  await page.keyboard.press('KeyF');
  await expect(page.getByRole('button', { name: 'Выделение', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('KeyB');
  await expect(sticky).toHaveAttribute('aria-pressed', 'true');

  const importButton = page.getByRole('button', { name: 'Добавить объекты из JSON' });
  await expect(importButton).toHaveAttribute('aria-keyshortcuts', 'I');
  const [file] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5000 }),
    importButton.press('KeyI'),
  ]);
  await file.setFiles({
    name: 'keyboard.amartu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'amartu',
        version: 1,
        objects: [
          {
            id: 'note',
            type: 'sticky',
            color: '#fef08a',
            x: 350,
            y: 340,
            width: 150,
            height: 100,
            zIndex: 1,
            text: 'Импорт с клавиатуры',
          },
        ],
      }),
    ),
  });
  await expect(page.getByText('Добавлено объектов — 1.', { exact: false })).toBeVisible();
  expect(await exportObjects(page, true)).toEqual([
    expect.objectContaining({ text: 'Импорт с клавиатуры' }),
  ]);

  await settings.click();
  await dialog.getByLabel('Буквенные клавиши на доске').uncheck();
  await expect(stickyBinding).toBeDisabled();
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(sticky).not.toHaveAttribute('aria-keyshortcuts');
  await page.keyboard.press('KeyV');
  await expect(sticky).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'я', code: 'KeyZ', ctrlKey: true, cancelable: true }),
    ),
  );
  expect(await exportObjects(page)).toEqual([]);
  await page.keyboard.press('Control+Shift+KeyZ');
  expect(await exportObjects(page)).toHaveLength(1);

  await settings.click();
  await dialog.getByRole('button', { name: 'Сбросить настройки' }).click();
  await expect(stickyBinding).toHaveValue('N');
  await page.keyboard.press('Escape');
  await expect(sticky).toHaveAttribute('aria-keyshortcuts', 'N');

  await page.setViewportSize({ width: 360, height: 740 });
  await expect(page.getByRole('button', { name: 'Поиск по доске' })).toBeInViewport({ ratio: 1 });
  await expect(settings).toBeInViewport({ ratio: 1 });
  await settings.click();
  await expect(dialog.getByRole('button', { name: 'Готово' })).toBeVisible();
});
