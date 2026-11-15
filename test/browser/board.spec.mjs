import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from './fixture.mjs';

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
  await expect(page.getByTitle(title, { exact: true })).toBeVisible();
  await expectSaved(page);
}

function expectSaved(page) {
  return expect(page.getByRole('status').getByText('Сохранено на сервере')).toBeVisible();
}

async function exportObjects(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт доски в JSON' }).click();
  const path = await (await pending).path();
  const { objects } = JSON.parse(await readFile(path, 'utf8'));
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
  return objects;
}

async function editText(page, x, y, text) {
  await page.mouse.dblclick(x, y);
  const editor = page.getByRole('textbox');
  await editor.fill(text);
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
}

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
  await page.keyboard.press('KeyO');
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
    ['Карта идей', 'Центральная идея'],
    ['Канбан-доска', 'В работе'],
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

  await page.keyboard.press('KeyD');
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

test('align selected objects from the canvas menu and undo in one step', async ({ page, app }) => {
  const suffix = randomUUID();
  await register(page, app, `align-${suffix}@example.test`, 'Автор');
  await createBoard(page, suffix, 'Доска для выравнивания');
  await page.keyboard.press('KeyR');
  await page.mouse.click(320, 310);
  await page.mouse.click(540, 450);
  const original = await exportObjects(page);
  await page.keyboard.press('KeyV');
  await page.mouse.click(350, 339);
  await page.keyboard.down('Shift');
  await page.mouse.click(565, 477);
  await page.keyboard.up('Shift');
  await page.mouse.click(350, 339, { button: 'right' });
  await page.getByText('Выровнять', { exact: true }).click();
  await page.getByRole('button', { name: 'По верхнему краю', exact: true }).click();
  expect((await exportObjects(page)).map(({ x, y }) => [x, y])).toEqual([
    [320, 310],
    [540, 310],
  ]);
  await page.getByTitle('Отменить (Ctrl+Z)').click();
  expect(await exportObjects(page)).toEqual(original);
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
    ['R', 'Фигуры'],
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
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'щ', code: 'KeyO' })),
  );
  await page.mouse.click(320, 330);
  await page.keyboard.press('KeyG');
  await page.mouse.click(510, 330);
  await page.keyboard.press('KeyT');
  await page.mouse.click(720, 330);
  await page.keyboard.press('KeyV');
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
