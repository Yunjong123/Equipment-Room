import { defineConfig, devices } from '@playwright/test';

const webPort = Number(process.env.E2E_WEB_PORT || '5173');
const apiPort = Number(process.env.E2E_API_PORT || '3001');
const appOrigin = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: { baseURL: appOrigin, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: `http://127.0.0.1:${apiPort}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NODE_ENV: 'development',
      DEMO_MODE: 'true',
      ALLOW_SIGNUP: 'true',
      DATA_DIR: process.env.E2E_DATA_DIR || '.data/e2e',
      DATABASE_URL: '',
      APP_ORIGIN: appOrigin,
      WEB_PORT: String(webPort),
      PORT: String(apiPort),
    },
  },
});
