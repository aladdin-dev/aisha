import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const previewDir = path.join(root, '..', 'preview');
fs.mkdirSync(previewDir, { recursive: true });
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const angle = process.env.CAPTURE_ANGLE || 'd3d11';
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean);
const chromePath = chromeCandidates.find((p) => fs.existsSync(p));
if (!chromePath) throw new Error('Chrome не найден. Установите CHROME_PATH.');
const glArgs =
  angle === 'swiftshader'
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl']
    : ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl'];
const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: glArgs,
});

async function waitReady(page) {
  await page.waitForFunction(() => window.__SNOW_GLOBE__?.getState?.().ready === true, null, { timeout: 30000 });
  await page.waitForTimeout(1700);
}

/* --------------------------------- desktop -------------------------------- */
const desktop = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  locale: 'ru-RU',
});
const page = await desktop.newPage();
await page.goto(url, { waitUntil: 'load' });
await waitReady(page);
await page.screenshot({ path: path.join(previewDir, 'desktop.png') });

// Панель настроек снега: понятные ползунки и пояснения.
await page.click('#settings-btn');
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(previewDir, 'settings.png') });
await page.click('#settings-close');
await page.waitForTimeout(250);

// Приближаемся к домику колесом мыши, как это сделает пользователь.
await page.mouse.move(722, 498);
await page.mouse.wheel(0, -260);
await page.waitForTimeout(140);
await page.mouse.wheel(0, -260);
await page.waitForTimeout(750);
await page.screenshot({ path: path.join(previewDir, 'detail.png') });

// Поворот: сброс и взгляд с другой стороны.
await page.evaluate(() => {
  const api = window.__SNOW_GLOBE__;
  api.reset();
  api.setYaw(1.02);
  api.controller._hideHint();
});
await page.waitForTimeout(550);
await page.screenshot({ path: path.join(previewDir, 'rotated.png') });

// Встряхивание: ловим фазу, когда снег уже поднялся, а шар наклонился.
await page.evaluate(() => window.__SNOW_GLOBE__.reset());
await page.waitForTimeout(350);
await page.click('#shake-btn');
await page.waitForTimeout(315);
await page.screenshot({ path: path.join(previewDir, 'shake.png') });
await page.waitForTimeout(1050);
await page.screenshot({ path: path.join(previewDir, 'snowstorm.png') });
await desktop.close();

async function capture(contextOptions, name) {
  const ctx = await browser.newContext({ locale: 'ru-RU', ...contextOptions });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'load' });
  await waitReady(p);
  await p.screenshot({ path: path.join(previewDir, name) });
  await ctx.close();
}

await capture({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'mobile.png');
await capture({ viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, 'tablet.png');
await capture({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, 'landscape.png');

await browser.close();
console.log('captures written to', previewDir);
