/**
 * Performance probe (M8): samples the in-game fps counter on three profiles -
 * desktop, a mid-range phone proxy (4x CPU throttle, phone viewport) and a
 * low-end proxy (6x throttle). Needs `npm run build:web` and a running
 * `next start apps/web -p <port>` (PERF_PORT, default 3101). Prints a table and
 * exits non-zero when a profile drops below its budget (PERF_STRICT=1 only).
 * Signs in as a guest first (solo play needs a session since M9). The island template is
 * the first argument or PERF_ISLAND (default hearth_isle): `npm run perf -- murkmire_isle`.
 * PERF_BOSS=1 (M14) puts the boss fixture's worst case on screen (Ash Storm safe-zone telegraph, an echo-free boss and every
 * lingering zone kind) while sampling: `PERF_BOSS=1 npm run perf -- cinder_isle`.
 */
import { chromium, devices, type Page } from 'playwright';
import { BOSS_FIXTURE_SOURCE } from '../apps/web/src/game/boss/fixtureScript';

const port = process.env.PERF_PORT ?? '3101';
const base = `http://localhost:${port}`;
const strict = process.env.PERF_STRICT === '1';
const TEMPLATES = ['hearth_isle', 'greenveil_isle', 'murkmire_isle', 'frostglass_isle', 'cinder_isle'];
const island = process.argv[2] ?? process.env.PERF_ISLAND ?? 'hearth_isle';
if (!TEMPLATES.includes(island)) {
  console.error(`unknown island template "${island}"; use one of ${TEMPLATES.join(', ')}`);
  process.exit(2);
}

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
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.waitForURL(/\/home$/, { timeout: 15000 });
  const t0 = Date.now();
  await page.goto(`${base}/play?mode=solo&seed=777&island=${island}&new=1`);
  await page.locator('canvas').first().waitFor({ state: 'attached', timeout: 30000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Charting the island'), undefined, { timeout: 30000 });
  const loadMs = Date.now() - t0;
  if (process.env.PERF_BOSS === '1') {
    await page.evaluate(BOSS_FIXTURE_SOURCE);
    await page.evaluate(() => Object.assign(window as unknown as Record<string, unknown>, { __bossCase: 'heavy' }));
  }
  await page.waitForTimeout(1500);
  const r = await sample(page, 8);
  const ok = r.p10 >= profile.budgetFps;
  if (!ok) failed = true;
  rows.push(`| ${profile.name} | ${loadMs} ms | ${r.mean.toFixed(0)} | ${r.p10} | ${r.min} | ${profile.budgetFps} | ${ok ? 'ok' : 'BELOW'} |`);
  await ctx.close();
}
await browser.close();
console.log(`island: ${island}${process.env.PERF_BOSS === '1' ? ' (boss fixture: heavy)' : ''}`);
console.log('| profile | load | mean fps | p10 fps | min fps | budget (p10) | result |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows) console.log(r);
if (strict && failed) process.exit(1);
