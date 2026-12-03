/**
 * Performance probe (M8): samples the in-game fps counter on three profiles -
 * desktop, a mid-range phone proxy (4x CPU throttle, phone viewport) and a
 * low-end proxy (6x throttle). Needs `npm run build:web` and a running
 * `next start apps/web -p <port>` (PERF_PORT, default 3101). Prints a table and
 * exits non-zero when a profile drops below its budget (PERF_STRICT=1 only).
 */
import { chromium, devices, type Page } from 'playwright';

const port = process.env.PERF_PORT ?? '3101';
const base = `http://localhost:${port}`;
const strict = process.env.PERF_STRICT === '1';

interface Profile {
  name: string;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  cpuThrottle: number;
  budgetFps: number;
}

const PROFILES: Profile[] = [
  { name: 'desktop', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, cpuThrottle: 1, budgetFps: 55 },
  { name: 'mid-range phone (4x throttle)', viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, cpuThrottle: 4, budgetFps: 30 },
  { name: 'low-end phone (6x throttle)', viewport: { width: 740, height: 360 }, deviceScaleFactor: 2, cpuThrottle: 6, budgetFps: 24 },
];

async function readFps(page: Page): Promise<number> {
  const text = await page.locator('[class*="debug"]').first().innerText({ timeout: 500 }).catch(() => '');
  const m = /(\d+) fps/.exec(text);
  return m ? Number(m[1]) : 0;
}

async function sample(page: Page, seconds: number): Promise<{ mean: number; min: number; p10: number }> {
  const samples: number[] = [];
  const keys = ['d', 's', 'a', 'w'];
  for (let i = 0; i < seconds * 4; i += 1) {
    const key = keys[(i >> 2) % keys.length] as string;
    await page.keyboard.down(key);
    await page.waitForTimeout(250);
    await page.keyboard.up(key);
    const fps = await readFps(page);
    if (fps > 0) samples.push(fps);
  }
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
  return { mean, min: samples[0] ?? 0, p10: samples[Math.floor(samples.length * 0.1)] ?? 0 };
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const rows: string[] = [];
let failed = false;
for (const profile of PROFILES) {
  const ctx = await browser.newContext({ ...(profile.cpuThrottle > 1 ? devices['Pixel 7'] : {}), viewport: profile.viewport, deviceScaleFactor: profile.deviceScaleFactor });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuThrottle });
  const t0 = Date.now();
  await page.goto(`${base}/play?mode=solo&seed=777&island=hearth_isle&new=1`);
  await page.locator('canvas').first().waitFor({ state: 'attached', timeout: 30000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Charting the island'), undefined, { timeout: 30000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(1500);
  const r = await sample(page, 8);
  const ok = r.p10 >= profile.budgetFps;
  if (!ok) failed = true;
  rows.push(`| ${profile.name} | ${loadMs} ms | ${r.mean.toFixed(0)} | ${r.p10} | ${r.min} | ${profile.budgetFps} | ${ok ? 'ok' : 'BELOW'} |`);
  await ctx.close();
}
await browser.close();
console.log('| profile | load | mean fps | p10 fps | min fps | budget (p10) | result |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows) console.log(r);
if (strict && failed) process.exit(1);
