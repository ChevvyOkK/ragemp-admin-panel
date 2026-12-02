import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mockApi } from './mock-api';

// Screenshots for the README are written only on request: `npm run e2e:screenshots`.
const SHOTS_DIR = fileURLToPath(new URL('../../docs/screenshots', import.meta.url));
async function shot(page: Page, name: string) {
  if (!process.env.E2E_SCREENSHOTS) return;
  mkdirSync(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: resolve(SHOTS_DIR, name + '.png') });
}

test('login, search a player, open the card and issue a ban', async ({ page }) => {
  const state = await mockApi(page);

  await page.goto('/players');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Вход администратора' })).toBeVisible();

  await page.getByLabel('Логин').fill('chief');
  await page.getByLabel('Пароль').fill('wrong-password');
  await page.getByRole('button', { name: /войти/i }).click();
  await expect(page.getByText('Invalid credentials')).toBeVisible();
  await shot(page, '01-login');

  await page.getByLabel('Пароль').fill('correct-horse');
  await page.getByRole('button', { name: /войти/i }).click();
  await expect(page.getByRole('heading', { name: 'Экономика сервера' })).toBeVisible();
  await expect(page.getByText('Carlos Reyes').first()).toBeVisible();
  await shot(page, '02-economy');

  await page.getByRole('link', { name: 'Игроки' }).click();
  await page.getByPlaceholder('Логин, имя или ID...').fill('Carlos');
  await page.getByRole('button', { name: 'Найти' }).click();
  await expect(page.getByRole('cell', { name: 'vagos_kid' })).toBeVisible();
  expect(state.searches).toContain('Carlos');
  await shot(page, '03-player-search');

  await page.getByRole('link', { name: /Карточка/ }).click();
  await expect(page).toHaveURL(/\/players\/31$/);
  await expect(page.getByRole('heading', { name: /Carlos Reyes/ })).toBeVisible();
  await expect(page.getByText('Управление и санкции')).toBeVisible();
  await shot(page, '04-player-card');

  await expect(page.getByText('Активных наказаний нет')).toBeVisible();
  await page.getByPlaceholder(/Причина/).fill('Использование читов');
  await page.getByRole('button', { name: /^Ban 24h/ }).click();

  await expect(page.getByText(/Бан #5 выдан \(RabbitMQ: отправлено\)/)).toBeVisible();
  expect(state.bans).toEqual([{ hours: 24, reason: 'Использование читов' }]);
  await expect(page.getByTestId('active-ban')).toContainText('Использование читов');
  await shot(page, '05-ban-issued');
});

test('a ban request rejected by the API is shown to the admin', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/players/31/ban', (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Requires admin level 2' }),
    }),
  );
  await page.goto('/login');
  await page.getByLabel('Логин').fill('chief');
  await page.getByLabel('Пароль').fill('correct-horse');
  await page.getByRole('button', { name: /войти/i }).click();
  await page.goto('/players/31');
  await page.getByRole('button', { name: /^Ban 24h/ }).click();
  await expect(page.getByText('Requires admin level 2')).toBeVisible();
});
