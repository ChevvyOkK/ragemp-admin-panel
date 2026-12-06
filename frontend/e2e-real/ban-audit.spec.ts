import { expect, test } from '@playwright/test';

const LOGIN = process.env.E2E_ADMIN_LOGIN ?? 'e2eadmin';
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? '';

test('login, search, ban and see the ban in the audit log on the real backend', async ({
  page,
}) => {
  test.skip(!PASSWORD, 'E2E_ADMIN_PASSWORD must match the seeded admin account');

  // The production build ships a strict CSP: any violation or script error fails the scenario.
  const problems: string[] = [];
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    // The deliberate wrong-password 401 also logs a console error, so only CSP reports are matched.
    if (msg.type() === 'error' && /content security policy|refused to/i.test(msg.text())) {
      problems.push(`csp: ${msg.text()}`);
    }
  });

  await page.goto('/players');
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('Логин').fill(LOGIN);
  await page.getByLabel('Пароль').fill('definitely-wrong-password');
  await page.getByRole('button', { name: /войти/i }).click();
  await expect(page.getByText('Invalid credentials')).toBeVisible();

  await page.getByLabel('Пароль').fill(PASSWORD);
  await page.getByRole('button', { name: /войти/i }).click();
  await expect(page.getByRole('heading', { name: 'Экономика сервера' })).toBeVisible();

  await page.getByRole('link', { name: 'Игроки' }).click();
  await page.getByPlaceholder('Логин, имя или ID...').fill('Zed');
  await page.getByRole('button', { name: 'Найти' }).click();
  await expect(page.getByRole('cell', { name: 'e2e_victim' })).toBeVisible();

  await page.getByRole('link', { name: /Карточка/ }).click();
  await expect(page.getByRole('heading', { name: /Zed Ketchum/ })).toBeVisible();
  await expect(page.getByText('Активных наказаний нет')).toBeVisible();

  const reason = `real-e2e-${Date.now()}`;
  await page.getByPlaceholder(/Причина/).fill(reason);
  await page.getByRole('button', { name: /^Ban 24h/ }).click();
  // "отправлено" means the command was stored in admin_outbox with a configured broker.
  await expect(page.getByText(/Бан #\d+ выдан \(RabbitMQ: отправлено\)/)).toBeVisible();
  await expect(page.getByTestId('active-ban')).toContainText(reason);

  await page.getByRole('link', { name: 'Аудит' }).click();
  const row = page.getByRole('row').filter({ hasText: reason });
  await expect(row).toContainText(LOGIN);
  await expect(row).toContainText('ban');
  await expect(row).toContainText('e2e_victim');

  expect(problems).toEqual([]);
});
