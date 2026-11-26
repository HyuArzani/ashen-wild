/// <reference lib="dom" />
import { chromium, devices, type ConsoleMessage, type Page } from 'playwright';
import { mkdirSync } from 'node:fs';

/**
 * M1/M2 acceptance smoke: loads the built app in the locally installed Chrome,
 * fails on console errors (including hydration), and checks movement, actions,
 * map and touch layout. usage: npx tsx tools/browser-smoke.ts [baseUrl] [shotDir]
 */
const base = process.argv[2] ?? 'http://localhost:3100';
const shotDir = process.argv[3] ?? 'tmp-shots';
mkdirSync(shotDir, { recursive: true });

const problems: string[] = [];
const check = (ok: boolean, msg: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) problems.push(msg);
};

function watchConsole(page: Page, label: string): void {
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${label} console.${m.type()}: ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e) => problems.push(`${label} pageerror: ${e.message.slice(0, 200)}`));
}

async function readTile(page: Page): Promise<{ tx: number; ty: number; anim: string }> {
  const text = await page.locator('[class*="debug"]').first().innerText();
  const m = /tile (\d+),(\d+) · \w+ · (\w+)/.exec(text);
  if (!m) throw new Error(`cannot parse HUD: ${text}`);
  return { tx: Number(m[1]), ty: Number(m[2]), anim: m[3] ?? '' };
}

async function waitReady(page: Page): Promise<void> {
  await page.locator('canvas').first().waitFor({ state: 'attached', timeout: 20000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Charting the island'), undefined, { timeout: 20000 });
  await page.waitForTimeout(400);
}

async function waitFor(base: string): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(base);
      if (r.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`server at ${base} not reachable`);
}

/** Walks until a gatherable node is in range, harvests it, and checks feedback and inventory (M3). */
async function gatherCheck(page: Page): Promise<void> {
  const prompt = page.locator('[class*="prompt"]').first();
  const keys = ['d', 's', 'a', 'w', 'd', 'd', 's', 's', 'a', 'a', 'a', 'w', 'w', 'w', 'd', 'd', 'd', 'd'];
  let found = false;
  for (let i = 0; i < keys.length * 4 && !found; i += 1) {
    await page.keyboard.down(keys[i % keys.length] as string);
    await page.waitForTimeout(220);
    await page.keyboard.up(keys[i % keys.length] as string);
    await page.waitForTimeout(130);
    const text = (await prompt.innerText().catch(() => '')).trim();
    if (text && !/Needs|Nothing left/.test(text)) found = true;
  }
  check(found, 'walking reveals an interact prompt for a gatherable node');
  if (!found) return;
  const before = await prompt.innerText();
  const quantityBefore = await page.locator('[class*="hotbar"] [aria-label]').allInnerTexts().catch(() => []);
  await page.keyboard.press('e');
  await page.waitForTimeout(250);
  check(/Gathering/.test(await prompt.innerText().catch(() => '')), `E starts gathering (${before.replace(/\s+/g, ' ')})`);
  const toast = page.getByRole('status', { name: 'Notifications' });
  // scope to the toast stack: the hotbar tooltip ("Food: +10 hunger") would match body-wide
  await page.waitForFunction(() => /\+\d+ /.test(document.querySelector('[aria-label="Notifications"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  const toastText = await toast.innerText({ timeout: 500 }).catch(() => '');
  check(/\+\d+ /.test(toastText), `pickup toast shows granted items (${toastText.replace(/\s+/g, ' ').slice(0, 60)})`);
  await page.keyboard.press('e');
  await page.waitForTimeout(100);
  await page.keyboard.press('e');
  await page.waitForTimeout(100);
  await page.keyboard.press('i');
  await page.waitForTimeout(300);
  const dialog = page.getByRole('dialog', { name: 'Inventory' });
  const labels = await dialog.locator('button[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const filled = labels.filter((l) => l && !/empty slot/i.test(l) && !/^Hotbar/.test(l));
  check(filled.length >= 2, `inventory panel lists carried items (${filled.slice(0, 4).join(' | ')})`);
  check(filled.some((l) => /Wild Berry, \d+/.test(l)), 'gathered berries stacked with the starting kit');
  void quantityBefore;
  await page.screenshot({ path: `${shotDir}/desktop-inventory.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
}

/** M4/M5 surface: clock, crafting panel, eating, enemies alive in the sim. */
async function survivalCheck(page: Page): Promise<void> {
  const clock = page.getByRole('status', { name: /Day \d+/ }).first();
  const clockText = await clock.innerText().catch(() => '');
  check(/Day \d+/.test(clockText), `clock widget shows the in-game day (${clockText.replace(/\s+/g, ' ').slice(0, 40)})`);

  await page.keyboard.press('c');
  const crafting = page.getByRole('dialog', { name: /craft/i });
  await crafting.waitFor({ timeout: 3000 }).catch(() => undefined);
  check(await crafting.isVisible().catch(() => false), 'C opens the crafting panel');
  const rows = await crafting.locator('li[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  check(rows.length >= 10, `crafting panel lists recipes with state (${rows.length} rows)`);
  check(rows.some((r) => /Locked/.test(r)), 'locked recipes are listed with their unlock hint');
  await page.screenshot({ path: `${shotDir}/desktop-crafting.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(!(await crafting.isVisible().catch(() => false)), 'Escape closes the crafting panel');

  await page.keyboard.press('k');
  const skills = page.getByRole('dialog', { name: 'Skills' });
  await skills.waitFor({ timeout: 3000 }).catch(() => undefined);
  check(await skills.isVisible().catch(() => false), 'K opens the skills panel');
  const skillRows = await skills.locator('li[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  check(skillRows.length === 3, `skills panel lists the three starter nodes (${skillRows.length})`);
  check(skillRows.every((r) => /Needs 1 SP|Learn \(1 SP\)|Learned/.test(r)), 'each skill row shows its cost or state');
  await page.screenshot({ path: `${shotDir}/desktop-skills.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // hotbar slot 2 holds the starting berries; F eats one
  await page.keyboard.press('2');
  await page.keyboard.press('f');
  await page.waitForFunction(() => /Ate Wild Berry/.test(document.body.innerText), undefined, { timeout: 3000 }).catch(() => undefined);
  check(/Ate Wild Berry/.test(await page.locator('body').innerText()), 'F eats the selected hotbar food and shows a toast');
}

async function desktop(): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  watchConsole(page, 'desktop');
  await page.goto(`${base}/`);
  await page.getByLabel('World seed (blank = random)').fill('12345');
  await page.getByRole('button', { name: 'New world' }).click();
  await page.waitForURL(/\/play\?seed=12345/);
  await waitReady(page);
  await page.screenshot({ path: `${shotDir}/desktop-start.png` });

  const before = await readTile(page);
  await page.keyboard.down('d');
  await page.waitForTimeout(700);
  await page.keyboard.up('d');
  await page.waitForTimeout(150);
  const afterRight = await readTile(page);
  check(afterRight.tx > before.tx, `keyboard D moves east (${before.tx} -> ${afterRight.tx})`);

  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(700);
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(150);
  const afterUp = await readTile(page);
  check(afterUp.ty < afterRight.ty, `arrow up moves north (${afterRight.ty} -> ${afterUp.ty})`);

  await page.keyboard.press('j');
  await page.waitForTimeout(120);
  check((await readTile(page)).anim === 'attack', 'J triggers attack animation state');
  await page.waitForTimeout(400);
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  check((await readTile(page)).anim === 'dodge', 'Space triggers dodge animation state');

  const hudPct = await page.locator('[class*="debug"]').first().innerText();
  check(/map [1-9]\d*%/.test(hudPct), `fog of war reveals cells (${hudPct.split('·').find((s) => s.includes('map'))?.trim()})`);

  await gatherCheck(page);
  await survivalCheck(page);

  await page.keyboard.press('m');
  await page.getByRole('dialog').waitFor({ timeout: 3000 }).catch(() => undefined);
  const mapVisible = await page.locator('canvas').count();
  check(mapVisible >= 2, 'M opens the island map (second canvas present)');
  await page.screenshot({ path: `${shotDir}/desktop-map.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check((await page.locator('canvas').count()) === 1, 'Escape closes the map without opening settings');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check(await page.getByText('Close').first().isVisible().catch(() => false), 'Escape with nothing open shows settings panel');
  await page.screenshot({ path: `${shotDir}/desktop-settings.png` });
  await page.keyboard.press('Escape');
  await browser.close();
}

async function mobile(portrait: boolean): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const device = devices['iPhone 13'];
  const viewport = portrait ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const ctx = await browser.newContext({ ...device, viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const label = portrait ? 'mobile-portrait' : 'mobile-landscape';
  watchConsole(page, label);
  await page.goto(`${base}/play?seed=777&island=hearth_isle`);
  await waitReady(page);
  await page.screenshot({ path: `${shotDir}/${label}.png` });

  const joystick = page.locator('[class*="joystick"], [aria-label*="oystick" i]').first();
  const attack = page.getByRole('button', { name: /attack/i }).first();
  check(await joystick.isVisible(), `${label}: joystick visible`);
  check(await attack.isVisible(), `${label}: attack button visible`);
  const jb = await joystick.boundingBox();
  const ab = await attack.boundingBox();
  const mapBtn = await page.getByRole('button', { name: 'Map' }).first().boundingBox();
  check(!!jb && !!ab && jb.x + jb.width <= ab.x, `${label}: joystick and buttons do not overlap`);
  check(!!ab && ab.width >= 48 && ab.height >= 48, `${label}: touch target >= 48px`);
  check(!!mapBtn && !!ab && mapBtn.y + mapBtn.height < ab.y, `${label}: HUD buttons stay clear of action buttons`);

  if (jb) {
    const before = await readTile(page).catch(() => null);
    const cx = jb.x + jb.width / 2;
    const cy = jb.y + jb.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + jb.width * 0.45, cy, { steps: 5 });
    await page.waitForTimeout(700);
    await page.mouse.up();
    await page.waitForTimeout(150);
    const after = await readTile(page).catch(() => null);
    if (before && after) check(after.tx > before.tx, `${label}: joystick drag moves east (${before.tx} -> ${after.tx})`);
    else check(false, `${label}: HUD debug line hidden, cannot verify joystick (expected on narrow screens)`);
  }
  await page.getByRole('button', { name: 'Map' }).first().click();
  await page.waitForTimeout(300);
  check((await page.locator('canvas').count()) >= 2, `${label}: map opens from HUD button`);
  await page.screenshot({ path: `${shotDir}/${label}-map.png` });
  await browser.close();
}

/** M6: two independent browsers share one room through the authoritative server. */
async function online(): Promise<void> {
  const { startServer } = await import('../apps/game-server/src/server');
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dataDir = await mkdtemp(join(tmpdir(), 'ashen-smoke-'));
  const server = await startServer({ port: 8787, dataDir });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageA = await ctxA.newPage();
    watchConsole(pageA, 'host');
    await pageA.goto(`${base}/play?mode=host&seed=4242&island=hearth_isle&character=rowan`);
    await waitReady(pageA);
    await pageA.waitForFunction(() => /Share code [A-HJ-NP-Z2-9]{6}/.test(document.body.innerText), undefined, { timeout: 8000 }).catch(() => undefined);
    const codeMatch = /Share code ([A-HJ-NP-Z2-9]{6})/.exec(await pageA.locator('body').innerText());
    const code = codeMatch?.[1] ?? '';
    check(code.length === 6, `host receives a join code (${code || 'none'})`);
    await pageA.screenshot({ path: `${shotDir}/online-host.png` });
    if (!code) return;

    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageB = await ctxB.newPage();
    watchConsole(pageB, 'guest');
    await pageB.goto(`${base}/play?mode=join&code=${code}&character=mira`);
    await waitReady(pageB);
    const partyA = pageA.getByRole('list', { name: 'Party' });
    const partyB = pageB.getByRole('list', { name: 'Party' });
    await partyA.locator('li').first().waitFor({ timeout: 8000 }).catch(() => undefined);
    await partyB.locator('li').first().waitFor({ timeout: 8000 }).catch(() => undefined);
    check((await partyA.locator('li').count()) >= 1, 'host sees the guest in the party list');
    check((await partyB.locator('li').count()) >= 1, 'guest sees the host in the party list');

    const before = await readTile(pageB);
    await pageB.keyboard.down('d');
    await pageB.waitForTimeout(800);
    await pageB.keyboard.up('d');
    await pageB.waitForTimeout(400);
    const after = await readTile(pageB);
    check(after.tx > before.tx, `guest movement is applied through the server (${before.tx} -> ${after.tx})`);
    const bannerB = await pageB.locator('[role="status"]').filter({ hasText: /Connected|code/i }).first().innerText().catch(() => '');
    check(/Connected|code/i.test(bannerB), `guest connection banner reports the session (${bannerB.replace(/\s+/g, ' ').slice(0, 50)})`);
    await pageA.screenshot({ path: `${shotDir}/online-host-party.png` });
    await pageB.screenshot({ path: `${shotDir}/online-guest.png` });

    // host disconnects: the guest keeps playing and is told
    await ctxA.close();
    await pageB.waitForFunction(() => /lost connection|offline|left the expedition/i.test(document.body.innerText), undefined, { timeout: 8000 }).catch(() => undefined);
    const partyAfter = await partyB.innerText().catch(() => '');
    check(/offline|lost connection|left the expedition/i.test(`${partyAfter} ${await pageB.locator('body').innerText()}`), `guest is told when the host disconnects (${partyAfter.replace(/\s+/g, ' ').slice(0, 40)})`);
    await ctxB.close();
  } finally {
    await browser.close();
    await server.close();
  }
}

await waitFor(base);
await desktop();
await mobile(false);
await mobile(true);
if (process.env.SMOKE_ONLINE !== '0') await online();
console.log(problems.length === 0 ? '\nALL CHECKS PASSED' : `\n${problems.length} PROBLEM(S):\n- ${problems.join('\n- ')}`);
process.exit(problems.length === 0 ? 0 : 1);
