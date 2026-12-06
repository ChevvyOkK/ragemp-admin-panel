import { defineConfig, devices } from '@playwright/test';

// Unlike playwright.config.ts nothing is mocked: this starts the real NestJS API (MariaDB + RabbitMQ from the
// environment) and serves the production Vue build, with its CSP, through `vite preview`.
// CI provides the services and seeds the data; see the `e2e-real` job in .github/workflows/ci.yml.
export default defineConfig({
  testDir: './e2e-real',
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 860 } },
    },
  ],
  webServer: [
    {
      command: 'npx tsx src/main.ts',
      cwd: '../backend',
      url: 'http://127.0.0.1:4000/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npm run build && npm run preview -- --host 127.0.0.1 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
