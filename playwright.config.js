import { defineConfig } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_PORT ?? 4177);
const origin = `http://127.0.0.1:${port}`;
const path = '/dice-roll-simulator/';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 75_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: `${origin}${path}`,
    browserName: 'chromium',
    viewport: { width: 1024, height: 768 },
    trace: 'retain-on-failure',
    launchOptions: {
      // GitHub-hosted Linux runners render the WebGL scene in software.
      args: process.platform === 'linux'
        ? ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
        : [],
    },
  },
  webServer: {
    command: `npm exec -- vite preview --base=${path} --host 127.0.0.1 --port ${port} --strictPort`,
    url: `${origin}${path}`,
  },
});
