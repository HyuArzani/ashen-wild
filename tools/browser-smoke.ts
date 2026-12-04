/// <reference lib="dom" />
import { chromium, devices, type Browser, type BrowserContext, type ConsoleMessage, type Page } from 'playwright';
import { mkdirSync } from 'node:fs';
import type { SimPlayer } from '@ashen/game-core';
import type { Room } from '../apps/game-server/src/room';

/**
 * Acceptance smoke (M1-M8): loads the built app in the locally installed Chrome,
 * fails on console errors (including hydration), and checks movement, actions,
 * gathering, crafting, settings, the full solo loop with save/resume, touch
 * layout in both orientations and online co-op. Every flow signs in first (guest);
 * M9 adds route protection, guest upgrade and register/sign out/sign in; M10 the world
 * directory (create, list, join, caps, private codes, My worlds, guest Create tab); M11 checkpoints (waystone activation, glow, map marker,
 * death respawn, Leave world, rejoin; phones in both orientations); M12 the satchel (pack in the Leave dialog, Stay, directory header, unpack at the
 * starting shore, refused unpack with a full bag; dialog and panel on phones in both orientations).
 * Solo gameplay checks load `/play?mode=solo...` directly: the UI no longer links to it,
 * but LocalSession is kept for them and for the perf probe.
 * SMOKE_SERVER_PORT (default 8787) must match NEXT_PUBLIC_ASHEN_SERVER_URL at build time.
 * Run with ASHEN_TICKET_SECRET set (>= 32 chars) and the same ASHEN_DATA_DIR for `next start`
 * and this script (the in-process game server and the web API share one file store).
 * usage: npx tsx tools/browser-smoke.ts [baseUrl] [shotDir]; SMOKE_ONLINE=0 skips co-op; SMOKE_ONLY=online runs only the co-op and directory flows; SMOKE_FLOW=satchel (with SMOKE_ONLY=online) only the M12 satchel flows.
 */
const base = process.argv[2] ?? 'http://localhost:3100';
const shotDir = process.argv[3] ?? 'tmp-shots';
mkdirSync(shotDir, { recursive: true });

const problems: string[] = [];
const check = (ok: boolean, msg: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) problems.push(msg);
};

/**
 * WebGL context events per page, so a flaky "Framebuffer status: Incomplete Attachment" can be reported with what the context did.
 * Phaser's createResource throws that message when a framebuffer attachment is incomplete, which is what a lost and restored
 * context (headless GPU under load) produces.
 */
const ctxLog: string[] = [];
async function traceWebgl(page: Page, label: string): Promise<void> {
  page.on('console', (m) => {
    if (m.text().startsWith('[ctx]')) ctxLog.push(`${label} ${m.text()}`);
  });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const ctx = (original as (...a: unknown[]) => unknown).apply(this, args);
      if (ctx && !(this as unknown as { __traced?: boolean }).__traced) {
        (this as unknown as { __traced?: boolean }).__traced = true;
        this.addEventListener('webglcontextlost', () => console.log(`[ctx] lost at ${Math.round(performance.now())}ms ${location.pathname} size=${this.width}x${this.height}`));
        this.addEventListener('webglcontextrestored', () => console.log(`[ctx] restored at ${Math.round(performance.now())}ms`));
      }
      return ctx;
    } as typeof original;
  });
}

/**
 * Known headless-GPU flake (QA M12-02): a pageerror exactly "Framebuffer status: Incomplete Attachment", or Phaser's own
 * "WebGL Context lost/restored" warning. QA could not reproduce it in 3 full runs plus 34 targeted runs, and a forced context
 * loss and restore recovers cleanly, so it is not a product path. The first occurrence in a flow is logged and the flow is
 * retried once (`runFlow`); a second occurrence, and every other pageerror or console warning, still fails the run.
 */
const FLAKE_PAGEERROR = /^Framebuffer status: Incomplete Attachment$/;
const FLAKE_WARNING = /WebGL Context (lost|restored)/i;
const flow = { name: '', attempt: 1, flaked: false };

function onFlake(page: Page, label: string, what: string): void {
  const vp = page.viewportSize();
  const detail = `page ${page.url()} viewport ${vp ? `${vp.width}x${vp.height}` : '?'}, WebGL context events: ${ctxLog.slice(-6).join(' ; ') || 'none seen'}`;
  if (flow.attempt === 1) {
    flow.flaked = true;
    console.log(`WARN ${label} (flow "${flow.name}", attempt 1) known GPU flake: ${what}; ${detail}; retrying the flow once`);
  } else problems.push(`${label} (flow "${flow.name}", retry) ${what} again; ${detail}`);
}

/** Runs one flow; if it hit the known flake on its first attempt, drops that attempt's results and runs it once more. */
async function runFlow(name: string, run: () => Promise<void>): Promise<void> {
  const mark = problems.length;
  flow.name = name;
  guestCursor = 0;
  flow.attempt = 1;
  flow.flaked = false;
  let threw: unknown = null;
  try {
    await run();
  } catch (err) {
    threw = err;
  }
  if (flow.flaked) {
    problems.length = mark;
    flow.attempt = 2;
    guestCursor = 0;
    flow.flaked = false;
    await run();
    return;
  }
  if (threw) throw threw;
}

function watchConsole(page: Page, label: string, ignore?: RegExp): void {
  void traceWebgl(page, label);
  // a bare "Failed to load resource" console error names no URL; log the failing responses so it can be traced
  page.on('response', (r) => {
    if (r.status() >= 400) console.log(`HTTP ${r.status()} ${r.request().method()} ${r.url()} (${label})`);
  });
  page.on('console', (m: ConsoleMessage) => {
    if (ignore?.test(m.text())) return;
    if (m.type() === 'warning' && FLAKE_WARNING.test(m.text())) {
      onFlake(page, label, `console.warning: ${m.text().slice(0, 120)}`);
      return;
    }
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${label} console.${m.type()}: ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e) => {
    if (FLAKE_PAGEERROR.test(e.message)) {
      onFlake(page, label, `pageerror: ${e.message}`);
      return;
    }
    problems.push(`${label} pageerror: ${e.message.slice(0, 200)}${process.env.SMOKE_STACKS ? ` @ ${(e.stack ?? '').split('\n').slice(1, 6).join(' | ').slice(0, 400)}` : ''}`);
  });
}

async function readTile(page: Page): Promise<{ tx: number; ty: number; anim: string }> {
  const text = await page.locator('[class*="debug"]').first().innerText();
  const m = /tile (\d+),(\d+) · \w+ · (\w+)/.exec(text);
  if (!m) throw new Error(`cannot parse HUD: ${text}`);
  return { tx: Number(m[1]), ty: Number(m[2]), anim: m[3] ?? '' };
}

/**
 * Guest sessions already made in this run, as cookies (M14-12). Guest sign-in is limited to 20 an hour per address and a full smoke
 * needs more guests than that, so a flow's Nth guest reuses the Nth session an earlier flow made; only a flow that needs more guests
 * than any before it signs in for real. `runFlow` rewinds the cursor. Flows that end or inspect the guest session itself ask for a
 * `fresh` guest, so reuse never hands them a signed-out session.
 */
const guestPool: Awaited<ReturnType<BrowserContext['cookies']>>[] = [];
let guestCursor = 0;

/** Signs in as a guest from the sign-in page (one tap) and waits for /home. */
async function signInGuest(page: Page, fresh = false): Promise<void> {
  const slot = guestCursor;
  if (!fresh) guestCursor += 1;
  const reused = fresh ? undefined : guestPool[slot];
  if (reused) {
    await page.context().addCookies(reused);
    await page.goto(`${base}/home`);
    if (/\/home$/.test(new URL(page.url()).pathname)) return;
    await page.context().clearCookies();
  }
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.waitForURL(/\/home$/, { timeout: 15000 });
  if (!fresh) guestPool[slot] = await page.context().cookies();
}

const randomEmail = (): string => `smoke-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const SMOKE_PASSWORD = 'smoke-password-123';

async function waitReady(page: Page): Promise<void> {
  await page.locator('canvas').first().waitFor({ state: 'attached', timeout: 20000 }).catch(async (err: unknown) => {
    console.log(`waitReady failed at ${page.url()}: ${(await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)}`);
    throw err;
  });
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
  await signInGuest(page);
  await page.goto(`${base}/play?mode=solo&seed=12345&island=hearth_isle&new=1`);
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
  await settingsCheck(page);
  await page.screenshot({ path: `${shotDir}/desktop-settings.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await browser.close();
}

/** M8 accessibility settings: honest live note, UI scale variable, key remapping with conflict swap and reset. */
async function settingsCheck(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  check(/island keeps living/i.test(await dialog.innerText().catch(() => '')), 'settings overlay says the solo island keeps living (no pause implied)');
  const close = dialog.getByRole('button', { name: 'Close' });
  const before = await close.boundingBox();
  await dialog.getByLabel(/UI scale/).fill('1.2');
  await page.waitForTimeout(200);
  const cssVar = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="play-root"]') as HTMLElement).getPropertyValue('--ui-scale').trim());
  check(cssVar === '1.2', `UI scale slider sets --ui-scale on the play root (${cssVar})`);
  const after = await close.boundingBox();
  check(!!before && !!after && after.height > before.height * 1.1, `UI scale enlarges panels and text (${before?.height} -> ${after?.height})`);
  await dialog.getByLabel(/UI scale/).fill('1');

  const attackRow = dialog.locator('[data-binding="attack"]');
  await attackRow.getByRole('button', { name: /Press a key/ }).click();
  await page.keyboard.press('l');
  await page.waitForTimeout(100);
  check((await attackRow.locator('kbd').innerText()) === 'L', 'Controls: pressing a key rebinds the action');
  const dodgeRow = dialog.locator('[data-binding="dodge"]');
  await dodgeRow.getByRole('button', { name: /Press a key/ }).click();
  await page.keyboard.press('l');
  await page.waitForTimeout(100);
  check((await dodgeRow.locator('kbd').innerText()) === 'L' && (await attackRow.locator('kbd').innerText()) === 'Space', 'Controls: binding a used key swaps the two actions');
  check(/was Attack/.test(await dodgeRow.innerText()), 'Controls: conflict warning names the action that lost the key');
  await dialog.getByRole('button', { name: 'Reset to defaults' }).click();
  check((await attackRow.locator('kbd').innerText()) === 'J' && (await dodgeRow.locator('kbd').innerText()) === 'Space', 'Controls: reset restores the defaults');
  const stored = await page.evaluate(() => localStorage.getItem('ashen-wilds.settings.v1') ?? '');
  check(/"keyBindings"/.test(stored) && /"uiScale"/.test(stored), 'settings persist to localStorage with the new fields');
}

async function mobile(portrait: boolean): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const device = devices['iPhone 13'];
  const viewport = portrait ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const ctx = await browser.newContext({ ...device, viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const label = portrait ? 'mobile-portrait' : 'mobile-landscape';
  watchConsole(page, label);
  await page.goto(`${base}/`);
  const signInButtons = await page.getByRole('button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  check(signInButtons.length >= 3 && signInButtons.every((h) => h >= 48), `${label}: sign-in controls are >= 48px tall (${signInButtons.map(Math.round).join(',')})`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label}: sign-in page has no horizontal scroll`);
  await page.screenshot({ path: `${shotDir}/${label}-signin.png` });
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.waitForURL(/\/home$/, { timeout: 15000 });
  await page.goto(`${base}/play?mode=solo&seed=777&island=hearth_isle`);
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
  // scenario 12: panels are never blocked by the touch controls, in either orientation
  await panelCheck(page, label, jb, 'Inventory', () => page.getByRole('button', { name: 'Open inventory' }).click());
  await page.screenshot({ path: `${shotDir}/${label}-inventory.png` });
  await panelCheck(page, label, jb, 'Island map', () => page.getByRole('button', { name: 'Map' }).first().click());
  check((await page.locator('canvas').count()) === 1, `${label}: map closes from its Close button`);
  await browser.close();
}

/** Opens a panel and checks its Close button is visible, >= 44 px, not under the joystick, and that tapping it closes the panel. */
async function panelCheck(page: Page, label: string, joystick: { x: number; y: number; width: number; height: number } | null, name: string, open: () => Promise<void>): Promise<void> {
  await open();
  const dialog = page.getByRole('dialog', { name });
  await dialog.waitFor({ timeout: 3000 }).catch(() => undefined);
  check(await dialog.isVisible().catch(() => false), `${label}: ${name} opens`);
  if (name === 'Island map') {
    check((await page.locator('canvas').count()) >= 2, `${label}: map canvas rendered`);
    await page.screenshot({ path: `${shotDir}/${label}-map.png` });
  }
  const close = dialog.getByRole('button', { name: 'Close' });
  const cb = await close.boundingBox();
  const vp = page.viewportSize();
  check(!!cb && cb.height >= 44 && cb.width >= 44, `${label}: ${name} Close is >= 44px (${cb?.width}x${cb?.height})`);
  check(!!cb && !!vp && cb.y >= 0 && cb.y + cb.height <= vp.height && cb.x >= 0 && cb.x + cb.width <= vp.width, `${label}: ${name} Close is inside the viewport`);
  const joystickVisible = await page.locator('[class*="joystick"]').first().isVisible().catch(() => false);
  const overlap = !!joystick && !!cb && cb.x < joystick.x + joystick.width && cb.x + cb.width > joystick.x && cb.y < joystick.y + joystick.height && cb.y + cb.height > joystick.y;
  check(!joystickVisible && !overlap, `${label}: touch controls hidden under ${name} and never cover Close`);
  if (joystick) {
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x as number, y as number)?.closest('[role="dialog"]') !== null, [joystick.x + joystick.width / 2, joystick.y + joystick.height / 2]);
    check(under, `${label}: the joystick area belongs to the ${name} panel while it is open`);
  }
  await close.tap();
  await page.waitForTimeout(250);
  check(!(await dialog.isVisible().catch(() => false)), `${label}: tapping Close closes ${name}`);
}

/** M9: route protection, guest sign-in, register / sign out / sign in, and in-place guest upgrade. */
async function authFlow(): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const anon = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await anon.newPage();
    watchConsole(page, 'auth-anon');
    await page.goto(`${base}/home`);
    check(new URL(page.url()).pathname === '/', `unauthenticated /home redirects to the sign-in page (${new URL(page.url()).pathname})`);
    await page.goto(`${base}/play?seed=1`);
    check(new URL(page.url()).pathname === '/', `unauthenticated /play redirects to the sign-in page (${new URL(page.url()).pathname})`);
    check(await page.getByRole('button', { name: 'Sign in' }).isVisible(), 'sign-in page shows the Sign in button');
    await page.screenshot({ path: `${shotDir}/auth-signin.png` });
    await page.getByRole('button', { name: 'Register' }).click();
    check(await page.getByLabel(/Display name/).isVisible(), 'Register link switches the card to the register form');
    await page.screenshot({ path: `${shotDir}/auth-register.png` });
    await anon.close();

    // M9-07: phone landscape shows both buttons without scrolling
    for (const vp of [
      { width: 667, height: 375 },
      { width: 844, height: 390 },
    ]) {
      const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: vp });
      const pg = await ctx.newPage();
      watchConsole(pg, `signin-${vp.width}`);
      await pg.goto(`${base}/`);
      const guestBox = await pg.getByRole('button', { name: 'Continue as guest' }).boundingBox();
      const regBox = await pg.getByRole('button', { name: 'Register' }).boundingBox();
      check(!!guestBox && guestBox.y >= 0 && guestBox.y + guestBox.height <= vp.height && guestBox.height >= 48, `sign-in ${vp.width}x${vp.height}: Continue as guest is above the fold and >= 48px`);
      check(!!regBox && regBox.y + regBox.height <= vp.height, `sign-in ${vp.width}x${vp.height}: Register is above the fold`);
      check(await pg.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `sign-in ${vp.width}x${vp.height}: no horizontal scroll`);
      await pg.screenshot({ path: `${shotDir}/signin-${vp.width}x${vp.height}.png` });
      await ctx.close();
    }

    // M9-07 errors read as sentences; M9-06 lockout wording
    const errCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const errPage = await errCtx.newPage();
    await errPage.goto(`${base}/`);
    await errPage.getByLabel('Email').fill('not-an-email');
    await errPage.getByLabel('Password').fill('whatever');
    await errPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    const alert = errPage.locator('p[role="alert"]');
    await alert.waitFor({ timeout: 8000 });
    const errText = await alert.innerText();
    check(/Enter a valid email address/.test(errText) && !/email:/.test(errText), `invalid email reads as a sentence (${errText.replace(/\s+/g, ' ')})`);
    await errCtx.close();

    // guest: one tap to /home, then upgrade in place
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guest = await guestCtx.newPage();
    watchConsole(guest, 'auth-guest');
    await signInGuest(guest, true);
    check(new URL(guest.url()).pathname === '/home', 'Continue as guest lands on /home');
    const guestName = (await guest.getByTestId('account-name').innerText()).trim();
    check(guestName.length > 0 && /Guest/.test(await guest.getByTestId('account-panel').innerText()), `guest sees a generated name and a Guest badge (${guestName})`);
    await guest.goto(`${base}/`);
    check(new URL(guest.url()).pathname === '/home', 'a signed-in visitor at / is sent to /home');
    const email = randomEmail();
    await guest.getByRole('button', { name: 'Create account' }).click();
    await guest.getByLabel('Email').fill(email);
    await guest.getByLabel(/^Password/).fill(SMOKE_PASSWORD);
    await guest.getByRole('button', { name: 'Save account' }).click();
    await guest.getByTestId('account-panel').getByText(email).waitFor({ timeout: 10000 });
    check((await guest.getByTestId('account-name').innerText()).trim() === guestName, 'guest upgrade keeps the same displayed identity');
    check(!(await guest.getByRole('button', { name: 'Create account' }).isVisible().catch(() => false)), 'upgraded account no longer offers Create account');
    await guest.reload();
    check((await guest.getByTestId('account-name').innerText()).trim() === guestName, 'upgraded identity survives a reload');
    await guest.getByRole('button', { name: 'Sign out' }).click();
    await guest.waitForURL((u) => u.pathname === '/', { timeout: 10000 });
    await guest.getByLabel('Email').fill(email);
    await guest.getByLabel('Password').fill(SMOKE_PASSWORD);
    await guest.getByRole('button', { name: 'Sign in', exact: true }).click();
    await guest.waitForURL(/\/home$/, { timeout: 15000 });
    check((await guest.getByTestId('account-name').innerText()).trim() === guestName, 'signing in with the upgraded credentials returns the same account');
    await guestCtx.close();

    // register -> sign out -> sign in
    const regCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const reg = await regCtx.newPage();
    watchConsole(reg, 'auth-register');
    const regEmail = randomEmail();
    await reg.goto(`${base}/`);
    await reg.getByRole('button', { name: 'Register' }).click();
    await reg.getByLabel(/Display name/).fill('Smoke Tester');
    await reg.getByLabel('Email').fill(regEmail);
    await reg.getByLabel(/^Password/).fill(SMOKE_PASSWORD);
    await reg.getByRole('button', { name: 'Create account' }).click();
    await reg.waitForURL(/\/home$/, { timeout: 15000 });
    check((await reg.getByTestId('account-name').innerText()).trim() === 'Smoke Tester', 'register lands on /home with the chosen display name');
    await reg.getByRole('button', { name: 'Sign out' }).click();
    await reg.waitForURL((u) => u.pathname === '/', { timeout: 10000 });
    await reg.goto(`${base}/home`);
    check(new URL(reg.url()).pathname === '/', 'after sign out /home redirects to sign-in');
    await reg.getByLabel('Email').fill(regEmail);
    await reg.getByLabel('Password').fill(SMOKE_PASSWORD);
    await reg.getByRole('button', { name: 'Sign in', exact: true }).click();
    await reg.waitForURL(/\/home$/, { timeout: 15000 });
    check((await reg.getByTestId('account-name').innerText()).trim() === 'Smoke Tester', 'sign in after sign out returns to /home as the same account');
    await regCtx.close();
  } finally {
    await browser.close();
  }
}

/** M9-11: a backdrop press keeps focus in the dialog and closes nothing; Esc then closes only the dialog and focus returns to Sign out. */
async function backdropThenEsc(page: Page, ctx: { request: { get(url: string): Promise<{ status(): number }> } }, label: string, settings: boolean): Promise<void> {
  const dialog = page.getByRole('alertdialog');
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await signOut.click();
  await dialog.waitFor({ timeout: 3000 });
  await page.mouse.click(4, 4);
  await page.waitForTimeout(150);
  check(await dialog.isVisible(), `${label}: a backdrop click does not close the dialog`);
  check(await page.evaluate(() => document.activeElement?.closest('[role="alertdialog"]') != null), `${label}: focus stays inside the dialog after a backdrop click`);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 3000 });
  check(!settings || (await page.getByRole('dialog', { name: 'Settings' }).isVisible()), `${label}: Esc closes only the dialog, Settings stays open`);
  await page.waitForFunction(() => document.activeElement?.textContent === 'Sign out', undefined, { timeout: 2000 }).catch(() => undefined);
  check((await page.evaluate(() => document.activeElement?.textContent ?? '')) === 'Sign out', `${label}: focus is back on Sign out`);
  check((await ctx.request.get(`${base}/api/auth/me`)).status() === 200, `${label}: the session is still valid`);
}

/** M9-10: guest sign-out confirmation is a real modal: focus moves in, Tab is trapped, Esc cancels and returns focus. */
async function guestSignOutDialog(label: string, viewport: { width: number; height: number }, mobileDevice: boolean): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const ctx = await browser.newContext(mobileDevice ? { ...devices['iPhone 13'], viewport } : { viewport });
    const page = await ctx.newPage();
    await signInGuest(page, true);
    const insideDialog = (): Promise<boolean> => page.evaluate(() => document.activeElement?.closest('[role="alertdialog"]') != null);
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await signOut.click();
    const dialog = page.getByRole('alertdialog');
    await dialog.waitFor({ timeout: 3000 });
    check(!!(await dialog.getAttribute('aria-labelledby')) && !!(await dialog.getAttribute('aria-describedby')), `${label}: guest sign-out dialog has an accessible name and description`);
    check(/satchel/i.test(await dialog.innerText()), `${label}: the dialog says the satchel is lost with the guest account`);
    check(await insideDialog(), `${label}: focus moves into the dialog on open`);
    check((await page.evaluate(() => document.activeElement?.textContent ?? '')) === 'Create account', `${label}: focus starts on the safe action`);
    let trapped = true;
    for (let i = 0; i < 7; i += 1) {
      await page.keyboard.press('Tab');
      trapped = trapped && (await insideDialog());
    }
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('Shift+Tab');
      trapped = trapped && (await insideDialog());
    }
    check(trapped, `${label}: Tab and Shift+Tab stay inside the dialog`);
    const behind = await page.evaluate(() => {
      const el = document.elementFromPoint(4, 4);
      return el?.closest('[role="alertdialog"]') != null || el?.parentElement?.querySelector('[role="alertdialog"]') != null;
    });
    check(behind, `${label}: the page behind the dialog is covered`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 3000 });
    await page.waitForFunction(() => document.activeElement?.textContent === 'Sign out', undefined, { timeout: 2000 }).catch(() => undefined);
    check((await page.evaluate(() => document.activeElement?.textContent ?? '')) === 'Sign out', `${label}: Esc closes the dialog and focus returns to Sign out`);
    check((await ctx.request.get(`${base}/api/auth/me`)).status() === 200, `${label}: Esc kept the session`);
    await signOut.click();
    await dialog.waitFor({ timeout: 3000 });
    await page.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'hidden', timeout: 3000 });
    check((await ctx.request.get(`${base}/api/auth/me`)).status() === 200, `${label}: Cancel kept the session`);
    await backdropThenEsc(page, ctx, `${label} /home`, false);

    // M9-11: the same inside the in-game Settings panel
    await page.goto(`${base}/play?mode=solo&seed=5&island=hearth_isle&new=1`);
    await waitReady(page);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Settings' }).waitFor({ timeout: 3000 });
    await backdropThenEsc(page, ctx, `${label} in-game Settings`, true);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'hidden', timeout: 3000 });
    await page.goto(`${base}/home`);

    const out = page.getByRole('button', { name: 'Sign out', exact: true });
    await out.click();
    await dialog.waitFor({ timeout: 3000 });
    await page.getByRole('button', { name: 'Sign out and lose it' }).click();
    await page.waitForURL((u) => u.pathname === '/', { timeout: 10000 });
    check((await ctx.request.get(`${base}/api/auth/me`)).status() === 401, `${label}: "Sign out and lose it" ends the session`);
  } finally {
    await browser.close();
  }
}

/** Registers a fresh account from the sign-in page (guests cannot create worlds) and waits for /home. */
async function registerFresh(page: Page, displayName: string): Promise<void> {
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: 'Register' }).click();
  await page.getByLabel(/Display name/).fill(displayName);
  await page.getByLabel('Email').fill(randomEmail());
  await page.getByLabel(/^Password/).fill(SMOKE_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/\/home$/, { timeout: 15000 });
}

/** Create tab -> submit. A public world goes straight in; a private one shows its code first. Returns the world id for a public world. */
async function createWorldViaUi(page: Page, name: string, maxPlayers: number, visibility: 'public' | 'private'): Promise<string> {
  await page.getByTestId('tab-create').click();
  await page.getByTestId('create-name').fill(name);
  await page.getByTestId('create-cap').selectOption(String(maxPlayers));
  await page.getByTestId(visibility === 'public' ? 'create-public' : 'create-private').check();
  await page.getByTestId('create-submit').click();
  if (visibility === 'private') return '';
  await page.waitForURL(/\/play\?world=/, { timeout: 15000 });
  return new URL(page.url()).searchParams.get('world') ?? '';
}

/** All tab: filter to the named world and return its row. */
async function findRow(page: Page, name: string, timeoutMs = 15000) {
  await page.getByTestId('tab-all').click();
  await page.getByTestId('world-filter').fill(name);
  const row = page.getByTestId('world-row').filter({ hasText: name });
  await row.first().waitFor({ timeout: timeoutMs }).catch(() => undefined);
  return row.first();
}

/** Opens the join sheet for a row and confirms it; waits for the game. */
async function joinFromSheet(page: Page, row: ReturnType<Page['getByTestId']>): Promise<void> {
  await row.getByTestId('world-join').click();
  await page.getByTestId('join-sheet').waitFor({ timeout: 5000 });
  await page.getByTestId('join-confirm').click();
  await page.waitForURL(/\/play\?world=/, { timeout: 15000 });
  await waitReady(page);
}

/** M9-01: two tabs of one account. The second tab takes the slot, the first stops with a message, and neither flaps. */
async function twoTabs(browser: Browser): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const first = await ctx.newPage();
  watchConsole(first, 'tab1');
  await registerFresh(first, 'Two Tabs');
  const worldId = await createWorldViaUi(first, `Tabs ${Date.now().toString(36)}`, 2, 'public');
  await first.waitForFunction(() => /Online/.test(document.body.innerText), undefined, { timeout: 20000 }).catch(() => undefined);
  check(worldId.length > 0 && /Online/.test(await first.locator('body').innerText()), `two tabs: first tab creates and enters a world (${worldId || 'none'})`);
  if (!worldId) return;
  const second = await ctx.newPage();
  watchConsole(second, 'tab2');
  await second.goto(`${base}/play?world=${encodeURIComponent(worldId)}`);
  await second.waitForFunction(() => /Online/.test(document.body.innerText), undefined, { timeout: 15000 }).catch(() => undefined);
  await first.waitForFunction(() => /another tab or device/.test(document.body.innerText), undefined, { timeout: 8000 }).catch(() => undefined);
  check(/Online/.test(await second.locator('body').innerText()), 'two tabs: the second tab ends up playing (Online)');
  check(/another tab or device/.test(await first.locator('body').innerText()), 'two tabs: the first tab shows the replaced message');
  let flaps = 0;
  for (let i = 0; i < 18; i += 1) {
    await first.waitForTimeout(500);
    if (/Reconnecting|Reconnected/.test(await first.locator('body').innerText()) || /Reconnecting/.test(await second.locator('body').innerText())) flaps += 1;
  }
  check(flaps === 0, `two tabs: neither tab flaps for 9 s (${flaps} samples reconnecting)`);
  check(await first.getByRole('button', { name: 'Play here instead' }).isVisible(), 'two tabs: the replaced tab offers Play here instead');
  await first.getByRole('button', { name: 'Play here instead' }).click();
  await first.waitForFunction(() => /Online/.test(document.body.innerText) && !/another tab or device/.test(document.body.innerText), undefined, { timeout: 8000 }).catch(() => undefined);
  check(/Online/.test(await first.locator('body').innerText()), 'two tabs: Play here instead takes the world back once');
  await second.waitForFunction(() => /another tab or device/.test(document.body.innerText), undefined, { timeout: 8000 }).catch(() => undefined);
  check(/another tab or device/.test(await second.locator('body').innerText()), 'two tabs: the other tab is now the replaced one');
  await ctx.close();
}

/** M10: the Create tab explains instead of showing a form for a guest, and offers the upgrade flow. */
async function guestCreateTab(browser: Browser): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  watchConsole(page, 'guest-create');
  await signInGuest(page);
  await page.getByTestId('tab-create').click();
  check(await page.getByTestId('create-guest').isVisible(), 'guest: the Create tab explains that guests cannot create worlds');
  check((await page.getByTestId('create-guest').innerText()).includes('Guests can join worlds but not create them'), 'guest: the explanation says guests can join');
  check((await page.getByTestId('create-form').count()) === 0, 'guest: the Create tab shows no form');
  await page.getByTestId('create-upgrade').click();
  await page.getByRole('form', { name: 'Create account' }).waitFor({ timeout: 3000 }).catch(() => undefined);
  check(await page.getByRole('form', { name: 'Create account' }).isVisible(), 'guest: Create account opens the existing upgrade flow');
  const refused = await ctx.request.post(`${base}/api/worlds`, { data: { name: 'Nope', maxPlayers: 2, visibility: 'public' } });
  check(refused.status() === 403, `guest: the server refuses POST /api/worlds (${refused.status()})`);
  await ctx.close();
}

/** Phone layouts of the directory in one orientation: no sideways scroll, 48 px targets, 72 px rows. */
async function directoryMobile(browser: Browser, portrait: boolean): Promise<void> {
  const label = portrait ? 'mobile-portrait' : 'mobile-landscape';
  const viewport = portrait ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  watchConsole(page, `${label}-directory`);
  await signInGuest(page);
  await page.getByTestId('world-row').first().waitFor({ timeout: 15000 }).catch(() => undefined);
  check((await page.getByTestId('world-row').count()) >= 1, `${label}: the directory lists worlds`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label}: directory has no horizontal scroll`);
  const rowHeights = await page.getByTestId('world-row').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  check(rowHeights.every((h) => h >= 72), `${label}: rows are >= 72px tall (${rowHeights.map(Math.round).join(',')})`);
  const targets = await page.locator('button:visible').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  check(targets.every((h) => h >= 48), `${label}: directory buttons are >= 48px tall (${targets.map(Math.round).join(',')})`);
  await page.screenshot({ path: `${shotDir}/${label}-directory.png` });
  const join = page.getByTestId('world-join').first();
  if (await join.isEnabled().catch(() => false)) {
    await join.click();
    await page.getByTestId('join-sheet').waitFor({ timeout: 5000 });
    const sheet = await page.getByTestId('join-sheet').boundingBox();
    check(!!sheet && sheet.width <= viewport.width && (portrait ? sheet.width >= viewport.width - 1 : true), `${label}: the join sheet fits the screen${portrait ? ' as a full-width sheet' : ''}`);
    await page.screenshot({ path: `${shotDir}/${label}-join-sheet.png` });
  }
  await ctx.close();
}

/** Test hook: puts a player one tick from death (the in-process server exposes its rooms; no wire path does this). */
function nearDeath(room: Room, playerId: string): void {
  const islandId = room.host.playerIsland(playerId);
  const sim = islandId ? room.host.island(islandId) : undefined;
  const p = sim?.players[playerId];
  if (!islandId || !sim || !p) throw new Error('cannot find the player to put near death');
  room.host.world = { ...room.host.world, islands: { ...room.host.world.islands, [islandId]: { ...sim, players: { ...sim.players, [playerId]: { ...p, vitals: { health: 1, hunger: 0, stamina: 100 }, starvingSeconds: 9999 } } } } };
}

/** Escape closes an open panel first and opens Settings only when nothing is open, so press until Settings shows. */
async function openSettings(page: Page): Promise<void> {
  const settings = page.getByRole('dialog', { name: 'Settings' });
  for (let i = 0; i < 4 && !(await settings.isVisible().catch(() => false)); i += 1) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
}

const toastText = async (page: Page): Promise<string> => (await page.getByRole('status', { name: 'Notifications' }).innerText({ timeout: 500 }).catch(() => '')).replace(/\s+/g, ' ');
const promptOf = async (page: Page): Promise<string> => {
  const el = page.locator('[class*="prompt"]').first();
  return (await el.count()) > 0 ? (await el.innerText({ timeout: 500 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
};

/** Slot labels of the carried items, read from the inventory panel (keyboard). */
async function bagLabels(page: Page): Promise<string[]> {
  await page.keyboard.press('i');
  const inv = page.getByRole('dialog', { name: 'Inventory' });
  await inv.waitFor({ timeout: 3000 });
  const labels = await inv.locator('button[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  return labels.filter((l) => l && !/empty slot|^Hotbar/i.test(l)).sort();
}

/** Where the world's first waystone stands, from the same generator the server and client use. */
async function waystoneOf(page: Page): Promise<{ id: string; stand: { tx: number; ty: number } }> {
  const { generateIsland } = await import('@ashen/worldgen');
  const text = await page.locator('[class*="debug"]').first().innerText();
  const seed = Number(/seed (\d+)/.exec(text)?.[1] ?? '0');
  const gen = generateIsland({ worldSeed: seed, islandId: 'island_0', templateId: 'hearth_isle' });
  if (!gen.ok) throw new Error(`worldgen failed: ${gen.error}`);
  const stone = gen.island.metadata.pois.find((p) => p.poiId === 'waystone');
  if (!stone) throw new Error('no waystone generated on island_0');
  return { id: stone.id, stand: stone.interactTile };
}

/**
 * M11 acceptance on desktop: activate a waystone (prompt, toast, glow, map marker), die far away and wake at it,
 * Leave world from the menu (seat freed, checkpoint island shown), rejoin and stand at the waystone with the same bag.
 */
async function checkpointFlow(browser: Browser, server: { rooms: { get(id: string): Room | undefined } }): Promise<void> {
  const { tileCenter } = await import('@ashen/game-core');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  watchConsole(page, 'checkpoint');
  page.on('response', (r) => {
    if (/\/api\/worlds\/[^/]+\/join/.test(r.url())) void r.text().then((t) => console.log(`join response ${r.status()}: ${t.slice(0, 1200)}`));
  });
  await registerFresh(page, 'Stone Smoke');
  const worldName = `Stones ${Date.now().toString(36)}`;
  const worldId = await createWorldViaUi(page, worldName, 2, 'public');
  check(worldId.length > 0, `checkpoint: creates a world and enters it (${worldName})`);
  if (!worldId) return;
  await waitReady(page);
  const room = server.rooms.get(worldId);
  const slot = room ? [...room.slots.values()].find((s) => s.connection !== null) : undefined;
  if (!room || !slot) {
    check(false, 'checkpoint: the in-process server has the room and a connected player');
    return;
  }
  const stone = await waystoneOf(page);
  const standAt = tileCenter(stone.stand.tx, stone.stand.ty);
  const spawnTile = await readTile(page);
  check(Math.hypot(spawnTile.tx - stone.stand.tx, spawnTile.ty - stone.stand.ty) > 6, 'checkpoint: the player starts away from the waystone');

  room.teleport(slot.playerId, standAt);
  await page.waitForFunction(() => /Touch the waystone/.test(document.querySelector('[class*="prompt"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  check(/Touch the waystone/.test(await promptOf(page)), `checkpoint: standing at a waystone offers "Touch the waystone" (${await promptOf(page)})`);
  const glowAttr = async (name: 'waystoneGlow' | 'waystoneGlowShown'): Promise<string> => (await page.locator('canvas').first().getAttribute(name === 'waystoneGlow' ? 'data-waystone-glow' : 'data-waystone-glow-shown')) ?? '';
  check((await glowAttr('waystoneGlow')) === '' && (await glowAttr('waystoneGlowShown')) === '0', 'checkpoint: no stone glows before the first activation');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${shotDir}/checkpoint-dormant.png` });

  await page.keyboard.press('e');
  await page.waitForFunction(() => /Checkpoint set/.test(document.querySelector('[aria-label="Notifications"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  const toast = await toastText(page);
  check(/Checkpoint set: waystone/.test(toast), `checkpoint: activating shows a toast (${toast.slice(0, 60)})`);
  await page.waitForTimeout(3000);
  check((await promptOf(page)) === '', `checkpoint: no prompt once the stone is the active checkpoint (${await promptOf(page) || 'none'})`);
  await page.screenshot({ path: `${shotDir}/checkpoint-glow.png` });
  check((await glowAttr('waystoneGlow')) === stone.id && (await glowAttr('waystoneGlowShown')) === '1', `checkpoint: exactly the activated stone shows its glow (${await glowAttr('waystoneGlow')}, shown ${await glowAttr('waystoneGlowShown')})`);

  await page.keyboard.press('m');
  const map = page.getByRole('dialog', { name: 'Island map' });
  await map.waitFor({ timeout: 3000 }).catch(() => undefined);
  check(/Checkpoint: a waystone/.test(await map.getByTestId('map-checkpoint-note').innerText().catch(() => '')), 'checkpoint: the map says the checkpoint is a waystone');
  check((await map.locator('canvas').getAttribute('data-checkpoint-anchor')) === 'waystone', 'checkpoint: the map draws the checkpoint badge on the waystone');
  await page.screenshot({ path: `${shotDir}/checkpoint-map.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // die far from the stone: the death screen names the waystone and the player wakes beside it
  room.teleport(slot.playerId, tileCenter(spawnTile.tx, spawnTile.ty));
  await page.waitForTimeout(500);
  nearDeath(room, slot.playerId);
  const fell = page.getByRole('dialog', { name: 'You fell' });
  await fell.waitFor({ timeout: 15000 }).catch(() => undefined);
  check(await fell.isVisible().catch(() => false), 'checkpoint: starvation puts the player on the death screen');
  check(/wake at your waystone/.test(await fell.getByTestId('respawn-text').innerText().catch(() => '')), 'checkpoint: the death screen says where the player will wake');
  await page.screenshot({ path: `${shotDir}/checkpoint-death.png` });
  // M11-04: Settings (and Leave world) stay usable above the death overlay
  await page.keyboard.press('Escape');
  const deadSettings = page.getByRole('dialog', { name: 'Settings' });
  await deadSettings.waitFor({ timeout: 3000 }).catch(() => undefined);
  const leaveBox = await page.getByTestId('leave-world-button').boundingBox().catch(() => null);
  const onTop = leaveBox ? await page.evaluate(([x, y]) => document.elementFromPoint(x as number, y as number)?.closest('[role="dialog"]')?.getAttribute('aria-labelledby') !== null, [leaveBox.x + leaveBox.width / 2, leaveBox.y + leaveBox.height / 2]) : false;
  check(!!leaveBox && onTop, 'checkpoint: Settings and Leave world are clickable above the death overlay');
  await page.keyboard.press('Escape');
  await deadSettings.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => undefined);
  const respawn = fell.getByRole('button', { name: /^Respawn/ });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[role="dialog"] button')).some((b) => b.textContent === 'Respawn' && !(b as HTMLButtonElement).disabled), undefined, { timeout: 20000 }).catch(() => undefined);
  await respawn.click().catch(() => undefined);
  await fell.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const woke = await readTile(page);
  check(Math.hypot(woke.tx - stone.stand.tx, woke.ty - stone.stand.ty) <= 4, `checkpoint: respawn lands at the waystone (tile ${woke.tx},${woke.ty} vs ${stone.stand.tx},${stone.stand.ty})`);

  // Leave world from the menu
  const bag = await bagLabels(page);
  await openSettings(page);
  await page.getByTestId('leave-world-button').click();
  const confirmText = await page.getByRole('alertdialog').innerText().catch(() => '');
  check(/bag is kept/i.test(confirmText) && /checkpoint/i.test(confirmText), `checkpoint: Leave world explains the bag is kept and the return point (${confirmText.replace(/\s+/g, ' ').slice(0, 80)})`);
  await page.getByTestId('leave-world-confirm').click();
  await page.waitForURL(/\/home/, { timeout: 8000 }).catch(() => undefined);
  check(/\/home/.test(page.url()), 'checkpoint: Leave world returns to the directory');
  check(room.connectedSlots.length === 0, 'checkpoint: the server freed the seat at once (no connected player)');

  await page.getByTestId('tab-mine').click();
  const row = page.getByTestId('world-row').filter({ hasText: worldName }).first();
  await row.waitFor({ timeout: 15000 }).catch(() => undefined);
  let players = '';
  for (let i = 0; i < 8; i += 1) {
    players = (await row.getByTestId('world-players').innerText().catch(() => '')).trim();
    if (/^0\/2/.test(players)) break;
    await page.waitForTimeout(2500);
    await page.getByTestId('world-refresh').click().catch(() => undefined);
    await page.waitForTimeout(400);
  }
  check(/^0\/2/.test(players), `checkpoint: the directory shows the seat freed (${players})`);
  check((await row.getByTestId('world-checkpoint').innerText().catch(() => '')).trim() === 'Hearth Isle', 'checkpoint: My worlds names the checkpoint island');
  await page.screenshot({ path: `${shotDir}/checkpoint-directory.png` });

  // rejoin: same bag, standing at the waystone
  await row.getByTestId('world-join').click();
  if (await page.getByTestId('join-sheet').isVisible({ timeout: 1500 }).catch(() => false)) await page.getByTestId('join-confirm').click();
  await page.waitForURL(/\/play\?world=/, { timeout: 15000 }).catch(async (err: unknown) => {
    await page.screenshot({ path: `${shotDir}/rejoin-stuck.png` });
    console.log(`rejoin stuck at ${page.url()}: ${(await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)}`);
    throw err;
  });
  await waitReady(page);
  const back = await readTile(page);
  check(Math.hypot(back.tx - stone.stand.tx, back.ty - stone.stand.ty) <= 4, `checkpoint: rejoining stands at the waystone (tile ${back.tx},${back.ty})`);
  const bagAfter = await bagLabels(page);
  check(JSON.stringify(bagAfter) === JSON.stringify(bag), `checkpoint: the bag is the same after rejoining (${bagAfter.length} stacks)`);
  await ctx.close();
}

/**
 * M11-01 and M11-06: an island with a placed campfire still loads after a reload and after Leave world + rejoin,
 * and the campfire panel carries the "Set as checkpoint" button (E on the campfire still opens cooking).
 */
async function campfireFlow(browser: Browser, server: { rooms: { get(id: string): Room | undefined } }): Promise<void> {
  const { tileCenter } = await import('@ashen/game-core');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  watchConsole(page, 'campfire');
  await registerFresh(page, 'Fire Smoke');
  const worldId = await createWorldViaUi(page, `Fires ${Date.now().toString(36)}`, 2, 'public');
  if (!worldId) {
    check(false, 'campfire: world created');
    return;
  }
  await waitReady(page);
  const room = server.rooms.get(worldId);
  const slot = room ? [...room.slots.values()].find((s) => s.connection !== null) : undefined;
  if (!room || !slot) {
    check(false, 'campfire: the in-process server has the room');
    return;
  }
  const stone = await waystoneOf(page);
  room.grant(slot.playerId, [{ itemId: 'campfire_kit', quantity: 1 }]);
  await page.waitForTimeout(500);
  await page.keyboard.press('c');
  const crafting = page.getByRole('dialog', { name: 'Crafting' });
  await crafting.waitFor({ timeout: 3000 });
  await crafting.getByRole('button', { name: 'Place Campfire' }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('e');
  await page.waitForFunction(() => /Checkpoint set/.test(document.querySelector('[aria-label="Notifications"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  const placed = await toastText(page);
  check(/Checkpoint set: your new campfire/.test(placed), `campfire: placing a campfire says it became the checkpoint (${placed.slice(0, 70)})`);

  // E on your own campfire opens cooking in every state; the checkpoint button lives in that panel
  await page.waitForTimeout(500);
  const prompt = await promptOf(page);
  check(/Campfire/.test(prompt) && !/checkpoint/i.test(prompt), `campfire: the prompt on your campfire is the cooking one (${prompt})`);
  await page.keyboard.press('e');
  await crafting.waitFor({ timeout: 3000 }).catch(() => undefined);
  check(/This is your checkpoint/.test(await page.getByTestId('campfire-checkpoint').innerText().catch(() => '')), 'campfire: the panel says the campfire is your checkpoint');
  await page.keyboard.press('Escape');

  // M11-01: the island has a structure; a reload must still load it
  await page.reload();
  await waitReady(page);
  check(/Online/.test(await page.locator('body').innerText()), 'campfire: reloading an island with a campfire loads it');

  // touch a waystone: the campfire stops being the checkpoint and the panel offers the button
  room.teleport(slot.playerId, tileCenter(stone.stand.tx, stone.stand.ty));
  await page.waitForFunction(() => /Touch the waystone/.test(document.querySelector('[class*="prompt"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  await page.keyboard.press('e');
  await page.waitForFunction(() => /Checkpoint set: waystone/.test(document.querySelector('[aria-label="Notifications"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  const fires = [...(room.host.island('island_0')?.structures ? Object.values(room.host.island('island_0')?.structures ?? {}) : [])].filter((x) => x.structureId === 'campfire');
  const fire = fires[0];
  if (!fire) {
    check(false, 'campfire: the placed campfire exists on the server');
    return;
  }
  room.teleport(slot.playerId, { x: (fire.tile.tx + 1) * 32, y: (fire.tile.ty + 1) * 32 + 30 });
  await page.waitForTimeout(800);
  await page.keyboard.press('e');
  await crafting.waitFor({ timeout: 3000 }).catch(() => undefined);
  const button = page.getByTestId('campfire-checkpoint-button');
  check(await button.isEnabled().catch(() => false), 'campfire: the panel offers "Set as checkpoint" once a waystone holds the checkpoint');
  await button.click();
  await page.waitForFunction(() => /Checkpoint set: your campfire/.test(document.querySelector('[aria-label="Notifications"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  check(/Checkpoint set: your campfire/.test(await toastText(page)), 'campfire: the panel button sets the campfire as the checkpoint');
  await page.getByTestId('campfire-checkpoint').filter({ hasText: 'This is your checkpoint' }).waitFor({ timeout: 3000 }).catch(() => undefined);
  check(/This is your checkpoint/.test(await page.getByTestId('campfire-checkpoint').innerText().catch(() => '')), 'campfire: the panel then says it is your checkpoint');
  await page.keyboard.press('Escape');

  // M11-01: Leave world and rejoin with the campfire on the island
  await openSettings(page);
  await page.getByTestId('leave-world-button').click();
  await page.getByTestId('leave-world-confirm').click();
  await page.waitForURL(/\/home/, { timeout: 20000 });
  await page.getByTestId('tab-mine').click();
  const row = page.getByTestId('world-row').first();
  await row.waitFor({ timeout: 15000 });
  await row.getByTestId('world-join').click();
  if (await page.getByTestId('join-sheet').isVisible({ timeout: 1500 }).catch(() => false)) await page.getByTestId('join-confirm').click();
  await page.waitForURL(/\/play\?world=/, { timeout: 15000 });
  await waitReady(page);
  const tile = await readTile(page);
  check(Math.hypot(tile.tx - fire.tile.tx, tile.ty - fire.tile.ty) <= 5, `campfire: rejoining lands at the campfire checkpoint (tile ${tile.tx},${tile.ty})`);
  await ctx.close();
}

/** M11 on phones: prompt, toast, map marker and the leave action fit the screen with 48 px targets. */
async function checkpointMobile(browser: Browser, server: { rooms: { get(id: string): Room | undefined } }, portrait: boolean): Promise<void> {
  const { tileCenter } = await import('@ashen/game-core');
  const label = portrait ? 'mobile-portrait' : 'mobile-landscape';
  const viewport = portrait ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  watchConsole(page, `${label}-checkpoint`);
  await registerFresh(page, `Phone Stone ${portrait ? 'P' : 'L'}`);
  const worldId = await createWorldViaUi(page, `PhoneStones ${portrait ? 'p' : 'l'} ${Date.now().toString(36)}`, 2, 'public');
  if (!worldId) {
    check(false, `${label}: checkpoint world created`);
    return;
  }
  await waitReady(page);
  const room = server.rooms.get(worldId);
  const slot = room ? [...room.slots.values()].find((s) => s.connection !== null) : undefined;
  if (!room || !slot) {
    check(false, `${label}: the in-process server has the room`);
    return;
  }
  // the debug line is hidden on narrow screens; the seed is fixed per world, so read it from the room instead
  const gen = (await import('@ashen/worldgen')).generateIsland({ worldSeed: room.host.seed, islandId: 'island_0', templateId: 'hearth_isle' });
  const stone = gen.ok ? gen.island.metadata.pois.find((p) => p.poiId === 'waystone') : undefined;
  if (!stone) {
    check(false, `${label}: a waystone exists on island_0`);
    return;
  }
  room.teleport(slot.playerId, tileCenter(stone.interactTile.tx, stone.interactTile.ty));
  await page.waitForFunction(() => /Touch the waystone/.test(document.querySelector('[class*="prompt"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  const promptBox = await page.locator('[class*="prompt"]').first().boundingBox().catch(() => null);
  const interact = page.getByRole('button', { name: 'Interact' });
  const ib = await interact.boundingBox();
  const vp = page.viewportSize() ?? viewport;
  check(!!promptBox && promptBox.x >= 0 && promptBox.x + promptBox.width <= vp.width && promptBox.y + promptBox.height <= vp.height, `${label}: the waystone prompt fits the screen`);
  check(!!ib && ib.width >= 48 && ib.height >= 48, `${label}: the Interact button is >= 48px`);
  check(!!promptBox && !!ib && !(promptBox.x < ib.x + ib.width && promptBox.x + promptBox.width > ib.x && promptBox.y < ib.y + ib.height && promptBox.y + promptBox.height > ib.y), `${label}: the prompt does not sit under the Interact button`);
  await interact.tap();
  await page.waitForFunction(() => /Checkpoint set/.test(document.querySelector('[aria-label="Notifications"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
  const toast = page.getByRole('status', { name: 'Notifications' });
  const tb = await toast.boundingBox().catch(() => null);
  check(/Checkpoint set: waystone/.test(await toastText(page)) && !!tb && tb.x >= 0 && tb.x + tb.width <= vp.width, `${label}: the checkpoint toast is readable on screen`);
  await page.screenshot({ path: `${shotDir}/${label}-checkpoint-toast.png` });

  await page.getByRole('button', { name: 'Map' }).first().tap();
  const map = page.getByRole('dialog', { name: 'Island map' });
  await map.waitFor({ timeout: 3000 }).catch(() => undefined);
  check((await map.locator('canvas').getAttribute('data-checkpoint-anchor')) === 'waystone' && /waystone/i.test(await map.getByTestId('map-checkpoint-note').innerText().catch(() => '')), `${label}: the map marks the waystone checkpoint`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label}: the map has no horizontal scroll`);
  await page.screenshot({ path: `${shotDir}/${label}-checkpoint-map.png` });
  await map.getByRole('button', { name: 'Close' }).tap();
  await page.waitForTimeout(250);

  await page.getByRole('button', { name: 'Settings' }).first().tap();
  const leave = page.getByTestId('leave-world-button');
  await leave.scrollIntoViewIfNeeded();
  const lb = await leave.boundingBox();
  check(!!lb && lb.height >= 48 && lb.width >= 48 && lb.x >= 0 && lb.x + lb.width <= vp.width, `${label}: Leave world is reachable and >= 48px (${Math.round(lb?.width ?? 0)}x${Math.round(lb?.height ?? 0)})`);
  await leave.tap();
  const confirm = page.getByTestId('leave-world-confirm');
  await confirm.scrollIntoViewIfNeeded();
  const cb = await confirm.boundingBox();
  check(!!cb && cb.height >= 48 && cb.x >= 0 && cb.x + cb.width <= vp.width, `${label}: the Leave world confirm button is >= 48px and on screen`);
  await page.screenshot({ path: `${shotDir}/${label}-checkpoint-leave.png` });
  await confirm.tap();
  await page.waitForURL(/\/home/, { timeout: 8000 }).catch(() => undefined);
  check(/\/home/.test(page.url()), `${label}: Leave world returns to the directory`);
  await ctx.close();
}

type SmokeServer = { rooms: { get(id: string): Room | undefined } };

/** Test hooks on the in-process room (the same trick `nearDeath` uses): edit the player on its island. */
function editPlayer(room: Room, playerId: string, edit: (p: SimPlayer) => SimPlayer): void {
  const islandId = room.host.playerIsland(playerId);
  const sim = islandId ? room.host.island(islandId) : undefined;
  const p = sim?.players[playerId];
  if (!islandId || !sim || !p) throw new Error('cannot find the player to edit');
  room.host.world = { ...room.host.world, islands: { ...room.host.world.islands, [islandId]: { ...sim, players: { ...sim.players, [playerId]: edit(p) } } } };
}

const equipMainHand = (room: Room, playerId: string, stack: { itemId: string; quantity: number; durability?: number }): void => editPlayer(room, playerId, (p) => ({ ...p, equipment: { ...p.equipment, main_hand: stack } }));
const emptyBag = (room: Room, playerId: string): void => editPlayer(room, playerId, (p) => ({ ...p, inventory: { slots: p.inventory.slots.map(() => null), hotbar: p.inventory.hotbar.map(() => null) } }));

/** The directory's satchel strip as text: its status line and the per-slot accessible names. */
async function headerSatchel(page: Page): Promise<{ status: string; names: string[] }> {
  const strip = page.getByTestId('directory-satchel');
  await strip.waitFor({ timeout: 8000 });
  await page.waitForFunction(() => !/Loading satchel/.test(document.querySelector('[data-testid="directory-satchel-status"]')?.textContent ?? 'Loading satchel'), undefined, { timeout: 8000 }).catch(() => undefined);
  const status = (await page.getByTestId('directory-satchel-status').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const names = await strip.locator('[role="img"][aria-label^="Satchel slot"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  return { status, names };
}

/** Presses Space and reports whether the player started a dodge (the HUD anim) within a second. */
async function spaceDodges(page: Page): Promise<boolean> {
  await page.keyboard.press('Space');
  for (let i = 0; i < 20; i += 1) {
    if ((await readTile(page)).anim === 'dodge') return true;
    await page.waitForTimeout(50);
  }
  return false;
}

/** Selects an item in the Leave dialog by name and sends Pack. */
async function packByName(page: Page, name: RegExp): Promise<void> {
  const dialog = page.getByTestId('leave-dialog');
  await dialog.getByRole('button', { name }).first().click();
  await dialog.getByTestId('pack-button').click();
}

/** Waits until no satchel slot shows its pending cue. */
async function satchelSettled(page: Page, scope: string): Promise<void> {
  await page.waitForFunction((testid) => !document.querySelector(`[data-testid="${testid}"] [data-view="pending"]`), scope, { timeout: 8000 }).catch(() => undefined);
}

/**
 * M12 acceptance (desktop): in world A pack four stacks in the Leave dialog (one from equipment, a kit refused), Stay keeps them,
 * leave, the directory header shows four stacks; in world B the unpack offer appears at the starting shore, unpack is refused with a full bag,
 * then unpack all four and the header is empty again.
 */
async function satchelFlow(browser: Browser, server: SmokeServer): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  watchConsole(page, 'satchel');
  await registerFresh(page, 'Satchel Smoke');
  const empty = await headerSatchel(page);
  check(/Satchel empty/.test(empty.status) && empty.names.length === 4 && empty.names.every((n) => /empty/.test(n)), `satchel: a new account's directory header says "Satchel empty" (${empty.status})`);
  const worldA = await createWorldViaUi(page, `Satchel A ${Date.now().toString(36)}`, 2, 'public');
  if (!worldA) {
    check(false, 'satchel: world A created');
    return;
  }
  await waitReady(page);
  const room = server.rooms.get(worldA);
  const slot = room ? [...room.slots.values()].find((s) => s.connection !== null) : undefined;
  if (!room || !slot) {
    check(false, 'satchel: the in-process server has world A and a connected player');
    return;
  }
  room.grant(slot.playerId, [
    { itemId: 'branch', quantity: 5 },
    { itemId: 'stone', quantity: 3 },
    { itemId: 'iron_ingot', quantity: 2 },
    { itemId: 'campfire_kit', quantity: 1 },
  ]);
  equipMainHand(room, slot.playerId, { itemId: 'primitive_axe', quantity: 1, durability: 40 });
  await page.waitForTimeout(600);
  check(await page.getByTestId('satchel-button').isVisible().catch(() => false), 'satchel: online play offers a Satchel button');

  await openSettings(page);
  await page.getByTestId('leave-world-button').click();
  const dialog = page.getByTestId('leave-dialog');
  await dialog.waitFor({ timeout: 3000 });
  const text = await dialog.innerText();
  check(/Packed items stay in your satchel even if you stay/.test(text), 'satchel: the dialog says packed items stay in the satchel even if you stay');
  check(/Your bag is kept\. You will return at your checkpoint/.test(text), 'satchel: the dialog keeps the M11 text about the bag and the checkpoint');
  check((await dialog.getByTestId('satchel-slot-0').getAttribute('aria-label'))?.includes('Satchel slot 1: empty') === true, 'satchel: satchel slots have accessible names');

  // a structure kit cannot be packed: badge, reason, nothing sent
  const kit = dialog.getByRole('button', { name: /Campfire Kit/ });
  check((await kit.getAttribute('data-packable')) === 'no' && /Cannot pack: Structure kits stay behind/.test((await kit.getAttribute('aria-label')) ?? ''), 'satchel: a structure kit carries the not-packable reason in its name');
  // aria-disabled keeps the item focusable so its reason can be read; Playwright treats it as disabled
  await kit.click({ force: true });
  check(/Structure kits stay behind/.test(await dialog.getByTestId('satchel-refusal').innerText().catch(() => '')), 'satchel: selecting a kit shows why it cannot be packed');
  check(await dialog.getByTestId('pack-button').isDisabled(), 'satchel: Pack stays disabled with nothing packable selected');

  // M12-01: a rejected pack stays visible with its reason. Make the selected stack stale on the server (the slot now holds a kit), then Pack.
  await dialog.getByRole('button', { name: /Stone/ }).first().click();
  const stoneSlot = (await dialog.getByRole('button', { name: /Stone/ }).first().getAttribute('data-testid'))?.match(/inventory-(\d+)$/)?.[1];
  if (stoneSlot !== undefined) {
    editPlayer(room, slot.playerId, (p) => ({ ...p, inventory: { ...p.inventory, slots: p.inventory.slots.map((st, i) => (i === Number(stoneSlot) ? { itemId: 'campfire_kit', quantity: 1 } : st)) } }));
    await page.waitForTimeout(600);
    await dialog.getByTestId('pack-button').click();
    const rejected = dialog.getByTestId('satchel-error');
    await rejected.waitFor({ timeout: 6000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    check(/Could not pack: That item cannot go in the satchel/.test(await rejected.innerText().catch(() => '')), 'satchel: a pack the server rejects shows its reason inline and the message stays');
    check(await page.evaluate(() => { const a = document.activeElement; return !!a?.closest('[data-testid="leave-dialog"]') && a.getAttribute('data-testid') !== 'leave-world-stay'; }), 'satchel: focus stays inside the dialog after the rejection (not pulled back to Stay)');
    check((await dialog.locator('[data-view="filled"], [data-view="pending"]').count()) === 0, 'satchel: the rejected pack left the satchel empty');
    room.grant(slot.playerId, [{ itemId: 'stone', quantity: 3 }]);
    await page.waitForTimeout(600);
  } else check(false, 'satchel: found the stone slot for the rejection step');

  // keyboard: select with Enter, Pack with Enter
  const branch = dialog.getByRole('button', { name: /Branch/ }).first();
  await branch.focus();
  await page.keyboard.press('Enter');
  check((await branch.getAttribute('aria-pressed')) === 'true', 'satchel: an item can be selected from the keyboard');
  check(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')?.startsWith('pack-item') ?? false), 'satchel: focus stays on the item that was selected');
  await dialog.getByTestId('pack-button').focus();
  await page.keyboard.press('Space');
  await satchelSettled(page, 'leave-dialog');
  await dialog.locator('[data-testid="satchel-slot-0"][data-view="filled"]').waitFor({ timeout: 8000 }).catch(() => undefined);
  check(/Branch/.test((await dialog.getByTestId('satchel-slot-0').getAttribute('aria-label')) ?? ''), 'satchel: Pack by keyboard (Space) fills the lowest free satchel slot');

  // tap an item then an empty slot
  await dialog.getByRole('button', { name: /Stone/ }).first().click();
  await dialog.getByTestId('satchel-slot-2').click();
  await satchelSettled(page, 'leave-dialog');
  check(/Stone/.test((await dialog.getByTestId('satchel-slot-2').getAttribute('aria-label')) ?? ''), 'satchel: select an item, then choose a satchel slot to pack there');

  await packByName(page, /Iron Ingot/);
  await packByName(page, /Equipped, main hand: Primitive Axe/);
  await satchelSettled(page, 'leave-dialog');
  await dialog.locator('[data-view="filled"]').nth(3).waitFor({ timeout: 8000 }).catch(() => undefined);
  const packed = await dialog.locator('[data-testid^="satchel-slot-"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  check(packed.length === 4 && /Branch/.test(packed[0] ?? '') && /Iron Ingot/.test(packed[1] ?? '') && /Stone/.test(packed[2] ?? '') && /Primitive Axe/.test(packed[3] ?? ''), `satchel: four stacks packed, one from equipment (${packed.join(' | ')})`);
  check(await dialog.getByTestId('pack-button').isDisabled(), 'satchel: Pack is disabled once all four slots are used');
  await page.screenshot({ path: `${shotDir}/satchel-dialog-desktop.png` });

  // Stay keeps what was packed
  await dialog.getByTestId('leave-world-stay').click();
  await dialog.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => undefined);
  check(!(await dialog.isVisible().catch(() => false)), 'satchel: Stay closes the dialog');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.keyboard.press('b');
  const panel = page.getByTestId('satchel-panel');
  await panel.waitFor({ timeout: 3000 }).catch(() => undefined);
  check((await panel.locator('[data-view="filled"]').count()) === 4, 'satchel: after Stay the four packed stacks are still in the satchel (B opens the panel)');
  check(/Primitive Axe/.test(await panel.innerText().catch(() => '')), 'satchel: the panel names the packed items');

  // far from any checkpoint the panel is read only and says where to unpack
  const { generateIsland } = await import('@ashen/worldgen');
  const gen = generateIsland({ worldSeed: room.host.seed, islandId: 'island_0', templateId: 'hearth_isle' });
  if (gen.ok) {
    const { tileCenter } = await import('@ashen/game-core');
    const m = gen.island.metadata;
    const anchors = [tileCenter(m.spawnTile.tx, m.spawnTile.ty), ...m.pois.filter((p) => p.poiId === 'waystone').map((p) => tileCenter(p.interactTile.tx, p.interactTile.ty))];
    const far = m.pois.map((p) => tileCenter(p.interactTile.tx, p.interactTile.ty)).sort((a, b) => Math.min(...anchors.map((c) => Math.hypot(c.x - b.x, c.y - b.y))) - Math.min(...anchors.map((c) => Math.hypot(c.x - a.x, c.y - a.y))))[0];
    if (far && Math.min(...anchors.map((c) => Math.hypot(c.x - far.x, c.y - far.y))) > 96) {
      await page.keyboard.press('Escape');
      room.teleport(slot.playerId, far);
      await page.waitForTimeout(900);
      await page.keyboard.press('b');
      await panel.waitFor({ timeout: 3000 }).catch(() => undefined);
      check(/waystone, your campfire or the starting shore/.test(await page.getByTestId('satchel-hint').innerText().catch(() => '')) && (await panel.getByTestId('unpack-0').isDisabled()), 'satchel: out of range the panel is read only and says where to unpack');
      await page.keyboard.press('Escape');
      room.teleport(slot.playerId, anchors[0] ?? far);
      await page.waitForTimeout(600);
    } else console.log('SKIP satchel: no point far enough from every checkpoint to test the read-only panel');
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // M12-03: a focused panel button takes Enter and Space (Phaser binds both); two old panels and the two new ones
  const activates = async (open: string, name: string, key: 'Enter' | 'Space', label: string): Promise<void> => {
    await page.keyboard.press(open);
    const dlg = page.getByRole('dialog', { name });
    await dlg.waitFor({ timeout: 3000 }).catch(() => undefined);
    await dlg.getByRole('button', { name: 'Close' }).focus();
    await page.keyboard.press(key);
    await dlg.waitFor({ state: 'hidden', timeout: 2000 }).catch(() => undefined);
    check(!(await dlg.isVisible().catch(() => false)), `satchel: ${key} on the focused Close button closes ${label}`);
    await page.waitForTimeout(150);
  };
  await activates('i', 'Inventory', 'Space', 'the inventory');
  await activates('c', 'Crafting', 'Enter', 'crafting');
  await activates('b', 'Satchel', 'Space', 'the satchel panel');
  await activates('k', 'Skills', 'Space', 'skills');

  // M12-08: after a mouse click on a toolbar button, later keys must not leave Space or Enter on it; Space still dodges and opens nothing
  const anyDialog = (): Promise<boolean> => page.getByRole('dialog').first().isVisible().catch(() => false);
  const craftButton = page.getByRole('button', { name: 'Craft', exact: true }).first();
  check(await spaceDodges(page), 'satchel: baseline, Space dodges before any toolbar click');
  for (const closeKey of ['c', 'Escape']) {
    await page.waitForTimeout(1600);
    await craftButton.click();
    await page.getByRole('dialog', { name: 'Crafting' }).waitFor({ timeout: 3000 }).catch(() => undefined);
    await page.keyboard.press(closeKey);
    await page.waitForTimeout(300);
    const dodged = await spaceDodges(page);
    check(dodged && !(await anyDialog()), `satchel: after clicking Craft with the mouse and closing with ${closeKey}, Space dodges and opens no panel (dodged ${dodged})`);
  }
  // a keyboard user who Tabs to a toolbar button can still operate it: Space opens the panel and does not dodge
  await page.waitForTimeout(1600);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 30 && !/^Craft/.test(await page.evaluate(() => document.activeElement?.textContent ?? '')); i += 1) await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.getByRole('dialog', { name: 'Crafting' }).waitFor({ timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  check((await page.getByRole('dialog', { name: 'Crafting' }).isVisible().catch(() => false)) && (await readTile(page)).anim !== 'dodge', 'satchel: Tab to the Craft toolbar button then Space opens crafting and does not dodge');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // M12-10: focus returns to the Leave world button after Esc or Stay by keyboard, so Enter reopens the dialog
  await openSettings(page);
  const leaveButton = page.getByTestId('leave-world-button');
  const onLeaveButton = (): Promise<boolean> => page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'leave-world-button');
  await leaveButton.focus();
  await page.keyboard.press('Enter');
  await dialog.waitFor({ timeout: 3000 });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => undefined);
  check(await onLeaveButton(), 'satchel: Esc in the Leave dialog returns focus to the Leave world button');
  await page.keyboard.press('Enter');
  check(await dialog.waitFor({ timeout: 3000 }).then(() => true).catch(() => false), 'satchel: Enter on the returned focus reopens the Leave dialog');
  await page.keyboard.press('Enter'); // focus starts on Stay
  await dialog.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => undefined);
  check(await onLeaveButton(), 'satchel: Stay by keyboard returns focus to the Leave world button');

  // leave with the satchel packed
  await leaveButton.click();
  await dialog.waitFor({ timeout: 3000 });
  check((await dialog.locator('[data-view="filled"]').count()) === 4, 'satchel: reopening the dialog shows the packed stacks as occupied');
  await dialog.getByTestId('leave-world-confirm').click();
  await page.waitForURL(/\/home/, { timeout: 20000 });
  const full = await headerSatchel(page);
  check(full.names.length === 4 && full.names.every((n) => !/empty/.test(n)) && /Branch/.test(full.names[0] ?? '') && /Primitive Axe/.test(full.names[3] ?? ''), `satchel: the directory header shows the four stacks (${full.names.join(' | ')})`);
  check(/4 of 4/.test(full.status), 'satchel: the header says how many slots are packed');
  await page.screenshot({ path: `${shotDir}/satchel-directory.png` });

  // world B: the unpack offer at the starting shore
  const worldB = await createWorldViaUi(page, `Satchel B ${Date.now().toString(36)}`, 2, 'public');
  if (!worldB) {
    check(false, 'satchel: world B created');
    return;
  }
  await waitReady(page);
  const roomB = server.rooms.get(worldB);
  const slotB = roomB ? [...roomB.slots.values()].find((s) => s.connection !== null) : undefined;
  if (!roomB || !slotB) {
    check(false, 'satchel: the in-process server has world B');
    return;
  }
  const button = page.getByTestId('satchel-button');
  await page.waitForFunction(() => document.querySelector('[data-testid="satchel-button"]')?.getAttribute('data-offer') === 'unpack', undefined, { timeout: 6000 }).catch(() => undefined);
  check((await button.getAttribute('data-offer')) === 'unpack' && /Unpack here/.test(await button.innerText()), 'satchel: at the starting shore the HUD offers "Unpack here"');
  check(/Your satchel has items/.test(await toastText(page)) || /Your satchel has items/.test(await page.getByRole('status', { name: 'Notifications' }).innerText().catch(() => '')), 'satchel: joining at a checkpoint with a packed satchel shows a one-time hint');
  check(!(await page.getByTestId('satchel-panel').isVisible().catch(() => false)), 'satchel: the panel does not open by itself');

  // a full bag refuses the unpack with a reason and keeps the stack
  roomB.grant(slotB.playerId, [{ itemId: 'wood_log', quantity: 9000 }, { itemId: 'stone', quantity: 9000 }, { itemId: 'branch', quantity: 9000 }, { itemId: 'iron_ingot', quantity: 9000 }]);
  await page.waitForTimeout(600);
  await button.click();
  await panel.waitFor({ timeout: 3000 });
  await panel.getByTestId('unpack-0').click();
  await panel.getByTestId('satchel-error').waitFor({ timeout: 6000 }).catch(() => undefined);
  check(/Not enough room in your bag/.test(await panel.getByTestId('satchel-error').innerText().catch(() => '')), 'satchel: unpacking into a full bag is refused with a reason');
  check((await panel.locator('[data-view="filled"]').count()) === 4, 'satchel: a refused unpack leaves the stack in the satchel');
  await page.screenshot({ path: `${shotDir}/satchel-panel-full-bag.png` });

  // make room (server test hook), then unpack all four
  emptyBag(roomB, slotB.playerId);
  await page.waitForTimeout(600);
  for (let i = 0; i < 4; i += 1) {
    await panel.getByTestId(`unpack-${i}`).click();
    await panel.locator(`[data-testid="satchel-slot-${i}"][data-view="empty"]`).waitFor({ timeout: 8000 }).catch(() => undefined);
  }
  check((await panel.locator('[data-view="empty"]').count()) === 4, 'satchel: all four stacks unpacked, the satchel panel is empty');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const bag = (await bagLabels(page)).join(' | ');
  check(/Branch, 5/.test(bag) && /Stone, 3/.test(bag) && /Iron Ingot, 2/.test(bag) && /Primitive Axe/.test(bag), `satchel: the unpacked stacks are in the bag (${bag})`);
  await page.screenshot({ path: `${shotDir}/satchel-world-b.png` });

  await openSettings(page);
  await page.getByTestId('leave-world-button').click();
  await dialog.waitFor({ timeout: 3000 });
  await dialog.getByTestId('leave-world-confirm').click();
  await page.waitForURL(/\/home/, { timeout: 20000 });
  const after = await headerSatchel(page);
  check(/Satchel empty/.test(after.status), `satchel: the directory header is empty after unpacking (${after.status})`);
  await ctx.close();
}

/** M12 on phones: the Leave dialog and the satchel panel fit the screen, scroll inside it, and keep 44 px targets clear of the touch controls. */
async function satchelMobile(browser: Browser, server: SmokeServer, portrait: boolean): Promise<void> {
  const label = portrait ? 'mobile-portrait' : 'mobile-landscape';
  const viewport = portrait ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  watchConsole(page, `${label}-satchel`);
  await registerFresh(page, `Phone Satchel ${portrait ? 'P' : 'L'}`);
  const tabY = async (): Promise<number> => Math.round((await page.getByTestId('tab-all').boundingBox())?.y ?? -1);
  const emptyHeader = await headerSatchel(page);
  const emptyTabY = await tabY();
  check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label}: the directory with the satchel strip has no horizontal scroll`);
  const worldId = await createWorldViaUi(page, `PhoneSatchel ${portrait ? 'p' : 'l'} ${Date.now().toString(36)}`, 2, 'public');
  if (!worldId) {
    check(false, `${label}: satchel world created`);
    return;
  }
  await waitReady(page);
  const room = server.rooms.get(worldId);
  const slot = room ? [...room.slots.values()].find((s) => s.connection !== null) : undefined;
  if (!room || !slot) {
    check(false, `${label}: the in-process server has the room`);
    return;
  }
  room.grant(slot.playerId, [
    { itemId: 'branch', quantity: 5 },
    { itemId: 'stone', quantity: 3 },
    { itemId: 'iron_ingot', quantity: 2 },
    { itemId: 'campfire_kit', quantity: 1 },
  ]);
  equipMainHand(room, slot.playerId, { itemId: 'primitive_axe', quantity: 1, durability: 40 });
  await page.waitForTimeout(600);
  const vp = page.viewportSize() ?? viewport;
  const within = (b: { x: number; y: number; width: number; height: number } | null): boolean => !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width + 0.5 && b.y + b.height <= vp.height + 0.5;
  const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

  // HUD button: reachable, 44 px, clear of the status stack and the touch controls
  const hudButton = page.getByTestId('satchel-button');
  const hb = await hudButton.boundingBox();
  check(within(hb) && !!hb && hb.height >= 44 && hb.width >= 44, `${label}: the Satchel button is on screen and >= 44px (${Math.round(hb?.width ?? 0)}x${Math.round(hb?.height ?? 0)})`);
  const stack = await page.locator('[class*="topRightStack"]').first().boundingBox().catch(() => null);
  check(!!hb && !(stack && overlaps(hb, stack)), `${label}: the Satchel button does not overlap the status and party stack`);
  for (const name of ['Interact', 'Attack']) {
    const tb = await page.getByRole('button', { name }).first().boundingBox().catch(() => null);
    check(!!hb && !(tb && overlaps(hb, tb)), `${label}: the Satchel button does not overlap the ${name} touch button`);
  }

  // the Leave dialog
  await page.getByRole('button', { name: 'Settings' }).first().tap();
  const leave = page.getByTestId('leave-world-button');
  await leave.scrollIntoViewIfNeeded();
  await leave.tap();
  const dialog = page.getByTestId('leave-dialog');
  await dialog.waitFor({ timeout: 3000 });
  check(within(await dialog.boundingBox()), `${label}: the Leave dialog fits the viewport`);
  const scroll = await dialog.evaluate((el) => {
    const body = el.querySelector('[class*="body"]');
    return { overflow: el.scrollHeight <= el.clientHeight + 1, bodyScrolls: !!body && getComputedStyle(body).overflowY === 'auto' };
  });
  check(scroll.overflow && scroll.bodyScrolls, `${label}: the dialog scrolls inside the viewport, not the page`);
  const small = await dialog.locator('button:visible').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { n: e.getAttribute('aria-label') ?? e.textContent ?? '', w: r.width, h: r.height }; }).filter((b) => b.w < 44 || b.h < 44));
  check(small.length === 0, `${label}: every dialog button is >= 44px${small.length ? ` (small: ${small.map((b) => `${b.n.slice(0, 20)} ${Math.round(b.w)}x${Math.round(b.h)}`).join(', ')})` : ''}`);
  for (const testid of ['leave-world-stay', 'leave-world-confirm']) {
    await page.getByTestId(testid).scrollIntoViewIfNeeded();
    check(within(await page.getByTestId(testid).boundingBox()), `${label}: ${testid} is reachable on screen`);
  }
  const kit = dialog.getByRole('button', { name: /Campfire Kit/ });
  await kit.scrollIntoViewIfNeeded();
  await kit.tap({ force: true });
  check(/Structure kits stay behind/.test(await dialog.getByTestId('satchel-refusal').innerText().catch(() => '')), `${label}: tapping a kit shows why it cannot be packed`);
  await dialog.getByRole('button', { name: /Branch/ }).first().tap();
  await dialog.getByTestId('pack-button').scrollIntoViewIfNeeded();
  await dialog.getByTestId('pack-button').tap();
  await satchelSettled(page, 'leave-dialog');
  await dialog.locator('[data-view="filled"]').first().waitFor({ timeout: 8000 }).catch(() => undefined);
  check((await dialog.locator('[data-view="filled"]').count()) === 1, `${label}: tapping Pack packs the selected stack`);
  await page.screenshot({ path: `${shotDir}/${label}-satchel-dialog.png` });
  await dialog.getByTestId('leave-world-stay').tap();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Close' }).first().tap();
  await page.waitForTimeout(250);

  // the satchel panel
  await hudButton.tap();
  const panel = page.getByTestId('satchel-panel');
  await panel.waitFor({ timeout: 3000 });
  check(within(await panel.boundingBox()), `${label}: the satchel panel fits the viewport`);
  const targets = await panel.locator('button:visible').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; }));
  check(targets.length >= 2 && targets.every((b) => b.w >= 44 && b.h >= 44), `${label}: the panel's Close and Unpack buttons are >= 44px`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label}: the panel has no horizontal scroll`);
  await page.screenshot({ path: `${shotDir}/${label}-satchel-panel.png` });
  await panel.getByTestId('unpack-0').tap();
  await panel.locator('[data-testid="satchel-slot-0"][data-view="empty"]').waitFor({ timeout: 8000 }).catch(() => undefined);
  check((await panel.locator('[data-view="empty"]').count()) === 4, `${label}: tapping Unpack empties the slot`);
  await panel.getByRole('button', { name: 'Close' }).tap();
  await page.waitForTimeout(250);

  // back at the directory the strip never moves the tabs
  await page.getByRole('button', { name: 'Settings' }).first().tap();
  await page.getByTestId('leave-world-button').scrollIntoViewIfNeeded();
  await page.getByTestId('leave-world-button').tap();
  await dialog.getByRole('button', { name: /Primitive Axe/ }).first().scrollIntoViewIfNeeded();
  await dialog.getByRole('button', { name: /Primitive Axe/ }).first().tap();
  await dialog.getByTestId('pack-button').scrollIntoViewIfNeeded();
  await dialog.getByTestId('pack-button').tap();
  await satchelSettled(page, 'leave-dialog');
  await dialog.locator('[data-view="filled"]').first().waitFor({ timeout: 8000 }).catch(() => undefined);
  await page.getByTestId('leave-world-confirm').scrollIntoViewIfNeeded();
  await page.getByTestId('leave-world-confirm').tap();
  await page.waitForURL(/\/home/, { timeout: 20000 });
  const filledHeader = await headerSatchel(page);
  check(filledHeader.names.some((n) => /Primitive Axe/.test(n)) && emptyHeader.names.every((n) => /empty/.test(n)), `${label}: the header shows the packed stack with a name (${filledHeader.names.join(' | ')})`);
  check((await tabY()) === emptyTabY, `${label}: the satchel strip does not move the tabs (${emptyTabY} -> ${await tabY()})`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${label}: the filled header has no horizontal scroll`);
  await page.screenshot({ path: `${shotDir}/${label}-satchel-directory.png` });
  await ctx.close();
}

/** M11-10: a full party of four (three allies) never sits under the touch buttons, in either phone orientation. */
async function partyLayout(browser: Browser, portrait: boolean): Promise<void> {
  const label = portrait ? 'mobile-portrait' : 'mobile-landscape';
  const viewport = portrait ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  watchConsole(page, `${label}-party`);
  await registerFresh(page, `Party Phone ${portrait ? 'P' : 'L'}`);
  const name = `Party4 ${portrait ? 'p' : 'l'} ${Date.now().toString(36)}`;
  await createWorldViaUi(page, name, 4, 'public');
  await waitReady(page);
  const guests: Awaited<ReturnType<Browser['newContext']>>[] = [];
  for (let i = 0; i < 3; i += 1) {
    const gctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
    guests.push(gctx);
    const g = await gctx.newPage();
    watchConsole(g, `${label}-party-guest${i}`);
    await signInGuest(g);
    await joinFromSheet(g, await findRow(g, name));
  }
  const list = page.getByRole('list', { name: 'Party' });
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Party"] li').length >= 3, undefined, { timeout: 15000 }).catch(() => undefined);
  const lb = await list.boundingBox();
  check((await list.locator('li').count()) === 3 && !!lb, `${label}: the party list shows three allies`);
  const vp = page.viewportSize() ?? viewport;
  check(!!lb && lb.x >= 0 && lb.x + lb.width <= vp.width && lb.y >= 0 && lb.y + lb.height <= vp.height, `${label}: the party list is inside the screen`);
  for (const button of ['Ability', 'Attack', 'Interact', 'Dodge']) {
    const bb = await page.getByRole('button', { name: button }).boundingBox();
    const overlap = !!lb && !!bb && lb.x < bb.x + bb.width && lb.x + lb.width > bb.x && lb.y < bb.y + bb.height && lb.y + lb.height > bb.y;
    check(!overlap, `${label}: the party list does not cover the ${button} button`);
  }
  await page.screenshot({ path: `${shotDir}/${label}-party-of-four.png` });
  for (const g of guests) await g.close();
  await ctx.close();
}

/** M6 + M10: two independent browsers share one listed world through the directory and the authoritative server. */
/** M13: each of the five templates loads solo with its own biome art, no flat-shape fallback textures and a clean console. */
async function biomeTemplates(): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    watchConsole(page, 'templates');
    await signInGuest(page);
    const expected: Record<string, { biome: string; groundSet: string }> = {
      hearth_isle: { biome: 'temperate', groundSet: 'base' },
      greenveil_isle: { biome: 'woodland', groundSet: 'base' },
      murkmire_isle: { biome: 'swamp', groundSet: 'murk' },
      frostglass_isle: { biome: 'frost', groundSet: 'frost' },
      cinder_isle: { biome: 'volcanic', groundSet: 'cinder' },
    };
    for (const [template, want] of Object.entries(expected)) {
      await page.goto(`${base}/play?mode=solo&seed=31&island=${template}&new=1`);
      await waitReady(page);
      const ds = await page.evaluate(() => ({ ...(document.querySelector('canvas') as HTMLCanvasElement).dataset }) as Record<string, string>);
      check(ds.biome === want.biome && ds.groundSet === want.groundSet, `${template}: biome ${ds.biome} and ground set ${ds.groundSet}`);
      check((ds.fallbackTextures ?? 'x') === '', `${template}: no fallback textures (${ds.fallbackTextures ?? 'missing hook'})`);
      if (template === 'murkmire_isle') check(Number(ds.hazards) >= 3, `murkmire has placed poison pools (${ds.hazards})`);
      if (template === 'cinder_isle') check(Number(ds.hazards) >= 3 && /^[dtb]+$/.test(ds.ventPhases ?? ''), `cinder has placed heat vents with phases (${ds.hazards}, ${ds.ventPhases ?? ''})`);
      await page.screenshot({ path: `${shotDir}/template-${template}.png` });
    }
  } finally {
    await browser.close();
  }
}

/**
 * M13 acceptance: a 5-island world is created from the directory (row and sheet say "5 islands"), then sailed end to end through
 * the travel panel in a 1-player world. The panel lists exactly the plan's other islands by their real names.
 */
async function archipelagoSail(browser: Browser, server: SmokeServer): Promise<void> {
  const { rollIslandPlan } = await import('@ashen/worldgen');
  const { ISLAND_TEMPLATE_BY_ID } = await import('@ashen/game-data');
  const { tileCenter } = await import('@ashen/game-core');
  let seed = 1;
  while (rollIslandPlan(seed).length !== 5) seed += 1;
  const plan = rollIslandPlan(seed);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  watchConsole(page, 'sail');
  await registerFresh(page, 'Sailor');
  await page.getByTestId('tab-create').click();
  await page.getByTestId('create-name').fill(`Sail ${Date.now().toString(36)}`);
  await page.getByTestId('create-cap').selectOption('1');
  await page.getByTestId('create-public').check();
  await page.getByTestId('create-seed').fill(String(seed));
  await page.getByTestId('create-submit').click();
  await page.waitForURL(/\/play\?world=/, { timeout: 15000 });
  const worldId = new URL(page.url()).searchParams.get('world') ?? '';
  await waitReady(page);
  const room = server.rooms.get(worldId);
  if (!room) throw new Error('room not loaded');
  const find = (): { id: string; islandId: string } => {
    for (const [islandId, sim] of Object.entries(room.host.world.islands)) {
      const id = Object.keys(sim.players)[0];
      if (id) return { id, islandId };
    }
    throw new Error('no player');
  };
  const teleport = (x: number, y: number): void => editPlayer(room, find().id, (p) => ({ ...p, position: { x, y } }));
  // a raft near the first shore; the client learns of it from the snapshot a reload brings
  const first = find();
  const gen = room.host.generated(first.islandId);
  const dock = gen?.metadata.dockTiles[0];
  if (!dock) throw new Error('no dock tile');
  const sim0 = room.host.world.islands[first.islandId];
  if (!sim0) throw new Error('no island');
  const raftId = `${first.islandId}:structure:900`;
  room.host.world = { ...room.host.world, islands: { ...room.host.world.islands, [first.islandId]: { ...sim0, structures: { ...sim0.structures, [raftId]: { id: raftId, structureId: 'raft_dock', ownerPlayerId: first.id, tile: dock, rotation: 0 } } } } };
  await page.reload();
  await waitReady(page);
  const visited: string[] = [];
  for (let i = 0; i < plan.length; i += 1) {
    const entry = plan[i];
    if (!entry) break;
    const name = ISLAND_TEMPLATE_BY_ID[entry.templateId].name;
    // the toast names the island before the scene has rebuilt, so wait for the canvas hook to show its biome
    await page.waitForFunction((b) => (document.querySelector('canvas') as HTMLCanvasElement | null)?.dataset.biome === b, ISLAND_TEMPLATE_BY_ID[entry.templateId].biome, { timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(300);
    const ds = await page.evaluate(() => ({ ...(document.querySelector('canvas') as HTMLCanvasElement).dataset }) as Record<string, string>);
    check(ds.biome === ISLAND_TEMPLATE_BY_ID[entry.templateId].biome && (ds.fallbackTextures ?? 'x') === '', `sail: island ${i + 1} ${name} renders its biome (${ds.biome}) with no fallbacks (${ds.fallbackTextures ?? 'missing hook'})`);
    visited.push(name);
    if (i === plan.length - 1) break;
    const here = find();
    const raft = Object.values(room.host.world.islands[here.islandId]?.structures ?? {}).find((s) => s.structureId === 'raft_dock');
    if (!raft) throw new Error(`no raft on ${here.islandId}`);
    const c = tileCenter(raft.tile.tx + 1, raft.tile.ty);
    teleport(c.x, c.y + 20);
    await page.waitForTimeout(900);
    await page.keyboard.press('e');
    const panel = page.getByRole('dialog', { name: 'Set sail' });
    await panel.waitFor({ timeout: 5000 });
    const listIds = (): Promise<(string | null)[]> => panel.locator('[data-island-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-island-id')));
    const others = plan.filter((_, k) => k !== i).map((p) => p.islandId);
    const finalId = plan[plan.length - 1]?.islandId;
    if (!room.host.world.knownIslandIds.includes(finalId ?? '')) {
      // the final dock gate is on (M14): the final island stays off the panel, with an uncharted hint, until two guardians fall
      const locked = await listIds();
      const lockedExpect = others.filter((id) => id !== finalId);
      check(JSON.stringify(locked) === JSON.stringify(lockedExpect), `sail: while locked, the panel lists only the charted islands (${locked.join(',')})`);
      check((await panel.getByTestId('travel-uncharted').count()) === 1, 'sail: an uncharted hint stands in for the locked final island');
      await page.screenshot({ path: `${shotDir}/sail-travel-locked.png` });
      // a real server path: the room unlocks the final dock exactly as M14 does when the second guardian falls
      check(room.unlockFinalIsland(), 'sail: the room unlocks the final island');
      await panel.locator(`[data-island-id="${finalId}"]`).waitFor({ timeout: 8000 }).catch(() => undefined);
    }
    const listed = await listIds();
    check(JSON.stringify(listed) === JSON.stringify(others), `sail: panel on island ${i + 1} lists the other ${others.length} islands in plan order (${(listed as string[]).join(',')})`);
    check((await panel.getByTestId('travel-uncharted').count()) === 0, 'sail: nothing uncharted once the final island is unlocked');
    if (i === 0) await page.screenshot({ path: `${shotDir}/sail-travel-panel.png` });
    const next = plan[i + 1];
    await panel.locator(`[data-island-id="${next?.islandId}"]`).getByRole('button').click();
  }
  check(visited.length === 5, `sail: sailed end to end through ${visited.join(' > ')}`);
  await page.goto(`${base}/home`);
  await page.getByTestId('tab-mine').click();
  const row = page.getByTestId('world-row').filter({ hasText: 'Sail ' }).first();
  await row.waitFor({ timeout: 10000 }).catch(() => undefined);
  check(/5 islands/.test(await row.getByTestId('world-islands').innerText().catch(() => '')), 'directory row shows "5 islands"');
  await ctx.close();
}

async function online(): Promise<void> {
  const { startServer } = await import('../apps/game-server/src/server');
  // shares ASHEN_DATA_DIR with `next start`: the web API writes the directory, the server reads it
  const server = await startServer({ port: Number(process.env.SMOKE_SERVER_PORT ?? 8787) });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    // SMOKE_FLOW=satchel runs only the M12 flows (faster while working on them)
    if (process.env.SMOKE_FLOW === 'sail') {
      await runFlow('archipelagoSail', () => archipelagoSail(browser, server));
      return;
    }
    if (process.env.SMOKE_FLOW === 'pressure') {
      // diagnostic: many phone and desktop worlds in a row, then the phone checkpoint flow (WebGL context pressure)
      for (let i = 0; i < Number(process.env.SMOKE_REPEAT ?? 3); i += 1) {
        await satchelFlow(browser, server);
        await checkpointMobile(browser, server, true);
      }
      return;
    }
    if (process.env.SMOKE_FLOW === 'checkpoint') {
      for (let i = 0; i < Number(process.env.SMOKE_REPEAT ?? 3); i += 1) await checkpointFlow(browser, server);
      return;
    }
    if (process.env.SMOKE_FLOW === 'checkpoint-mobile') {
      // diagnostic: repeat the phone checkpoint flow (SMOKE_REPEAT times) to hunt flaky rendering errors
      for (let i = 0; i < Number(process.env.SMOKE_REPEAT ?? 5); i += 1) await checkpointMobile(browser, server, true);
      return;
    }
    if (process.env.SMOKE_FLOW === 'satchel') {
      await satchelFlow(browser, server);
      await satchelMobile(browser, server, true);
      await satchelMobile(browser, server, false);
      return;
    }
    await guestCreateTab(browser);

    // account A creates a public world with a cap of 2 and enters it
    const worldName = `Smoke ${Date.now().toString(36)}`;
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageA = await ctxA.newPage();
    watchConsole(pageA, 'host');
    await registerFresh(pageA, 'Host Smoke');
    const worldId = await createWorldViaUi(pageA, worldName, 2, 'public');
    check(worldId.length > 0, `host creates a public world and enters it (${worldName})`);
    if (!worldId) return;
    await waitReady(pageA);
    check(!(await pageA.locator('body').innerText()).includes('Share code'), 'a public world shows no share code in game');
    await pageA.screenshot({ path: `${shotDir}/online-host.png` });

    // account B finds it in All worlds and joins
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageB = await ctxB.newPage();
    watchConsole(pageB, 'guest');
    await signInGuest(pageB);
    const rowB = await findRow(pageB, worldName);
    check(await rowB.isVisible().catch(() => false), 'a second account finds the listed world in All worlds');
    if (!(await rowB.isVisible().catch(() => false))) return;
    check((await rowB.getByTestId('world-owner').innerText()) === 'Host Smoke', 'the row shows the owner name');
    check(/\d\/2/.test(await rowB.getByTestId('world-players').innerText()), 'the row shows the players pill online/cap');
    check(/Open|Full/.test(await rowB.getByTestId('world-status').innerText()), 'the row shows a status pill with text');
    check((await rowB.getByTestId('world-progress').count()) === 0, 'no progress pill while objectives are null');
    await pageB.screenshot({ path: `${shotDir}/directory-all.png` });
    await joinFromSheet(pageB, rowB);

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
    await pageA.screenshot({ path: `${shotDir}/online-host-party.png` });
    await pageB.screenshot({ path: `${shotDir}/online-guest.png` });

    // cap: a third account sees the world turn Full (presence refreshes every 10 s) and is refused with the reason
    const ctxC = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageC = await ctxC.newPage();
    watchConsole(pageC, 'third');
    await signInGuest(pageC);
    const rowC = await findRow(pageC, worldName);
    let full = false;
    for (let i = 0; i < 12 && !full; i += 1) {
      full = (await rowC.getAttribute('data-status').catch(() => null)) === 'full';
      if (!full) {
        await pageC.waitForTimeout(2500);
        await pageC.getByTestId('world-refresh').click();
        await pageC.waitForTimeout(400);
      }
    }
    check(full, 'the world shows Full once both slots are online');
    if (full) {
      check(await rowC.getByTestId('world-join').isDisabled(), 'a full world has Join disabled');
      check(/World is full, 2\/2 players online/.test(await rowC.getByTestId('world-full-reason').innerText()), 'a full world says why Join is unavailable');
      await pageC.screenshot({ path: `${shotDir}/directory-full.png` });
    }
    await pageC.goto(`${base}/play?world=${encodeURIComponent(worldId)}`);
    await pageC.waitForURL(/\/home\?refused=/, { timeout: 15000 }).catch(() => undefined);
    const notice = await pageC.getByTestId('refused-notice').innerText().catch(() => '');
    check(/full|not joined/i.test(notice), `a refused hello returns to the directory with a message (${notice.slice(0, 60)})`);
    await ctxC.close();

    // My worlds: the host sees the checkpoint island, last played, and the world they created
    await pageA.goto(`${base}/home`);
    // the host left the game: the guest keeps playing and is told
    await pageB.waitForFunction(() => /lost connection|offline|left the expedition/i.test(document.body.innerText), undefined, { timeout: 8000 }).catch(() => undefined);
    const partyAfter = await partyB.innerText().catch(() => '');
    check(/offline|lost connection|left the expedition/i.test(`${partyAfter} ${await pageB.locator('body').innerText()}`), `guest is told when the host disconnects (${partyAfter.replace(/\s+/g, ' ').slice(0, 40)})`);
    await pageA.getByTestId('tab-mine').click();
    const mineRow = pageA.getByTestId('world-row').filter({ hasText: worldName }).first();
    await mineRow.waitFor({ timeout: 15000 }).catch(() => undefined);
    check((await mineRow.getByTestId('world-checkpoint').innerText().catch(() => '')).trim().length > 0, 'My worlds shows the checkpoint island');
    check(/played|not played yet/.test(await mineRow.getByTestId('world-last-played').innerText().catch(() => '')), 'My worlds shows last played');
    await pageA.screenshot({ path: `${shotDir}/directory-mine.png` });

    // private world: code shown after create, not listed, found by code and joined
    const privateName = `Hidden ${Date.now().toString(36)}`;
    await createWorldViaUi(pageA, privateName, 4, 'private');
    const code = (await pageA.getByTestId('created-code').innerText({ timeout: 10000 }).catch(() => '')).trim();
    check(/^[A-HJ-NP-Z2-9]{6}$/.test(code), `creating a private world shows its code (${code || 'none'})`);
    await pageA.getByTestId('tab-mine').click();
    const ownRow = pageA.getByTestId('world-row').filter({ hasText: privateName }).first();
    await ownRow.waitFor({ timeout: 10000 }).catch(() => undefined);
    check((await ownRow.getByTestId('world-code').innerText().catch(() => '')) === code, 'the owner sees the private code in My worlds');
    if (/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
      const ctxD = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const pageD = await ctxD.newPage();
      // the deliberate unknown-code lookup returns 404, which Chrome logs as a resource error
      watchConsole(pageD, 'code-join', /status of 404/);
      await signInGuest(pageD);
      const hiddenRow = await findRow(pageD, privateName, 2500);
      check(!(await hiddenRow.isVisible().catch(() => false)), 'a private world is not listed in All worlds');
      await pageD.getByTestId('world-filter').fill('');
      await pageD.getByTestId('code-toggle').click();
      await pageD.getByTestId('code-input').fill(code);
      await pageD.getByTestId('code-find').click();
      const found = pageD.getByTestId('world-row').filter({ hasText: privateName }).first();
      await found.waitFor({ timeout: 10000 }).catch(() => undefined);
      check(await found.isVisible().catch(() => false), 'Join with code finds the private world');
      if (await found.isVisible().catch(() => false)) {
        await joinFromSheet(pageD, found);
        check(/Online/.test(await pageD.locator('body').innerText()), 'joining with the code enters the private world');
      }
      await pageD.goto(`${base}/home`);
      await pageD.getByTestId('code-toggle').click();
      await pageD.getByTestId('code-input').fill('ZZZZZZ');
      await pageD.getByTestId('code-find').click();
      await pageD.getByTestId('code-error').waitFor({ timeout: 5000 }).catch(() => undefined);
      check(/No private world has that code/.test(await pageD.getByTestId('code-error').innerText().catch(() => '')), 'an unknown code shows the 404 message');
      await ctxD.close();
    }

    await runFlow('directoryMobile landscape', () => directoryMobile(browser, false));
    await runFlow('directoryMobile portrait', () => directoryMobile(browser, true));

    await ctxA.close();
    await ctxB.close();
    await runFlow('twoTabs', () => twoTabs(browser));
    await runFlow('checkpointFlow', () => checkpointFlow(browser, server));
    await runFlow('campfireFlow', () => campfireFlow(browser, server));
    await runFlow('checkpointMobile portrait', () => checkpointMobile(browser, server, true));
    await runFlow('checkpointMobile landscape', () => checkpointMobile(browser, server, false));
    await runFlow('satchelFlow', () => satchelFlow(browser, server));
    await runFlow('satchelMobile portrait', () => satchelMobile(browser, server, true));
    await runFlow('satchelMobile landscape', () => satchelMobile(browser, server, false));
    await runFlow('partyLayout portrait', () => partyLayout(browser, true));
    await runFlow('partyLayout landscape', () => partyLayout(browser, false));
    await runFlow('archipelagoSail', () => archipelagoSail(browser, server));
  } finally {
    await browser.close();
    await server.close();
  }
}

/**
 * M8 end-to-end: new world -> gather until something is craftable -> craft it from
 * the panel -> skills, map, settings -> reload and confirm the autosave kept the item.
 */
async function fullLoop(): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  watchConsole(page, 'full-loop');
  const started = Date.now();
  await signInGuest(page);
  await page.goto(`${base}/play?mode=solo&seed=12345&island=hearth_isle&new=1`);
  await waitReady(page);
  const prompt = page.locator('[class*="prompt"]').first();
  // the prompt element only exists near a node; a bare innerText() would auto-wait 30 s per step
  const promptText = async (): Promise<string> => ((await prompt.count()) > 0 ? (await prompt.innerText({ timeout: 500 }).catch(() => '')).trim() : '');
  const crafting = page.getByRole('dialog', { name: 'Crafting' });
  const craftable = (): ReturnType<Page['locator']> => crafting.locator('li[aria-label$=", craftable"]');

  const keys = ['d', 's', 'a', 'w', 'd', 'd', 's', 's', 'a', 'a', 'a', 'w', 'w', 'w', 'd', 'd', 'd', 'd'];
  let gathers = 0;
  let step = 0;
  let found: string | null = null;
  // budget: about 70 s of walking and gathering
  while (Date.now() - started < 70_000 && found === null) {
    const text = await promptText();
    if (text && !/Needs|Nothing left|Gathering/.test(text)) {
      await page.keyboard.press('e');
      await page.waitForFunction(() => !/Gathering/.test(document.querySelector('[class*="prompt"]')?.textContent ?? ''), undefined, { timeout: 6000 }).catch(() => undefined);
      await page.waitForTimeout(150);
      gathers += 1;
      if (gathers % 2 === 0) {
        await page.keyboard.press('c');
        await crafting.waitFor({ timeout: 2000 }).catch(() => undefined);
        const row = craftable().first();
        if ((await craftable().count()) > 0) found = (await row.getAttribute('aria-label'))?.replace(/, craftable$/, '') ?? null;
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(120);
      }
      continue;
    }
    const key = keys[step % keys.length] as string;
    step += 1;
    await page.keyboard.down(key);
    await page.waitForTimeout(220);
    await page.keyboard.up(key);
    await page.waitForTimeout(120);
  }
  check(gathers >= 2, `full loop: gathered from nodes (${gathers} harvests)`);
  check(found !== null, `full loop: a recipe became craftable (${found ?? 'none'})`);
  if (found === null) {
    await browser.close();
    return;
  }
  const row = craftable().first();
  await row.getByRole('button', { name: 'Craft', exact: true }).click();
  await page.waitForFunction((name) => new RegExp(`Crafted .*${name}`).test(document.querySelector('[aria-label="Notifications"]')?.textContent ?? ''), found, { timeout: 3000 }).catch(() => undefined);
  const toast = await page.getByRole('status', { name: 'Notifications' }).innerText().catch(() => '');
  check(/Crafted/.test(toast), `full loop: crafting from the panel confirms with a toast (${toast.replace(/\s+/g, ' ').slice(0, 50)})`);
  await page.getByRole('dialog', { name: 'Crafting' }).getByLabel('Find a recipe or ingredient').fill('zzzz');
  check(/No recipes match/.test(await crafting.innerText()), 'crafting panel shows the empty filter state');
  await crafting.getByRole('button', { name: 'Clear filters' }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  await page.keyboard.press('i');
  const inventory = page.getByRole('dialog', { name: 'Inventory' });
  await inventory.waitFor({ timeout: 2000 }).catch(() => undefined);
  // slot labels are "Name" for a single item and "Name, N" for stacks (slotLabel in Hotbar.tsx)
  const holds = (labels: string[]): boolean => labels.some((l) => l === found || l.startsWith(`${found},`));
  const labels = await inventory.locator('button[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  check(holds(labels), `full loop: crafted ${found} is in the inventory (${labels.filter((l) => !/empty slot|^Hotbar/.test(l)).join(' | ')})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  await page.keyboard.press('k');
  const skills = page.getByRole('dialog', { name: 'Skills' });
  await skills.waitFor({ timeout: 2000 }).catch(() => undefined);
  check(await skills.isVisible().catch(() => false), 'full loop: skills panel opens');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.keyboard.press('m');
  const map = page.getByRole('dialog', { name: 'Island map' });
  await map.waitFor({ timeout: 2000 }).catch(() => undefined);
  const mapText = await map.innerText({ timeout: 500 }).catch(() => '');
  check(await map.isVisible().catch(() => false) && !/Not yet charted/.test(mapText), `full loop: map opens and is charted after walking (${mapText.replace(/\s+/g, ' ').slice(-30)})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // autosave is debounced 4 s after the last mutation; reload without new=1 resumes the world
  await page.waitForTimeout(5000);
  await page.goto(`${base}/play?mode=solo&seed=12345&island=hearth_isle`);
  await waitReady(page);
  await page.keyboard.press('i');
  await inventory.waitFor({ timeout: 2000 }).catch(() => undefined);
  const after = await inventory.locator('button[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  check(holds(after), `full loop: ${found} survives reload through the IndexedDB save`);
  await page.screenshot({ path: `${shotDir}/full-loop-resume.png` });
  console.log(`full loop took ${Math.round((Date.now() - started) / 1000)} s`);
  await browser.close();
}

/**
 * M14: bosses render without a real fight. A page-side fixture (apps/web/src/game/boss/fixtureScript.ts) stands in for the server's
 * boss state, so every telegraph shape, the bar with phase pips, the echo bar and every lingering zone kind are put on screen and
 * read back from the canvas DOM hook (`data-boss-render`). The bar must clear the clock, vitals, buttons, hotbar and the touch
 * controls on a desktop and on phones in both orientations, and (M13-11) a stack of toasts must clear the move joystick.
 */
interface Box {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function hudBoxes(page: Page): Promise<Box[]> {
  // no named inner functions: tsx's keepNames would inject __name, which does not exist in the page
  return page.evaluate(() => {
    const found: [string, Element][] = [];
    for (const e of Array.from(document.querySelectorAll('[role="status"][aria-label^="Day"]'))) found.push(['clock', e]);
    for (const e of Array.from(document.querySelectorAll('[role="meter"][aria-label="Health"], [role="meter"][aria-label="Hunger"], [role="meter"][aria-label="Stamina"]'))) found.push(['vitals', e]);
    // every toolbar button along the top (whatever the online HUD adds), not a fixed list of names
    for (const e of Array.from(document.querySelectorAll('button'))) if (e.getBoundingClientRect().top < 70 && !e.closest('[data-testid="touch-controls"]')) found.push([`button ${(e.textContent ?? '').trim()}`, e]);
    for (const e of Array.from(document.querySelectorAll('[role="toolbar"][aria-label="Hotbar"]'))) found.push(['hotbar', e]);
    // the interaction prompt only exists while something is in reach; when it does, nothing may cover it
    for (const e of Array.from(document.querySelectorAll('[role="status"][class*="prompt"]'))) found.push(['prompt', e]);
    for (const e of Array.from(document.querySelectorAll('[class*="joystick"]')).slice(0, 1)) found.push(['joystick', e]);
    for (const e of Array.from(document.querySelectorAll('[data-testid="touch-controls"] button'))) found.push(['action button', e]);
    for (const e of Array.from(document.querySelectorAll('[role="status"][aria-label="Notifications"]'))) found.push(['toasts', e]);
    return found
      .map(([name, e]) => ({ name, r: e.getBoundingClientRect() }))
      .filter((f) => f.r.width > 0 && f.r.height > 0)
      .map((f) => ({ name: f.name, x: f.r.x, y: f.r.y, width: f.r.width, height: f.r.height }));
  });
}

async function bossRender(): Promise<void> {
  const { BOSS_FIXTURE_SOURCE } = await import('../apps/web/src/game/boss/fixtureScript');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const profiles: { label: string; viewport: { width: number; height: number }; mobile: boolean }[] = [
      { label: 'desktop', viewport: { width: 1280, height: 800 }, mobile: false },
      { label: 'phone portrait', viewport: { width: 390, height: 844 }, mobile: true },
      { label: 'phone landscape', viewport: { width: 844, height: 390 }, mobile: true },
    ];
    // one guest sign-in for the whole flow (the sign-in limit is 20 an hour per address): later profiles reuse its cookies
    let signedIn: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;
    for (const prof of profiles) {
      const label = `boss ${prof.label}`;
      const ctx = await browser.newContext({ ...(prof.mobile ? { ...devices['iPhone 13'], viewport: prof.viewport, deviceScaleFactor: 2 } : { viewport: prof.viewport }), ...(signedIn ? { storageState: signedIn } : {}) });
      const page = await ctx.newPage();
      watchConsole(page, label);
      if (!signedIn) {
        await signInGuest(page);
        signedIn = await ctx.storageState();
      }
      await page.goto(`${base}/play?mode=solo&seed=31&island=hearth_isle&new=1`);
      await waitReady(page);
      await page.evaluate(BOSS_FIXTURE_SOURCE);
      const setCase = async (name: string, extra: Record<string, unknown> = {}): Promise<void> => {
        await page.evaluate(([n, e]) => Object.assign(window as unknown as Record<string, unknown>, { __bossCase: n }, e), [name, extra] as const);
        await page.waitForTimeout(450);
      };
      const render = async (): Promise<{ bosses: number; telegraphs: number; zones: number; shapes: string }> =>
        JSON.parse(await page.evaluate(() => (document.querySelector('canvas') as HTMLCanvasElement).dataset.bossRender ?? '{}')) as { bosses: number; telegraphs: number; zones: number; shapes: string };

      // every telegraph shape is built once and drawn (chain and safe zone are a ring and a zone with their own look)
      const shapes: [string, string][] = [['line', 'line'], ['cone', 'cone'], ['ring', 'ring'], ['chain', 'ring'], ['zone', 'zone'], ['safe', 'zone'], ['pull', 'pull']];
      for (const [name, shape] of shapes) {
        await setCase(name);
        const r = await render();
        check(r.bosses === 1 && r.telegraphs === 1 && r.shapes === shape, `${label}: ${name} telegraph drawn as ${shape} (${JSON.stringify(r)})`);
        if (prof.label === 'desktop') await page.screenshot({ path: `${shotDir}/boss-telegraph-${name}.png` });
      }
      await setCase('line');
      const bar = page.getByTestId('boss-bar');
      check((await bar.count()) === 1, `${label}: one boss bar for a boss in whose arena you stand`);
      const text = (await bar.innerText()).replace(/\s+/g, ' ');
      check(/Thornback Matriarch/.test(text) && (prof.label === 'phone landscape' || /Guardian of Hearth Isle/.test(text)), `${label}: bar names the boss (and, outside landscape phones, its title) (${text})`);
      check((await page.locator('[data-testid="boss-bar"] ol li').count()) === 2, `${label}: two phase pips for a two-phase boss`);
      check(((await page.getByRole('meter', { name: 'Thornback Matriarch' }).getAttribute('aria-valuetext')) ?? '').includes('phase 1 of 2'), `${label}: bar meter says its phase`);
      await setCase('stagger');
      check((await bar.getAttribute('data-staggered')) === '1' && /staggered/i.test(await bar.innerText()), `${label}: a stagger shows the word, not only a colour`);
      await setCase('line', { __bossPhase: 1 });
      check((await bar.getAttribute('data-phase')) === '2', `${label}: phase change moves the current pip`);
      await setCase('echo');
      check((await bar.count()) === 2, `${label}: Warden and echo each get a bar`);
      check(/Echo of Thornback Matriarch/.test(await page.locator('[data-echo="1"]').innerText()), `${label}: the echo bar is labelled as an echo`);
      check((await page.locator('[data-echo="0"] ol li').count()) === 3, `${label}: three pips on the Warden`);
      await page.screenshot({ path: `${shotDir}/boss-bars-${prof.label.replace(' ', '-')}.png` });

      // layout: the bars clear everything else the HUD shows; toasts clear the joystick (M13-11)
      await page.evaluate(() => {
        const stack = document.querySelector('[role="status"][aria-label="Notifications"]');
        // a prompt the way the HUD draws one (its own module class, found from the stylesheet), so the toast stack is checked against it
        const rule = Array.from(document.styleSheets).flatMap((sh) => Array.from(sh.cssRules)).find((r) => r instanceof CSSStyleRule && /\.\w+_prompt$/.test(r.selectorText)) as CSSStyleRule | undefined;
        const host = document.querySelector('[class*="debug"]')?.parentElement;
        if (rule && host && !host.querySelector('[role="status"][class*="prompt"]')) {
          const d = document.createElement('div');
          d.className = rule.selectorText.replace(/^.*\./, '');
          d.setAttribute('role', 'status');
          d.setAttribute('data-fake-toast', '1');
          d.textContent = 'Tap Interact: Gather Young Tree';
          host.appendChild(d);
        }
        const toastRule = Array.from(document.styleSheets).flatMap((sh) => Array.from(sh.cssRules)).find((r) => r instanceof CSSStyleRule && /\.\w+_toast$/.test(r.selectorText)) as CSSStyleRule | undefined;
        for (const t of ['Matriarch defeated. Thorn Relic claimed.', 'A Gloam Mother stirs on Greenveil Isle.', 'Thorn Relic set in the gate (1 of 2).']) {
          const d = document.createElement('div');
          d.textContent = t;
          d.setAttribute('data-fake-toast', '1');
          d.className = toastRule ? toastRule.selectorText.replace(/^.*\./, '') : '';
          stack?.appendChild(d);
        }
      });
      const boxes = await hudBoxes(page);
      const barBox = await page.getByTestId('boss-bars').boundingBox();
      check(!!barBox && barBox.x >= 0 && barBox.x + barBox.width <= prof.viewport.width && barBox.y >= 0, `${label}: bar stack sits inside the viewport (${JSON.stringify(barBox)})`);
      if (barBox) {
        const hit = boxes.filter((b) => overlaps({ name: 'bars', ...barBox }, b));
        check(hit.length === 0, `${label}: bars cover no HUD element (${hit.map((b) => b.name).join(', ') || 'none'})`);
      }
      check(boxes.some((b) => b.name === 'prompt'), `${label}: an interaction prompt is on screen for the overlap checks (${boxes.map((b) => b.name).join("|")})`);
      const toast = boxes.find((b) => b.name === 'toasts');
      const blockers = boxes.filter((b) => b.name === 'joystick' || b.name === 'action button' || b.name === 'clock' || b.name.startsWith('button ') || b.name === 'hotbar' || b.name === 'vitals' || b.name === 'prompt');
      if (toast) {
        const hit = blockers.filter((b) => overlaps(toast, b));
        check(hit.length === 0, `${label}: three stacked toasts clear the joystick, the stamina bar, the prompt (when shown) and the HUD (${hit.map((b) => b.name).join(', ') || 'none'}; toast ${Math.round(toast.y)}-${Math.round(toast.y + toast.height)})`);
      }
      if (barBox) {
        for (const b of boxes.filter((x) => !['toasts'].includes(x.name))) check(b.x >= -1 && b.x + b.width <= prof.viewport.width + 1 && b.y + b.height <= prof.viewport.height + 1, `${label}: ${b.name} stays on screen with bars up`);
      }
      await page.evaluate(() => document.querySelectorAll('[data-fake-toast]').forEach((n) => n.remove()));

      if (prof.label === 'desktop') {
        // lingering zones: one set of objects per zone, all five kinds, and costumes per phase
        await setCase('zones');
        const z = await render();
        check(z.zones === 5, `zones: five lingering zone kinds drawn (${z.zones})`);
        await page.screenshot({ path: `${shotDir}/boss-zones.png` });
        await setCase('none');
        const gone = await render();
        check(gone.bosses === 0 && gone.zones === 0 && gone.telegraphs === 0, 'zones: everything is destroyed when the server stops sending it');
        check((await page.getByTestId('boss-bar').count()) === 0, 'bar: gone with the boss');
        await setCase('line', { __bossId: 'rime_colossus', __bossPhase: 0 });
        for (let phase = 0; phase < 3; phase += 1) {
          await setCase('stagger', { __bossId: 'rime_colossus', __bossPhase: phase });
          await page.screenshot({ path: `${shotDir}/boss-rime-phase${phase + 1}.png` });
        }
        for (const id of ['ember_wyrm', 'mire_hulk', 'verdant_stalker', 'ashen_warden', 'gloam_mother', 'drowned_marauder', 'hollow_colossus']) {
          await setCase('line', { __bossId: id, __bossPhase: 0 });
          const fb = await page.evaluate(() => (document.querySelector('canvas') as HTMLCanvasElement).dataset.fallbackTextures ?? '');
          check(!fb.includes(`boss_${id}`), `${id}: its art loaded (no flat fallback)`);
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}

await waitFor(base);
if (process.env.SMOKE_ONLY === 'boss') {
  await runFlow('bossRender', () => bossRender());
  console.log(problems.length === 0 ? '\nALL CHECKS PASSED' : `\n${problems.length} PROBLEM(S):\n- ${problems.join('\n- ')}`);
  process.exit(problems.length === 0 ? 0 : 1);
}
if (process.env.SMOKE_ONLY !== 'online') {
  await runFlow('authFlow', () => authFlow());
  await runFlow('guest sign-out desktop', () => guestSignOutDialog('guest sign-out (desktop)', { width: 1280, height: 800 }, false));
  await runFlow('guest sign-out phone', () => guestSignOutDialog('guest sign-out (phone)', { width: 390, height: 664 }, true));
}
const onlineOnly = process.env.SMOKE_ONLY === 'online';
if (!onlineOnly) {
  await runFlow('desktop', () => desktop());
  await runFlow('fullLoop', () => fullLoop());
  await runFlow('mobile landscape', () => mobile(false));
  await runFlow('mobile portrait', () => mobile(true));
  await runFlow('biomeTemplates', () => biomeTemplates());
  await runFlow('bossRender', () => bossRender());
}
if (process.env.SMOKE_ONLINE !== '0') await online();
console.log(problems.length === 0 ? '\nALL CHECKS PASSED' : `\n${problems.length} PROBLEM(S):\n- ${problems.join('\n- ')}`);
process.exit(problems.length === 0 ? 0 : 1);
