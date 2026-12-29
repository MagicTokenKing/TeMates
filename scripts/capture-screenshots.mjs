// Captures the README screenshots from a running TeMates build using the
// local demo dataset. Demo meetings are flagged isSample and contain simulated
// content only.
//
// Usage:
//   npm run build
//   node scripts/seed-demo.mjs .electron-test-data/demo
//   node scripts/capture-screenshots.mjs

import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';

const root = process.cwd();
const dataDir = path.join(root, '.electron-test-data', 'demo');
if (!fs.existsSync(path.join(dataDir, 'meetings.json'))) {
  console.error('Demo data not found. Run: node scripts/seed-demo.mjs .electron-test-data/demo');
  process.exit(1);
}
const outDir = path.join(root, 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const executablePath =
  process.platform === 'win32'
    ? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
    : path.join(root, 'node_modules', 'electron', 'dist', 'electron');

const app = await electron.launch({
  executablePath,
  args: ['.'],
  cwd: root,
  env: { ...process.env, TEMATES_DATA_DIR: dataDir, TEMATES_KEEP_SAMPLES: '1' },
  timeout: 60_000
});

try {
  const page = await app.firstWindow({ timeout: 40_000 });
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 300));
  });
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  await page.waitForTimeout(1600);

  const go = async (hash) => {
    await page.evaluate((value) => {
      window.location.hash = value;
    }, hash);
    await page.waitForTimeout(900);
  };
  const shot = async (name) => {
    await page.waitForTimeout(450);
    const file = path.join(outDir, `${name}.png`);
    await page.screenshot({ path: file });
    console.log(`captured docs/screenshots/${name}.png`);
  };

  await shot('home');

  await go('#/meetings/mtg_sample_mooring');
  await shot('meeting-detail');
  await page.getByRole('tab', { name: /全文转写/ }).click();
  await shot('transcript');

  await go('#/settings');
  await shot('settings');
  await page.evaluate(() => {
    document.getElementById('teams')?.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(700);
  await shot('settings-teams');

  await go('#/record');
  // Tick the consent box so the primary action renders in its enabled state.
  await page.locator('.consent-check').click();
  await shot('studio');

  if (errors.length > 0) {
    console.error('Console errors during capture:', errors.slice(0, 5));
    process.exitCode = 1;
  } else {
    console.log('Screenshots captured with no console errors.');
  }
} finally {
  await app.close().catch(() => undefined);
}
