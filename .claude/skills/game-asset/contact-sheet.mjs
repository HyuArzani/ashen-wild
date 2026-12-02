// Lints SVG masters and renders them to one PNG contact sheet for visual review.
// Usage (from the repo root):
//   node .claude/skills/game-asset/contact-sheet.mjs <out.png> [--div=4] <file.svg>...
// --div is master size / in-game display size: 4 for world sprites and tiles, 2 for UI and item icons.
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const divArg = args.find((a) => a.startsWith('--div='));
const div = divArg ? Number(divArg.slice(6)) : 4;
const [out, ...files] = args.filter((a) => !a.startsWith('--'));
if (!out || !out.endsWith('.png') || files.length === 0 || !(div > 0)) {
  console.error('usage: contact-sheet.mjs <out.png> [--div=4] <file.svg>...');
  process.exit(2);
}

const BACKGROUNDS = ['#89916a', '#d8c9a0', '#52634a', '#20232b']; // grass, sand, forest floor, night/UI
const FORBIDDEN = [
  [/<script/i, 'script element'],
  [/<image/i, 'embedded raster image'],
  [/<text/i, 'text element'],
  [/<foreignObject/i, 'foreignObject'],
  [/<style/i, 'style element (use presentation attributes)'],
  [/(href|src)\s*=\s*["'](?!#)/i, 'external reference'],
  [/<(filter|mask|pattern)\b/i, 'filter, mask or pattern (slow to rasterise; use flat shapes)'],
];

let failed = false;
const cells = [];
for (const file of files) {
  const svg = readFileSync(file, 'utf8');
  const problems = [];
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!box) problems.push('viewBox must be "0 0 W H"');
  const w = box ? Number(box[1]) : 96;
  const h = box ? Number(box[2]) : 96;
  if (box && !new RegExp(`width="${w}"`).test(svg)) problems.push('width attribute must equal the viewBox width');
  if (box && !new RegExp(`height="${h}"`).test(svg)) problems.push('height attribute must equal the viewBox height');
  if (w % div !== 0 || h % div !== 0) problems.push(`viewBox ${w}x${h} is not a multiple of ${div}`);
  for (const [pattern, label] of FORBIDDEN) if (pattern.test(svg)) problems.push(label);
  if (/#000000|#000\b|"black"/i.test(svg)) problems.push('pure black (use a dark shade of the fill or #20232b)');
  if (!/^[a-z0-9_]+\.svg$/.test(basename(file))) problems.push('file name must be lowercase snake_case');
  if (svg.length > 6000) problems.push(`${svg.length} bytes; keep masters under 6000`);
  const colours = [...new Set((svg.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((c) => c.toLowerCase()))];
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${file}  ${w}x${h} -> ${w / div}x${h / div}  ${colours.length} colours`);
  for (const p of problems) console.log(`       - ${p}`);
  if (problems.length) failed = true;
  cells.push({ name: basename(file), uri: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, w, h });
}

const img = (c, scale) => `<img src="${c.uri}" width="${(c.w / div) * scale}" height="${(c.h / div) * scale}">`;
const html = `<body style="margin:0;padding:12px;background:#2b2a2e;font:12px sans-serif;color:#e7ddc5">
${cells
  .map(
    (c) => `<div style="margin-bottom:14px"><div>${c.name} &middot; display ${c.w / div}x${c.h / div} &middot; rows: 1x, 2.5x</div>
${[1, 2.5]
  .map(
    (s) => `<div style="display:flex;gap:6px;margin-top:4px">${BACKGROUNDS.map(
      (bg) => `<div style="background:${bg};padding:10px;display:flex;align-items:flex-end">${img(c, s)}</div>`,
    ).join('')}</div>`,
  )
  .join('')}</div>`,
  )
  .join('')}</body>`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ deviceScaleFactor: 2 });
await page.setContent(html);
await page.screenshot({ path: resolve(out), fullPage: true });
await browser.close();
console.log(`sheet: ${out}`);
process.exit(failed ? 1 : 0);
