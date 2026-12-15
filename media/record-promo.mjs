// Records media/promo.webm. Run it with: node media/record-promo.mjs
//
// It serves promo.html itself on 127.0.0.1:5195 and closes the server when it is
// done, so no stray port is left behind. promo.html embeds the demo in an iframe,
// so every frame of product footage is the live tool, not a mock-up.
//
// The reel opens on the product — no title card. It shows a pick landing in a
// Claude Code pane as the real clipboard text, then a full Edit pass: Instance vs
// Main component, ↑ to the parent, auto layout, radius uniform then per corner,
// fill, and the CSS rule really written to disk.
//
// Edit mode writes to a TEMP COPY of demo/loomwork.html, never to the file itself.
import { chromium } from 'playwright-core';
import { createApplyHandler } from '../bridge/apply.mjs';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const OUT = HERE;
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'element-picker-promo-'));
const SITE = path.join(WORK, 'loomwork.html');
const ORIG = path.join(REPO, 'demo/loomwork.html');
const VID = path.join(WORK, 'video');
const PORT = 5195;
const BASE = `http://127.0.0.1:${PORT}`;
const PICK = '[data-element-picker="panel"]';
const CARD = '.solution-card';
const TITLE = '.solution-card__title';
const TOTAL = 42; // seconds, used for the progress hairline

fs.copyFileSync(ORIG, SITE);
fs.mkdirSync(VID, { recursive: true });

// ------------------------------------------------------------- the server --
const apply = createApplyHandler({ root: WORK });
const server = http.createServer((req, res) => {
  if (apply(req, res)) return;
  const p = req.url.split('?')[0];
  const send = (file, type) => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(fs.readFileSync(file));
  if (p === '/loomwork.html') return void send(SITE, 'text/html; charset=utf-8');
  if (p === '/' || p === '/promo.html') return void send(path.join(HERE, 'promo.html'), 'text/html; charset=utf-8');
  if (p === '/element-picker.iife.js') return void send(path.join(REPO, 'templates/element-picker.iife.js'), 'text/javascript');
  if (p.startsWith('/fonts/')) {
    const n = path.basename(p);
    const f = path.join(REPO, 'demo/fonts', n);
    if (!/^[\w.-]+\.woff2$/.test(n) || !fs.existsSync(f)) return void res.writeHead(404).end();
    return void send(f, 'font/woff2');
  }
  res.writeHead(404).end('not found');
});
await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 2,
  permissions: ['clipboard-read', 'clipboard-write'],
  recordVideo: { dir: VID, size: { width: 1920, height: 1080 } },
});
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto(`${BASE}/promo.html`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
const inner = page.frames().find((f) => f.url().includes('loomwork'));
await inner.waitForSelector('[data-element-picker="toggle"]', { state: 'attached' });
await page.waitForTimeout(600);

// ---------------------------------------------------------------- helpers --
const t0 = Date.now();
const tick = () => page.evaluate((p) => window.promo.progress(p), Math.min(1, (Date.now() - t0) / 1000 / TOTAL));
const wait = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { await page.waitForTimeout(Math.min(120, end - Date.now())); await tick(); } };
const scene = async (n) => { await page.evaluate((x) => window.promo.scene(x), n); };
const caption = async (h) => { await page.evaluate((x) => window.promo.caption(x), h); };
const code = async (h) => { await page.evaluate((x) => window.promo.code(x), h); };
const chat = async (t) => { await page.evaluate((x) => window.promo.chat(x), t); };
const kb = async (v, ms) => { await page.evaluate(([a, b]) => window.promo.kenBurns(a, b), [v, ms]); };
const focus = async (fx, fy, s, ms) => { await page.evaluate(([a, b, c, d]) => window.promo.focus(a, b, c, d), [fx, fy, s, ms]); };
const blur = async () => { await inner.evaluate(() => document.activeElement && document.activeElement.blur()); await page.waitForTimeout(220); };

// Map a point inside the iframe document to page coordinates. The frame's own
// bounding box already carries the stage transform, whatever its origin.
async function mapPoint(sel, dx = 0.5, dy = 0.5, px = null) {
  const box = await page.evaluate(() => { const r = document.querySelector('.stage__frame').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  const el = await inner.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }, sel);
  if (!el) throw new Error('no element ' + sel);
  const scale = box[2] / 1360;
  const ix = px ? el[0] + px[0] : el[0] + el[2] * dx;
  const iy = px ? el[1] + px[1] : el[1] + el[3] * dy;
  return [box[0] + ix * scale, box[1] + iy * scale];
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
let cur = [960, 540];
async function glide(to, ms = 900) {
  const steps = Math.max(12, Math.round(ms / 28));
  const [x0, y0] = cur;
  for (let i = 1; i <= steps; i++) {
    const e = easeInOut(i / steps);
    const x = x0 + (to[0] - x0) * e, y = y0 + (to[1] - y0) * e;
    await page.mouse.move(x, y);
    await page.evaluate(([a, b]) => window.promo.cursor(a, b, true), [x, y]);
    await page.waitForTimeout(Math.round(ms / steps));
  }
  cur = to;
  await tick();
}
async function glideTo(sel, dx, dy, ms, px) { await glide(await mapPoint(sel, dx, dy, px), ms); }
async function clickHere() {
  await page.evaluate(() => window.promo.click());
  await page.mouse.down();
  await page.waitForTimeout(70);
  await page.mouse.up();
  await tick();
}
// Glide to a target, then re-map it just before pressing: the stage may still have
// been scaling, or the page scrolling, when the glide started.
async function clickOn(sel, dx = 0.5, dy = 0.5, ms = 800, px) {
  await glideTo(sel, dx, dy, ms, px);
  const exact = await mapPoint(sel, dx, dy, px);
  if (Math.hypot(exact[0] - cur[0], exact[1] - cur[1]) > 2) {
    await page.mouse.move(exact[0], exact[1]);
    await page.evaluate(([a, b]) => window.promo.cursor(a, b, true), exact);
    cur = exact;
    await page.waitForTimeout(90);
  }
  await clickHere();
}
const scrollTo = async (y) => { await inner.evaluate((v) => window.scrollTo({ top: v, behavior: 'smooth' }), y); };
const selected = async () => (await inner.textContent(`${PICK} .ep-title b`).catch(() => '')) || '';

const notes = [];
// Set a panel number field the way a person would: click it, replace, Enter.
async function setField(f, v) {
  const sel = `${PICK} input[data-f="${f}"]`;
  if (!(await inner.$(sel))) { notes.push(`field ${f}: absent`); return false; }
  await clickOn(sel, 0.5, 0.5, 320);
  await inner.fill(sel, String(v));
  await inner.press(sel, 'Enter');
  await wait(360);
  return true;
}
// Press a panel button. `done` is a selector that must exist afterwards; without
// it one press is enough. Blurring first matters: the panel re-renders on blur,
// which moves the button out from under the cursor.
async function press(action, v, done) {
  const sel = `${PICK} [data-action="${action}"]${v ? `[data-v="${v}"]` : ''}`;
  for (let i = 0; i < 3; i++) {
    await blur();
    if (!(await inner.$(sel))) { notes.push(`button ${action}${v ? ':' + v : ''}: absent`); return false; }
    await clickOn(sel, 0.5, 0.5, i ? 200 : 380);
    await wait(420);
    if (!done || (await inner.$(`${PICK} ${done}`))) return true;
  }
  notes.push(`button ${action}${v ? ':' + v : ''}: pressed, "${done}" never appeared`);
  return false;
}
// Click a page element and make sure the panel really landed on it.
async function selectOn(sel, want, dx = 0.5, dy = 0.5, ms = 800, px) {
  for (let i = 0; i < 3; i++) {
    await clickOn(sel, dx, dy, i ? 240 : ms, px);
    await page.waitForTimeout(350);
    if ((await selected()).includes(want)) return true;
  }
  notes.push(`selection ${want}: got "${await selected()}"`);
  return false;
}

// Every CSS rule in the page's <style> blocks, as written text.
const rulesOf = (html) => {
  const out = new Set();
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    for (const r of m[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.add((r[1].trim() + '{' + r[2].trim() + '}').replace(/\s+/g, ' '));
  }
  return out;
};

// ============================================================== 1. picking ==
// Straight onto the product: no title card.
await scene('stage');
await page.evaluate(() => window.promo.mark(true));
await kb(1.06, 10);
await wait(400);
await caption('Hover anything. <b>Element Picker</b> names it.');

// focus the iframe so the picker's shortcuts reach it, then turn on Pick mode
await clickOn('.hero__byline', 0.5, 0.5, 450);
await page.keyboard.press('Alt+Shift+X');
await wait(500);
await kb(1.02, 1600);
await scrollTo(1900);
await wait(650);
await glideTo('.pillar-card', 0.5, 0.26, 600);
await wait(500);

await caption('Click once — the reference is on your clipboard.');
await scrollTo(4500);
await wait(1000);
await clickOn(TITLE, 0.5, 0.5, 600);
await wait(700);

// ====================================================== 2. into Claude Code ==
// Quote what the picker really copied, not a mock-up of it.
let ref = (await page.evaluate(() => navigator.clipboard.readText().catch(() => ''))) || '';
ref = ref.trim();
await kb(0.9, 900);
await caption('Paste it into Claude Code.');
await wait(500);
await chat(ref || '[UI element]\n(clipboard unavailable)');
await wait(1100);
await page.evaluate(() => window.promo.type('soften these cards and give them more room', 22));
await wait(500);
await page.evaluate(() => window.promo.send());
await wait(700);
await chat('');
await wait(350);

// ================================================= 3. Edit: where it applies ==
await caption('Or change it yourself — <b>Edit</b>.');
await page.keyboard.press('Alt+Shift+E');
await wait(600);
await kb(1.02, 700);
await wait(750);
await selectOn(TITLE, 'solution-card__title', 0.5, 0.5, 800);
await inner.waitForSelector(`${PICK} [data-action="scope"]`);
await wait(450);

// Hold on the panel itself for the scope choice.
await focus(0.84, 0.5, 1.3, 850);
await wait(700);
const ctxLine = ((await inner.textContent(`${PICK} .ep-ctx`).catch(() => '')) || '').trim();
await caption(`<b>${ctxLine || 'an instance'}</b> — this one repeats.`);
await wait(1100);
await caption('<b>Instance</b> changes one. <b>Main component</b> changes all six.');
await wait(900);
await press('scope', 'all');
await focus(0.5, 0.5, 1.02, 800);
await wait(250);
await setField('fs', 34);
await wait(900);

// ================================================ 4. walk up to the parent ==
await caption('<b>↑</b> walks up to the card.');
await blur();
await page.keyboard.press('ArrowUp');
await wait(750);
const upTo = await selected();
await press('scope', 'all');
await wait(250);

// ==================================================== 5. Edit: auto layout ==
await caption('Auto layout — direction, gap, padding.');
await wait(350);
await press('dir', 'row');
await press('dir', 'column');
await setField('gap', 28);
await setField('pv', 44);
await wait(300);

// ========================================================= 6. Edit: radius ==
await caption('Radius — uniform, or one corner at a time.');
await wait(300);
await setField('radius', 4);
await wait(400);
await press('rad4', null, 'input[data-f="r1"]');
await setField('r1', 48);
await wait(450);

// =========================================================== 7. Edit: fill ==
await caption('Fill, stroke, type — live on the page.');
await wait(250);
await press('fill-add', null, '[data-sec="fill"] input[type="color"]');
await glideTo(`${PICK} [data-sec="fill"] input[type="color"]`, 0.5, 0.5, 650).catch(() => {});
await wait(300);
await inner.evaluate((sel) => {
  const i = document.querySelector(sel + ' [data-sec="fill"] input[type="color"]');
  if (!i) return;
  i.value = '#efe7ff';
  i.dispatchEvent(new Event('input', { bubbles: true }));
  i.dispatchEvent(new Event('change', { bubbles: true }));
}, PICK);
await wait(1000);

// ================================================ 8. what landed in the file ==
// Diff the file on disk against the original: the overlay quotes real bytes.
const before = rulesOf(fs.readFileSync(ORIG, 'utf8'));
const added = [...rulesOf(fs.readFileSync(SITE, 'utf8'))].filter((r) => !before.has(r));
const chosen =
  added.find((r) => /border-top-left-radius: ?48px/.test(r)) ||
  added.find((r) => /solution-card\{/.test(r)) ||
  added.find((r) => /solution-card/.test(r)) ||
  added[0] ||
  '';
const pretty = chosen
  ? chosen.replace(/^\s*([^{]+)\{\s*/, (_, sel) => '<em>' + sel.trim() + '</em> {\n  ')
      .replace(/;\s*/g, ';\n  ').replace(/\s*\}$/, '\n}')
      .replace(/: ([^;\n]+);/g, ': <i>$1</i>;')
  : '<em>.solution-card</em> {\n  gap: <i>28px</i>;\n  padding: <i>44px 36px</i>;\n  border-top-left-radius: <i>48px</i>;\n}';
await caption('Written into your source file, not just the browser.');
await code(pretty);
await wait(2400);
await code('');

// ================================================== 9. structure and undo ===
await caption('Duplicate, move, reorder — then <b>undo</b>, byte for byte.');
await wait(400);
await inner.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'smooth' }), CARD);
await wait(800);
await selectOn(CARD, 'solution-card', 0, 0, 500, [22, 22]);
await wait(300);
await page.keyboard.press('ControlOrMeta+d');
await wait(1100);
await page.keyboard.press('ControlOrMeta+z');
await wait(1000);
await caption('');
await wait(300);

// ================================================================ 10. end ===
await scene('end');
await page.evaluate(() => { window.promo.cursor(960, 540, false); window.promo.mark(false); });
await wait(2800);
await page.evaluate(() => window.promo.progress(1));
await wait(300);

console.log('clipboard reference bytes:', ref.length, '| first line:', ref.split('\n')[0]);
console.log('scope line seen in panel:', ctxLine || '(none)');
console.log('after ArrowUp selected:', upTo || '(none)');
console.log('rules added to the file:', added.length);
for (const r of added) console.log('   +', r.slice(0, 150));
console.log('overlay quoted:', chosen ? 'real rule' : 'FALLBACK');
console.log('missing controls:', notes.length ? notes.join(', ') : 'none');
console.log('page errors:', errs.length ? errs.join(' | ') : 'none');
console.log('elapsed s:', ((Date.now() - t0) / 1000).toFixed(1));

const video = page.video();
await ctx.close();
const src = await video.path();
fs.copyFileSync(src, path.join(OUT, 'promo.webm'));
console.log('video ->', path.join(OUT, 'promo.webm'), fs.statSync(path.join(OUT, 'promo.webm')).size, 'bytes');
await browser.close();
await new Promise((ok) => server.close(ok));
fs.rmSync(WORK, { recursive: true, force: true });
