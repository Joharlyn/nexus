const { defineConfig } = require('@playwright/test');
if (process.env.NEXUS_E2E_ACTIVE !== '1') throw new Error('Use pnpm run test:e2e (isolated runner).');
module.exports = defineConfig({
  testDir: './e2e', testMatch: '**/*.spec.cjs', workers: 1, fullyParallel: false,
  retries: 0, forbidOnly: true, timeout: 90000, expect: { timeout: 15000 },
  reporter: 'list', outputDir: 'test-results/nexus-e2e',
  use: { browserName: 'chromium', baseURL: 'http://localhost:3000',
    viewport: { width: 1920, height: 1200 }, reducedMotion: 'reduce',
    actionTimeout: 15000, navigationTimeout: 20000,
    trace: 'off', video: 'off', screenshot: 'off' },
});
