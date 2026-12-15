// End-to-end: fixture page + picker (IIFE build) + bridge server + hook + MCP tools + apply server, in real Chrome.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createApplyHandler } from '../bridge/apply.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picker-test-'));
const env = { ...process.env, ELEMENT_PICKER_DIR: dir, ELEMENT_PICKER_PORT: '47399', ELEMENT_PICKER_NOTIFY: '0' };
const inbox = path.join(dir, 'inbox.jsonl');
let failed = 0;
const check = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail}`}`);
  if (!ok) failed++;
};
const readInbox = () => (fs.existsSync(inbox) ? fs.readFileSync(inbox, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const clearInbox = () => fs.rmSync(inbox, { force: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Static server for the fixture, served from a temp COPY that the apply handler (same origin) may write to.
const siteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'picker-site-'));
const siteFile = path.join(siteDir, 'index.html');
fs.copyFileSync(path.join(root, 'test/fixture.html'), siteFile);
const original = fs.readFileSync(siteFile, 'utf8');
const fileText = () => fs.readFileSync(siteFile, 'utf8');
const loomFile = path.join(siteDir, 'loomwork.html');
fs.copyFileSync(path.join(root, 'demo/loomwork.html'), loomFile);
const loomText = () => fs.readFileSync(loomFile, 'utf8');
const loomOriginal = loomText();
const apply = createApplyHandler({ root: siteDir });
const site = http.createServer((req, res) => {
  if (apply(req, res)) return;
  const p = req.url.split('?')[0];
  if (p === '/') return void res.writeHead(200, { 'content-type': 'text/html' }).end(fileText());
  // A copy of the Loomwork demo page (section 32). Edit mode writes to this copy, never to demo/loomwork.html.
  if (p === '/loomwork.html') return void res.writeHead(200, { 'content-type': 'text/html' }).end(fs.readFileSync(loomFile));
  // The Loomwork page's self-hosted OFL fonts, served from the repo so the fixture copy renders in its real faces.
  if (p.startsWith('/fonts/')) {
    const name = path.basename(p);
    const f = path.join(root, 'demo/fonts', name);
    if (!/^[\w.-]+\.woff2$/.test(name) || !fs.existsSync(f)) return void res.writeHead(404).end();
    return void res.writeHead(200, { 'content-type': 'font/woff2' }).end(fs.readFileSync(f));
  }
  if (p.startsWith('/lib/')) {
    const f = path.join(root, 'test/libraries', path.basename(p));
    if (!fs.existsSync(f)) return void res.writeHead(404).end();
    const type = f.endsWith('.css') ? 'text/css' : f.endsWith('.json') ? 'application/json' : 'text/html';
    return void res.writeHead(200, { 'content-type': type }).end(fs.readFileSync(f));
  }
  // Figma REST API mock (ELEMENT_PICKER_FIGMA_API): file AbC123, variables are Enterprise-only (403).
  // Thumbnails: the images API (variants) and image hosts (published thumbnail_url); {{BASE}} is this server.
  if (p === '/figma-api/v1/images/AbC123') {
    figmaTokensSeen.push(req.headers['x-figma-token'] ?? '');
    if (req.headers['x-figma-token'] !== FIGMA_TEST_TOKEN) return void res.writeHead(403).end('{}');
    imageApiCalls.push(new URL(req.url, url).searchParams.get('ids'));
    const api = fs.readFileSync(path.join(root, 'test/libraries/figma-api.json'), 'utf8').replaceAll('{{BASE}}', url);
    return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(JSON.parse(api)['/images']));
  }
  if (p.startsWith('/figma-img/')) {
    imageHits.push({ path: p, token: req.headers['x-figma-token'] ?? '' });
    return void res.writeHead(200, { 'content-type': 'image/png' }).end(TINY_PNG);
  }
  const figmaFile = /^\/figma-api\/v1\/files\/(AbC123|LoC456|UsE789)/.exec(p);
  if (figmaFile) {
    figmaTokensSeen.push(req.headers['x-figma-token'] ?? '');
    const json = { 'content-type': 'application/json' };
    if (req.headers['x-figma-token'] !== FIGMA_TEST_TOKEN) return void res.writeHead(403, json).end('{"status":403,"err":"Invalid token"}');
    const rest = p.slice(figmaFile[0].length);
    if (rest === '/variables/local') return void res.writeHead(403, json).end('{"status":403,"err":"Limited by Figma plan"}');
    const api = JSON.parse(fs.readFileSync(path.join(root, `test/libraries/figma-api${figmaFile[1] === 'AbC123' ? '' : `-${figmaFile[1]}`}.json`), 'utf8').replaceAll('{{BASE}}', url));
    return rest in api ? void res.writeHead(200, json).end(JSON.stringify(api[rest])) : void res.writeHead(404, json).end('{}');
  }
  if (p === '/element-picker.iife.js') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(fs.readFileSync(path.join(root, 'templates/element-picker.iife.js')));
  res.writeHead(404).end();
});
const until = async (fn, ms = 4000) => {
  for (let t = 0; t < ms; t += 50) {
    if (await fn()) return true;
    await wait(50);
  }
  return false;
};
const P = '[data-element-picker="panel"]';
const TG = '[data-element-picker="toggle"]';
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const url = `http://localhost:${site.address().port}/`;
// Libraries: Figma goes to the mock above; the token file lives in the temp dir, never in ~/.claude.
const FIGMA_TEST_TOKEN = 'figd_test_token_123456';
const figmaTokensSeen = [];
const imageApiCalls = [];
const imageHits = [];
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const tokenFile = path.join(dir, 'figma', 'figma-token');
delete process.env.FIGMA_TOKEN;
process.env.ELEMENT_PICKER_FIGMA_API = `${url}figma-api`;
process.env.ELEMENT_PICKER_FIGMA_TOKEN_FILE = tokenFile;

// Bridge as Claude Code would start it: MCP over stdio.
const bridge = spawn('node', [path.join(root, 'bridge/server.mjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
let out = '';
bridge.stdout.on('data', (d) => (out += d));
const rpc = async (id, method, params) => {
  bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  for (let i = 0; i < 100; i++) {
    const line = out.split('\n').find((l) => l.includes(`"id":${id},`));
    if (line) return JSON.parse(line);
    await wait(50);
  }
  throw new Error(`no reply to ${method}`);
};
await new Promise((r) => bridge.stderr.once('data', r)); // "receiving picks on …"

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log(`PAGEERROR ${e.message}`));
// Components, Libraries, the widget's icon buttons and the first-run card are hidden by default for now; these tests turn them on (section 30 checks the default).
await page.addInitScript((port) => (window.ElementPickerOptions = { bridge: `http://127.0.0.1:${port}`, components: true, help: true, libraries: true, icons: true, intro: true }), env.ELEMENT_PICKER_PORT);
await page.goto(url);

try {
  // 1. Picking off: the app works.
  await page.click('#count');
  check((await page.textContent('#count')) === 'Clicked 1', 'picking off: app button still works');

  // 2. Open the menu, start picking: it stays open; pick inside it → sent to the bridge.
  await page.click('#menuBtn');
  await page.keyboard.press('Alt+Shift+X');
  check(await page.$eval('#menu', (m) => m.classList.contains('open')), 'Alt+Shift+X leaves the open menu open');
  check(!(await page.evaluate(() => appEvents.some((e) => e.includes('X') || e.includes('Ⅹ')))), 'Alt+Shift+X is not seen by the app');
  const INTRO = '[data-element-picker="intro"]';
  check((await page.isVisible(INTRO)) && /Pick[\s\S]*copies a reference[\s\S]*Edit[\s\S]*saved to your code[\s\S]*Components[\s\S]*Figma/.test(await page.textContent(INTRO)), 'first activation: a short card explains Pick, Edit and Components', await page.textContent(INTRO));
  await page.click(`${INTRO} [data-ui="intro-ok"]`);
  check(!(await page.isVisible(INTRO)) && (await page.evaluate(() => localStorage.getItem('element-picker:intro'))) === 'done' && (await page.$eval('#menu', (m) => m.classList.contains('open'))), '"Got it" hides it for good (the open menu stays open)');
  await page.hover('#item');
  await page.click('#item');
  await wait(300);
  let picks = readInbox();
  check(picks.length === 1 && picks[0].text.includes('Element: <button class="item"> "Newest"'), 'pick is sent to the bridge', JSON.stringify(picks));
  check(picks[0]?.text.includes('Parent: div.menu.open — display block'), 'reference has a Parent line', picks[0]?.text);
  check(/Box: width \d/.test(picks[0]?.text ?? ''), 'reference has a Box line');
  check(await page.$eval('#menu', (m) => m.classList.contains('open')), 'menu still open after the pick');

  // 3. Hook: drains the inbox into additionalContext.
  const hookOut = execFileSync('node', [path.join(root, 'bridge/hook.mjs')], { env, input: '{}' }).toString();
  const ctxText = JSON.parse(hookOut).hookSpecificOutput?.additionalContext ?? '';
  check(ctxText.includes('[UI element]') && ctxText.includes('"Newest"'), 'hook adds the pick to the prompt');
  check(readInbox().length === 0, 'hook clears the inbox');
  check(execFileSync('node', [path.join(root, 'bridge/hook.mjs')], { env }).toString() === '', 'hook prints nothing when the inbox is empty');
  const clipNow = await page.evaluate(() => navigator.clipboard.readText());
  check(clipNow.includes('"Newest"'), 'sent pick is also on the clipboard');
  fs.writeFileSync(inbox, JSON.stringify({ text: clipNow, at: Date.now() }) + '\n');
  const pastedOut = execFileSync('node', [path.join(root, 'bridge/hook.mjs')], { env, input: JSON.stringify({ prompt: `fix this\n\n${clipNow.replace(/\n/g, '\r\n')}` }) }).toString();
  check(pastedOut === '' && readInbox().length === 0, 'hook skips a pick the user already pasted');

  // 4. Edit mode on a toolbar chip: click selects, ↑ selects the toolbar, fields edit live, Copy for Claude has the changes.
  await page.keyboard.press('Alt+Shift+E');
  await page.click('#count');
  check(await page.isVisible(P), 'Edit mode: click opens the design panel');
  // The two chips are instances of one "component" (same classes). Default: Instance; these tests edit the shared rule.
  const title = () => page.textContent(`${P} .ep-ctx`);
  const scopeLabels = await page.$$eval(`${P} [data-action="scope"]`, (bs) => bs.map((b) => b.textContent.trim()).join('|'));
  check((await title()) === 'Instance 1 of 2' && scopeLabels === 'Instance|Main component', 'scope switch: "Instance" first and on by default, then "Main component"', `${await title()} / ${scopeLabels}`);
  await page.click(`${P} [data-action="scope"][data-v="all"]`);
  check((await title()) === 'Main component · 2 instances', 'Main component: header says so', await title());
  await page.keyboard.press('ArrowUp');
  check(await page.$eval(`${P} [data-sec="layout"]`, (s) => s.dataset.kind === 'flex'), '↑ selects the flex parent: Auto layout fields');
  const gap = `${P} input[data-f="gap"]`;
  check((await page.inputValue(gap)) === '8', 'gap field shows 8');
  await page.focus('#field');
  await page.click(gap);
  check(!(await page.evaluate(() => appEvents.includes('field-blur'))), 'focusing the panel is invisible to the app');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  check((await page.$eval('.toolbar', (t) => getComputedStyle(t).gap)) === '19px', '↑ / Shift+↑ nudge the gap live (8 → 19px)');
  check(!(await page.evaluate(() => appEvents.some((e) => e.includes('Arrow')))), 'arrow keys in the panel are not seen by the app');
  await page.click(`${P} [data-action="between"]`);
  check((await page.$eval('.toolbar', (t) => getComputedStyle(t).justifyContent)) === 'space-between', 'Space between applies live');
  await page.keyboard.press('ArrowDown');
  const ph = `${P} input[data-f="ph"]`;
  await page.fill(ph, 'nonsense');
  check(await page.$eval(ph, (i) => i.classList.contains('bad')), 'invalid value is marked, not applied');
  await page.fill(ph, '20');
  await page.click(`${P} [data-action="copy"]`);
  await wait(300);
  picks = readInbox();
  const t = picks[0]?.text ?? '';
  check(t.includes('Layout changes tried live') && t.includes('gap 8px → 19px') && t.includes('justify-content normal → space-between'), 'Copy for Claude includes the parent changes', t);
  check(t.includes('this element: padding-left 10px → 20px'), 'Copy for Claude includes the element change', t);

  // 5. MCP tools read the same inbox.
  const init = await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  check(init.result?.serverInfo?.name === 'element-picker', 'MCP initialize');
  const list = await rpc(2, 'tools/list', {});
  check(list.result?.tools?.map((x) => x.name).join() === 'get_picked_elements,wait_for_pick', 'MCP tools/list');
  const got = await rpc(3, 'tools/call', { name: 'get_picked_elements', arguments: {} });
  check(got.result?.content?.[0]?.text.includes('gap 8px → 19px'), 'get_picked_elements returns the pick');
  const waiting = rpc(4, 'tools/call', { name: 'wait_for_pick', arguments: { timeout_seconds: 10 } });

  // 6. Reset reverts each element; Esc in a field leaves it, Esc again deselects — none of it reaches the app.
  await page.click(`${P} [data-action="reset"]`);
  await page.keyboard.press('ArrowUp');
  await page.click(`${P} [data-action="reset"]`);
  check((await page.$eval('.toolbar', (t) => getComputedStyle(t).gap)) === '8px', 'Reset restores the original layout');
  await page.click(gap);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  check((await page.isVisible(P)) && (await page.isVisible(`${P} .ep-hint`)) && !(await page.isVisible('[data-element-picker="sel"]')), 'Esc deselects; the panel stays open with "Select an element on the page"');
  check(!(await page.evaluate(() => appEvents.some((e) => e.includes('Escape')))), 'Esc in the panel is not seen by the app');
  await page.keyboard.press('Escape'); // leave Edit mode

  // 7. wait_for_pick resolves on the next pick.
  await page.keyboard.press('Alt+Shift+X');
  await page.hover('#menuBtn');
  await page.click('#menuBtn');
  const waited = await waiting;
  check(waited.result?.content?.[0]?.text.includes('"Menu"'), 'wait_for_pick returns the next pick');

  // 8. Outline follows scrolling.
  await page.keyboard.press('Alt+Shift+X');
  await page.hover('#count');
  const before = await page.$eval('[data-element-picker="box"]', (b) => b.getBoundingClientRect().top);
  await page.evaluate(() => window.scrollBy(0, 30));
  await wait(100);
  const after = await page.$eval('[data-element-picker="box"]', (b) => b.getBoundingClientRect().top);
  check(Math.round(before - after) === 30, 'outline follows the element on scroll', `${before} → ${after}`);
  await page.keyboard.press('Escape');

  // 9. Bridge down → clipboard.
  clearInbox();
  bridge.kill();
  await wait(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.keyboard.press('Alt+Shift+X');
  await page.hover('#count');
  await page.click('#count');
  await wait(500);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check(clip.includes('Element: <button class="chip" id') || clip.includes('Element: <button class="chip">'), 'bridge down: reference is copied instead', clip.slice(0, 80));
  check((await page.textContent('#count')) === 'Clicked 1', 'the picking click did not reach the app');

  // 10. Origins: a foreign website may not post picks.
  const b2 = spawn('node', [path.join(root, 'bridge/server.mjs')], { env, stdio: ['pipe', 'ignore', 'pipe'] });
  await new Promise((r) => b2.stderr.once('data', r));
  const post = (origin) =>
    fetch(`http://127.0.0.1:${env.ELEMENT_PICKER_PORT}/pick`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{"text":"x"}' }).then((r) => r.status);
  check((await post('https://evil.example')) === 403, 'foreign origin is refused');
  check((await post('null')) === 403, 'opaque origin "null" is refused');
  check((await post('http://localhost:3000')) === 204, 'localhost origin is accepted');
  b2.kill();

  // 11. The Pick / Edit switch.
  const seg = (m) => `[data-element-picker="toggle"] [data-mode="${m}"]`;
  const modes = () => page.evaluate(() => [document.documentElement.classList.contains('element-picking'), document.documentElement.classList.contains('element-editing')].join());
  const seen = [];
  await page.click(seg('pick'));
  seen.push(await modes());
  await page.click(seg('pick'));
  seen.push(await modes());
  await page.click(seg('edit'));
  seen.push(await modes());
  await page.click(seg('pick'));
  seen.push(await modes());
  await page.click(seg('pick'));
  seen.push(await modes());
  check(seen.join(' ') === 'true,false false,false false,true true,false false,false', 'switch segments toggle Pick / Edit', seen.join(' '));

  // 12. Edit mode saves to source: the temp copy of the fixture, through the same-origin apply handler.
  check(await until(() => fileText() === original), 'Reset put the file back after the earlier edits', fileText());
  await page.click(seg('edit'));
  await page.click('#count');
  const size = await page.textContent('[data-element-picker="size"]');
  check((await page.textContent('#count')) === 'Clicked 1' && (await page.isVisible('[data-element-picker="sel"]')) && /^\d+(\.\d)? × \d+(\.\d)?$/.test(size), 'Edit mode click selects without reaching the app', size);
  await page.keyboard.press('ArrowUp');
  check(await page.isVisible(`${P} [data-sec="layout"] .ep-al`), 'panel shows Auto layout for the flex toolbar');
  await page.fill(gap, '14');
  await page.keyboard.press('Enter');
  check((await page.$eval('.toolbar', (t) => getComputedStyle(t).gap)) === '14px', 'gap field updates the page live');
  check(await until(() => fileText().includes('.toolbar { display: flex; gap: 14px; align-items: center;')), 'gap is written into the .toolbar rule', fileText().split('\n')[4]);
  check(await until(() => page.$eval(`${P} .ep-status`, (s) => /^Saved to index\.html:5 ✓$/.test(s.textContent))), 'status shows "Saved to index.html:5 ✓"');
  await page.click(`${P} [data-action="align"][data-i="2"]`);
  check(await until(() => fileText().includes('.toolbar { display: flex; gap: 14px; align-items: flex-start;')), 'alignment grid writes align-items', fileText().split('\n')[4]);
  check(await until(() => fileText().includes('padding: 4px 12px; justify-content: flex-end; }')), 'a property the rule lacks is inserted (justify-content)', fileText().split('\n')[4]);
  await page.keyboard.press('ArrowDown');
  await page.fill(`${P} input[data-f="op"]`, '50');
  await page.keyboard.press('Enter');
  check(await until(() => fileText().includes('.chip { padding: 6px 10px; opacity: 0.5; }')), 'opacity is added to the .chip rule', fileText().split('\n')[5]);
  const scrubIcon = await page.$(`${P} [data-scrub="ph"]`);
  const ib = await scrubIcon.boundingBox();
  await page.mouse.move(ib.x + 5, ib.y + 5);
  await page.mouse.down();
  await page.mouse.move(ib.x + 11, ib.y + 5, { steps: 3 });
  await page.mouse.up();
  check((await page.$eval('#count', (c) => getComputedStyle(c).paddingLeft)) === '16px', 'dragging a field icon scrubs the value (10 → 16px)');
  check(await until(() => fileText().includes('.chip { padding: 6px 16px; opacity: 0.5; }')), 'scrub end writes padding into the shorthand', fileText().split('\n')[5]);
  await page.click(`${P} [data-action="reset"]`);
  await page.keyboard.press('ArrowUp');
  await page.click(`${P} [data-action="reset"]`);
  check(await until(() => fileText() === original), 'Reset restores the file text exactly', fileText());
  await page.keyboard.press('Escape');
  const afterEsc = [await page.isVisible(`${P} .ep-hint`), await modes()];
  await page.keyboard.press('Escape');
  check(afterEsc.join() === 'true,false,true' && (await modes()) === 'false,false' && !(await page.isVisible(P)), 'Esc deselects (panel stays, empty), Esc again leaves Edit mode and closes it', afterEsc.join());

  // 13. An element styled only by its style attribute: preview, nothing written.
  await page.keyboard.press('Alt+Shift+E');
  await page.click('#inl');
  await page.fill(`${P} input[data-f="ph"]`, '9');
  await page.keyboard.press('Enter');
  check(await until(() => page.$eval(`${P} .ep-status`, (s) => s.textContent.startsWith('Preview only'))), 'inline-styled element shows "Preview only"');
  check((await page.$eval('#inl', (p) => getComputedStyle(p).paddingLeft)) === '9px' && fileText() === original, '…previews live and leaves the file alone');
  await page.click(`${P} [data-action="reset"]`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.scrollTo(0, 0));

  // 14. Overlays stay open while editing inside them.
  await page.click('#menuBtn');
  await page.keyboard.press('Alt+Shift+E');
  await page.click('#item');
  const op = `${P} input[data-f="op"]`;
  await page.click(op);
  await page.keyboard.type('80');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  const menuOpen = await page.$eval('#menu', (m) => m.classList.contains('open'));
  await page.click(`${P} [data-action="reset"]`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  check(menuOpen && (await page.$eval('#menu', (m) => m.classList.contains('open'))), 'overlay stays open while selecting and editing inside it');

  // 15. The apply server refuses foreign pages, other content types and paths outside its root.
  const applyUrl = `${url}__element-picker/apply`;
  const applyPost = (origin, body, type = 'application/json') =>
    fetch(applyUrl, { method: 'POST', headers: { origin, 'content-type': type }, body: JSON.stringify(body) }).then(async (r) => [r.status, await r.text()]);
  const edit = { file: '/', styleIndex: 0, selector: '.chip', occurrence: 0, prop: 'opacity', value: '0.1' };
  check((await applyPost('https://evil.example', edit))[0] === 403 && fileText() === original, 'apply: foreign Origin → 403');
  check((await applyPost('http://localhost:3000', edit, 'text/plain'))[0] === 415, 'apply: non-JSON content type is refused');
  const trav = await applyPost('http://localhost:3000', { ...edit, file: '/../../etc/passwd' });
  const trav2 = await applyPost('http://localhost:3000', { ...edit, file: '/%2e%2e/%2e%2e/etc/passwd' });
  check(trav[0] === 403 && trav2[0] === 403 && /outside/.test(trav[1]), 'apply: path traversal is rejected', trav.join(' '));
  check((await applyPost('http://localhost:3000', { ...edit, file: '/fixture.js' }))[0] === 403, 'apply: only .css / .html files');
  check((await applyPost('http://localhost:3000', { ...edit, value: '1; color: red' }))[0] === 400 && fileText() === original, 'apply: values that could break out of the declaration are refused');

  // 16. Multi-select: Shift+click adds; an edit goes to every selected element.
  await page.keyboard.press('Alt+Shift+E');
  await page.click('#count');
  await page.click('#menuBtn', { modifiers: ['Shift'] });
  check((await page.textContent(`${P} .ep-title b`)) === '2 selected' && (await page.isVisible('[data-element-picker="sel2"]')), 'Shift+click adds to the selection: "2 selected", two outlines');
  const twoOps = () => page.evaluate(() => [count, menuBtn].map((b) => getComputedStyle(b).opacity).join());
  await page.fill(`${P} input[data-f="op"]`, '40');
  const live2 = await twoOps();
  await page.keyboard.press('Escape');
  check(live2 === '0.4,0.4' && (await twoOps()) === '1,1', 'an edit applies to each selected element (Esc reverts each)', live2);

  // 17. Shift+A wraps the two chips in a new auto-layout frame — in the page and in the file; undo / redo.
  await page.keyboard.press('Shift+A');
  const wrappedHtml = '<div class="auto-layout-1"><button class="chip" id="count">Clicked 0</button><button class="chip" id="menuBtn">Menu</button></div><input id="field">';
  check(await until(() => fileText().includes(wrappedHtml)), 'Shift+A wraps the chips in <div class="auto-layout-1"> in the file', fileText().split('\n').find((l) => l.includes('toolbar"')));
  check(/\n  \.auto-layout-1 \{ display: flex; flex-direction: row; gap: 8px; align-items: [a-z-]+; \}\n<\/style>/.test(fileText()), '…and adds its rule to the <style> block', fileText().slice(0, 700));
  check(await until(async () => (await page.$eval('#count', (c) => c.parentElement.className)) === 'auto-layout-1' && (await page.isVisible(`${P} [data-sec="layout"] .ep-al`))), 'the new frame is selected with Auto layout ready');
  await page.fill(gap, '12');
  await page.keyboard.press('Enter');
  check(await until(() => fileText().includes('.auto-layout-1 { display: flex; flex-direction: row; gap: 12px;')), 'editing the new frame saves to its new rule');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), 'undo ×2 restores the file byte-for-byte', fileText());
  check(await until(() => page.$eval('#count', (c) => c.parentElement.className === 'toolbar')), '…and unwraps the page');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  check(await until(() => fileText().includes(wrappedHtml)), 'redo wraps again');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), 'undo again: original file');

  // 18. Instances: "Feature · 3 instances"; "Only this one" gives the element a modifier class and its own rule.
  await page.click('.feature >> nth=1');
  check((await page.textContent(`${P} .ep-title b`)) === 'Feature' && (await page.textContent(`${P} .ep-ctx`)) === 'Instance 2 of 3', 'header names the component and which instance this is', await page.textContent(`${P} .ep-ctx`));
  await page.click(`${P} [data-action="scope"][data-v="one"]`);
  await page.fill(`${P} input[data-f="ph"]`, '20');
  await page.keyboard.press('Enter');
  check(await until(() => fileText().includes('<div class="feature feature--2" data-component="Feature">B</div>') && fileText().includes('\n  .feature.feature--2 { padding: 4px 20px; }\n')), '"Only this one" adds feature--2 in the HTML and a .feature.feature--2 rule', fileText());
  check((await page.$eval('.feature', (f) => getComputedStyle(f).paddingLeft)) === '4px', '…and leaves the other instances alone');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && !(await page.$('.feature--2'))), 'undo removes the modifier from file and page');

  // 19. "Main component": the shared rule, previewed on every instance.
  await page.click('.feature >> nth=0');
  await page.click(`${P} [data-action="scope"][data-v="all"]`);
  check((await page.textContent(`${P} .ep-ctx`)) === 'Main component · 3 instances', 'Main component header');
  await page.fill(`${P} input[data-f="ph"]`, '8');
  await page.keyboard.press('Enter');
  const pads = await page.$$eval('.feature', (fs) => fs.map((f) => getComputedStyle(f).paddingLeft).join());
  check(pads === '8px,8px,8px', 'Main component: every instance previews the change', pads);
  check(await until(() => fileText().includes('.feature { padding: 4px 8px; border: 1px solid #ccc; }')), '…and the shared .feature rule is saved');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await page.$$eval('.feature', (fs) => fs.map((f) => getComputedStyle(f).paddingLeft).join())) === '4px,4px,4px'), 'undo reverts the rule and the previews');

  // 20. Delete removes a static element from the page and the file; undo brings it back.
  await page.click('.feature >> nth=2');
  await page.keyboard.press('Delete');
  check(await until(async () => !fileText().includes('>C</div>') && (await page.$$('.feature')).length === 2), 'Delete removes the element from file and page');
  check(fileText().includes('B</div>\n  </div>'), '…with its line', fileText().slice(fileText().indexOf('features">'), fileText().indexOf('<div id="gen"')));
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await page.$$('.feature')).length === 3), 'undo restores it');

  // 21. Script-generated elements: preview only.
  await page.click('#gen .g >> nth=0');
  await page.click(`${P} [data-action="scope"][data-v="one"]`);
  await page.fill(`${P} input[data-f="op"]`, '50');
  await page.keyboard.press('Enter');
  check(await until(() => page.$eval(`${P} .ep-status`, (s) => s.textContent.startsWith('Preview only') && s.textContent.includes('generated by script'))), 'generated element: "Only this one" is Preview only');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Delete');
  check(await until(() => page.$eval('[data-element-picker="toast"]', (t) => t.textContent.startsWith('Preview only'))) && fileText() === original && (await page.$$('#gen .g')).length === 1, 'generated element: Delete is Preview only, file untouched');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => (await page.$$('#gen .g')).length === 2), 'undo puts the generated element back');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // 22. The server refuses a path that doesn't match the source.
  const struct = (body) => fetch(applyUrl, { method: 'POST', headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: JSON.stringify({ file: '/', ...body }) }).then((r) => r.json());
  const bad1 = await struct({ op: 'delete', targets: [{ path: [{ tag: 'div', i: 0 }, { tag: 'span', i: 0 }], cls: '', id: '' }] });
  const bad2 = await struct({ op: 'delete', targets: [{ path: [{ tag: 'div', i: 0 }, { tag: 'button', i: 0 }], cls: 'chip on', id: 'count' }] });
  check(!bad1.ok && !bad2.ok && fileText() === original, 'structural edit with a mismatched path or class is refused', `${bad1.reason} / ${bad2.reason}`);

  // 23. Inside a component: Instance mode changes only this instance; Main component mode changes every instance.
  await page.keyboard.press('Alt+Shift+E');
  const tags = () => (fileText().match(/<span class="tag">new<\/span>/g) ?? []).length;
  const domTags = () => page.$$eval('.card .tag', (t) => t.length);
  await page.click('.card >> nth=1 >> .tag');
  check((await page.textContent(`${P} .ep-ctx`)) === 'In Card · Instance 2 of 3', 'a child of an instance: header says "In Card · Instance 2 of 3"', await page.textContent(`${P} .ep-ctx`));
  await page.keyboard.press('Delete');
  check(await until(async () => tags() === 2 && (await domTags()) === 2 && fileText().includes('<h4>Two</h4><p class="sub">b</p></li>')), 'Instance mode: Delete removes the child from this instance only (file and page)');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await domTags()) === 3), 'undo restores it');

  await page.click('.card >> nth=1 >> .tag');
  await page.click(`${P} [data-action="scope"][data-v="all"]`);
  check((await page.textContent(`${P} .ep-ctx`)) === 'In Card · Main component · 3 instances', 'switched to Main component');
  await page.keyboard.press('Delete');
  check(await until(async () => tags() === 0 && (await domTags()) === 0), 'Main component: Delete from instance 2 removes the child in all 3 instances, in one write', fileText().slice(fileText().indexOf('<ul'), fileText().indexOf('</ul>')));
  check(fileText().includes('<li class="card" data-component="Card"><h4>One</h4><p class="sub">a</p></li>') && fileText().includes('<h4>Three</h4><p class="sub">c</p></li>'), '…and leaves the rest of each instance alone');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await domTags()) === 3), 'one undo restores all three, byte-for-byte');

  await page.click('.card >> nth=1 >> h4');
  await page.click('.card >> nth=1 >> .sub', { modifiers: ['Shift'] });
  await page.keyboard.press('Shift+A');
  const wrapsInFile = () => (fileText().match(/<div class="auto-layout-1"><h4>/g) ?? []).length;
  check(await until(async () => wrapsInFile() === 3 && (await page.$$('.card > .auto-layout-1')).length === 3), 'Main component: Shift+A wraps the same children in all 3 instances', fileText().slice(fileText().indexOf('<ul'), fileText().indexOf('</ul>')));
  check((fileText().match(/\.auto-layout-1 \{/g) ?? []).length === 1, '…with one shared rule');
  check((await page.$eval('.card >> nth=1', (c) => c.firstElementChild.className)) === 'auto-layout-1' && (await page.isVisible(`${P} [data-sec="layout"] .ep-al`)), '…and selects the new frame in instance 2');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await page.$$('.auto-layout-1')).length === 0), 'undo unwraps all three');

  await page.evaluate(() => (document.querySelectorAll('.card .tag')[2].className = 'tag hot'));
  await page.click('.card >> nth=1 >> .tag');
  await page.keyboard.press('Delete');
  check(await until(() => page.$eval('[data-element-picker="toast"]', (t) => t.textContent.includes('different structure'))) && fileText() === original && (await domTags()) === 3, 'an instance with a different structure: refused, nothing changed', await page.textContent('[data-element-picker="toast"]'));
  await page.evaluate(() => (document.querySelectorAll('.card .tag')[2].className = 'tag'));
  await page.keyboard.press('Escape');

  // 24. Floating widget: light / dark theme and hiding the panel (Edit keeps working), both remembered.
  const themeOf = (role) => page.$eval(`[data-element-picker="${role}"]`, (e) => e.getAttribute('data-ep-theme'));
  const first = await themeOf('toggle');
  check(first === 'light', 'theme follows prefers-color-scheme (light here)', first);
  await page.click('[data-element-picker="toggle"] [data-ui="theme"]');
  await page.click('.feature >> nth=0');
  const bg = await page.$eval(P, (p) => getComputedStyle(p).backgroundColor);
  check((await themeOf('toggle')) === 'dark' && (await themeOf('panel')) === 'dark' && bg === 'rgb(17, 17, 17)', 'the sun / moon button switches widget and panel to dark (Framer #111)', bg);
  await page.click('[data-element-picker="toggle"] [data-ui="theme"]');
  const bgLight = await page.$eval(P, (p) => getComputedStyle(p).backgroundColor);
  check((await themeOf('panel')) === 'light' && bgLight === 'rgb(255, 255, 255)', '…and back to light (#fff)', bgLight);
  await page.click('[data-element-picker="toggle"] [data-ui="theme"]');

  const FAB = '[data-element-picker="fab"]';
  check(!(await page.isVisible(FAB)), 'the collapsed icon is hidden while the picker is expanded');
  await page.click(`${TG} [data-ui="collapse"]`);
  check(
    !(await page.isVisible(P)) && !(await page.isVisible(TG)) && !(await page.isVisible('[data-element-picker="toast"]')) && (await page.isVisible(FAB)) && (await page.isVisible('[data-element-picker="sel"]')),
    'collapse hides the widget, the panel and the toasts — only the round icon is left; the selection stays',
  );
  const fabBox = await page.$eval(FAB, (f) => { const r = f.getBoundingClientRect(); return [r.width, r.height, getComputedStyle(f).borderRadius, r.left < 40 && innerHeight - r.bottom < 40]; });
  check(fabBox[0] === 36 && fabBox[1] === 36 && fabBox[2] === '12px' && fabBox[3], 'the icon is a 36 px rounded square (12px radius) in the bottom-left corner', fabBox.join());
  await page.click('.feature >> nth=2');
  await page.keyboard.press('Delete');
  check(await until(() => !fileText().includes('>C</div>')), 'collapsed, Edit still works: Delete');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), '…and ⌘Z');
  await page.reload();
  await page.keyboard.press('Alt+Shift+E');
  await page.click('.feature >> nth=0');
  check((await themeOf('toggle')) === 'dark' && !(await page.isVisible(P)) && (await page.isVisible(FAB)), 'theme and collapse are remembered after a reload');
  await page.click(FAB);
  check((await page.isVisible(P)) && (await page.isVisible(TG)) && !(await page.isVisible(FAB)), 'clicking the icon restores the widget and the panel');
  await page.keyboard.press('Alt+Shift+H');
  check(!(await page.isVisible(P)) && !(await page.isVisible(TG)) && (await page.isVisible(FAB)), 'Alt+Shift+H collapses everything');
  await page.keyboard.press('Alt+Shift+H');
  check((await page.isVisible(P)) && (await page.isVisible(TG)), '…and Alt+Shift+H restores it');
  await page.keyboard.press('Escape');

  // 25. Libraries: attach tokens (Tokens Studio, W3C DTCG), a CSS file, a web page and a Figma file; use them in the panel.
  const libRow = (name) => page.$$eval(`${P} .ep-lib`, (ls, n) => ls.map((l) => l.textContent).find((t) => t.includes(n)) ?? '', name);
  const analyze = async (u) => {
    await page.fill(`${P} input[data-lib="url"]`, u);
    await page.click(`${P} [data-action="lib-analyze"]`);
  };
  await page.click('#count');
  await page.click(`${P} [data-action="libs-toggle"]`);
  check(await until(async () => (await libRow('This page')).includes('1 color · 1 spacing')), 'Libraries section: "This page" reads the :root variables', await libRow('This page'));
  await analyze(`${url}lib/tokens-studio.json`);
  check(await until(async () => (await libRow('tokens-studio.json')).includes('Tokens · 2 colors · 2 text · 2 spacing · 1 radius')), 'Tokens Studio JSON (sets, aliases): 2 colors · 2 text · 2 spacing · 1 radius', await libRow('tokens-studio.json'));
  await analyze(`${url}lib/tokens-dtcg.json`);
  check(await until(async () => (await libRow('tokens-dtcg.json')).includes('2 colors · 1 text · 2 spacing · 1 radius')), 'W3C DTCG tokens ($value, $type, {alias}, dimension objects)', await libRow('tokens-dtcg.json'));
  await analyze(`${url}lib/lib.css`);
  check(await until(async () => (await libRow('lib.css')).includes('CSS · 3 colors · 2 text · 1 spacing · 1 radius')), 'CSS file: custom properties sorted into colors, fonts, spacing, radius', await libRow('lib.css'));
  await analyze(`${url}lib/page.html`);
  check(await until(async () => (await libRow('Sample brand site')).includes('Web page · 3 colors · 1 text')), 'web page: its linked CSS variables, most-used colors and fonts', await libRow('Sample brand site'));

  await analyze('https://www.figma.com/design/AbC123/Acme-DS?node-id=0-1');
  check(await until(() => page.isVisible(`${P} input[data-lib="token"]`)), 'Figma without a token: the panel asks for one (password field)');
  await page.fill(`${P} input[data-lib="token"]`, FIGMA_TEST_TOKEN);
  await page.click(`${P} [data-action="lib-token"]`);
  check(await until(async () => (await libRow('Acme DS')).includes('Figma · 1 color · 1 text · 3 components')), 'Figma: styles (fills, type) and components via the REST API', await libRow('Acme DS'));
  check((await libRow('Acme DS')).includes('Enterprise plan'), '…variables 403 (plan) is skipped with a note');
  const mode = (fs.statSync(tokenFile).mode & 0o777).toString(8);
  check(fs.readFileSync(tokenFile, 'utf8').trim() === FIGMA_TEST_TOKEN && mode === '600', 'the token is saved with mode 0600', mode);
  const store = fs.readFileSync(path.join(siteDir, '.element-picker/libraries.json'), 'utf8');
  const listed = await fetch(`${url}__element-picker/libraries`).then((r) => r.text());
  check(!store.includes(FIGMA_TEST_TOKEN) && !listed.includes(FIGMA_TEST_TOKEN) && !(await page.content()).includes(FIGMA_TEST_TOKEN) && figmaTokensSeen.includes(FIGMA_TEST_TOKEN), 'the token is sent to Figma only: not stored with the libraries, not echoed, not in the page');
  check(JSON.parse(store).libraries.length === 5, 'libraries are kept in .element-picker/libraries.json');

  const libApi = (p, body, origin = url.slice(0, -1)) => fetch(`${url}__element-picker/library/${p}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  // Unpublished Figma files: local styles and components from the file itself, else the most-used values.
  const draft = await libApi('analyze', { url: 'https://www.figma.com/design/LoC456/Draft' }).then((r) => r.json());
  const dl = draft.library ?? draft;
  check(draft.ok && dl.colors?.some((c) => c.name === 'Brand/Teal' && c.value === '#008080') && !dl.colors?.some((c) => c.name === 'Remote/Red') && dl.text?.some((t) => t.name === 'Heading/H1' && t.fontSize === '32px') && dl.components?.map((c) => c.name).sort().join() === 'Button,Chip', 'Figma, unpublished file: local styles and components are read from the file', JSON.stringify(draft).slice(0, 300));
  const bare = await libApi('analyze', { url: 'https://www.figma.com/design/UsE789/Bare' }).then((r) => r.json());
  const bl = bare.library ?? bare;
  check(bare.ok && bl.colors?.[0]?.value === '#000000' && bl.colors.some((c) => c.value === '#ff0000') && !bl.colors.some((c) => c.value === '#ffffff') && bl.text?.[0]?.fontSize === '16px' && bl.notes?.some((n) => /uses most/.test(n)), 'Figma, no styles at all: the most-used colors and text settings, with a note', JSON.stringify(bare).slice(0, 300));
  await libApi('remove', { id: dl.id });
  await libApi('remove', { id: bl.id });

  await analyze('http://169.254.169.254/latest/meta-data');
  check(await until(async () => ((await page.textContent(`${P} .ep-liberr`).catch(() => '')) ?? '').includes('private network address')), 'a private / link-local URL is refused', await page.textContent(`${P} .ep-liberr`).catch(() => ''));
  const tenNet = await libApi('analyze', { url: 'http://10.0.0.7/tokens.json' }).then((r) => r.json());
  const fileUrl = await libApi('analyze', { url: 'file:///etc/passwd' }).then((r) => r.json());
  const foreign = await libApi('analyze', { url: `${url}lib/lib.css` }, 'https://evil.example');
  check(!tenNet.ok && /private/.test(tenNet.reason) && !fileUrl.ok && /http/.test(fileUrl.reason) && foreign.status === 403, 'server: 10/8, file:// and foreign origins are refused', `${tenNet.reason} / ${fileUrl.reason} / ${foreign.status}`);

  // Colors: off-library dot, swatch popover, var() written to source, token name shown.
  const chipInstances = await page.$(`${P} [data-action="scope"][data-v="all"]`);
  if (chipInstances) await page.click(`${P} [data-action="scope"][data-v="all"]`);
  check(await page.isVisible(`${P} [data-sec="text"] .ep-cf .ep-off`), 'a color not in any library gets the off-library dot');
  await page.click(`${P} [data-sec="text"] [data-action="swatches"][data-for="tx"]`);
  check(await page.isVisible(`${P} .ep-pop .ep-pgh`) && (await page.$$(`${P} .ep-pop .ep-pg`)).length >= 4, 'the swatch popover lists colors grouped by library');
  await page.click(`${P} .ep-pop [data-action="pick-sw"][data-id="here"]`);
  check(await until(() => fileText().includes('.chip { padding: 6px 10px; color: var(--brand); }')), 'choosing a swatch writes var(--brand) into the rule', fileText().split('\n')[5]);
  const shown = await page.$eval(`${P} [data-sec="text"] input[data-k="hex"]`, (i) => [i.value, i.hasAttribute('data-tok')].join('|'));
  check(shown.endsWith('brand|true') && !(await page.$(`${P} [data-sec="text"] .ep-cf .ep-off`)), 'the field shows the token name and no off-library dot', shown);
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), 'undo puts the color back');

  // Text style: five properties in one saved edit; one undo.
  await page.selectOption(`${P} select[data-sel="ts"]`, { label: 'type/heading' });
  const tsDecls = ['font-family: Georgia, serif;', 'font-size: 20px;', 'font-weight: 700;', 'line-height: 1.4;', 'letter-spacing: 0.5px;'];
  check(await until(() => tsDecls.every((d) => fileText().split('\n')[5].includes(d))), 'a text style writes family, size, weight, line height and letter spacing', fileText().split('\n')[5]);
  check(await until(async () => (await page.$eval(`${P} select[data-sel="ts"]`, (s) => s.selectedOptions[0]?.textContent)) === 'type/heading'), '…and the dropdown shows it');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), 'one undo reverts the whole text style, byte-for-byte');

  // Spacing suggestions on gap.
  await page.click('#count');
  await page.keyboard.press('ArrowUp');
  await page.click(`${P} [data-action="suggest"][data-for="gap"]`);
  await page.click(`${P} .ep-pop [data-action="pick-sp"][data-id="here"]`);
  check(await until(() => fileText().includes('.toolbar { display: flex; gap: var(--space-md);')), 'a spacing suggestion writes gap: var(--space-md)', fileText().split('\n')[4]);
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), 'undo');

  // Component in the header; refresh and remove.
  await page.click('.feature >> nth=0');
  check(((await page.textContent(`${P} .ep-libcomp`).catch(() => '')) ?? '').includes('FeatureAcme DS'), 'the header shows the matching Figma component', await page.textContent(`${P} .ep-libcomp`).catch(() => ''));
  await page.click(`${P} .ep-lib:has-text("lib.css") [data-action="lib-remove"]`);
  check(await until(async () => !(await libRow('lib.css')) && JSON.parse(fs.readFileSync(path.join(siteDir, '.element-picker/libraries.json'), 'utf8')).libraries.length === 4), 'Remove detaches a library');
  await page.click(`${P} .ep-lib:has-text("tokens-dtcg.json") [data-action="lib-refresh"]`);
  check(await until(async () => (await libRow('tokens-dtcg.json')).includes('2 colors')) && (await until(() => page.$eval('[data-element-picker="toast"]', (t) => t.textContent.startsWith('Library updated')))), 'Refresh analyzes it again');
  await page.keyboard.press('Escape');
  // 26. Edit opens the panel with nothing selected; wider panel; blue component selection; Figma components.
  const SEL = '[data-element-picker="sel"]';
  const rowNames = () => page.$$eval(`${P} .ep-comp b`, (bs) => bs.map((b) => b.textContent));
  const groupNames = () => page.$$eval(`${P} .ep-cgh`, (hs) => hs.map((h) => h.textContent));
  check((await page.isVisible(`${P} .ep-hint`)) && (await page.isVisible(`${P} [data-action="comp-browse"]`)) && !(await rowNames()).length && (await page.isVisible(`${P} [data-sec="libs"]`)), 'nothing selected: the panel shows the hint, Libraries and a Browse components button (no list)', (await rowNames()).join());
  await page.keyboard.press('Escape');
  check(!(await page.isVisible(P)), 'leaving Edit closes the panel');
  await page.keyboard.press('Alt+Shift+E');
  check(await until(() => page.isVisible(`${P} .ep-hint`)), 'entering Edit opens the panel right away, with no selection');
  const width = await page.$eval(P, (p) => p.getBoundingClientRect().width);
  check(width >= 300 && width <= 330, 'the panel is about 312 px wide', width);

  await page.click('.feature >> nth=0');
  const blue = await page.evaluate(() => {
    const sel = document.querySelector('[data-element-picker="sel"]');
    const title = document.querySelector('[data-element-picker="panel"] .ep-title b');
    const probe = document.createElement('span');
    title.append(probe);
    probe.style.color = 'var(--ep-comp)';
    const comp = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(sel).outlineColor, getComputedStyle(sel.querySelector('i')).borderTopColor, getComputedStyle(title).color === comp ? 'comp blue' : getComputedStyle(title).color].join(' | ');
  });
  check(blue === 'rgb(13, 153, 255) | rgb(13, 153, 255) | comp blue', 'a component selection is blue like Edit: outline, handles and header (the header in the readable blue of the theme)', blue);

  await page.click('#count');
  check(await until(async () => (await groupNames())[0] === 'Suggested' && (await rowNames())[0] === 'Button'), 'a <button>: Button is the first suggestion', `${(await groupNames()).join()} / ${(await rowNames()).join()}`);
  await page.click('.card >> nth=0 >> h4');
  check(await until(async () => (await rowNames())[0] === 'Card'), 'an element inside a card: Card is suggested', (await rowNames()).join());
  check((await page.$$(`${P} .ep-comp`)).length <= 3 && !(await page.$(`${P} input[data-lib="cq"]`)) && (await page.isVisible(`${P} [data-action="comp-browse"]`)), 'the edit panel keeps only a Suggested strip (3 at most) and a Browse button — no full list or search');

  // Thumbnails: fetched by the apply server (published thumbnail_url, or the images API), cached, served from a local route.
  await page.click('#count');
  const btnRow = `${P} .ep-comp:has(b:text-is("Button"))`;
  check(await until(() => page.$eval(`${btnRow} .ep-thumb img`, (i) => i.complete && i.naturalWidth === 1).catch(() => false)), 'Button shows its thumbnail');
  const thumbSrc = await page.$eval(`${btnRow} .ep-thumb img`, (i) => i.src);
  const thumbRes = await fetch(thumbSrc);
  const thumbBody = Buffer.from(await thumbRes.arrayBuffer());
  check(thumbRes.status === 200 && thumbRes.headers.get('content-type') === 'image/png' && thumbBody.equals(TINY_PNG) && /\/__element-picker\/library\/thumb\?lib=/.test(thumbSrc), 'the thumbnail route serves the cached PNG', `${thumbRes.status} ${thumbSrc}`);
  const thumbsDir = path.join(siteDir, '.element-picker/thumbs');
  check(fs.existsSync(thumbsDir) && fs.readdirSync(thumbsDir).some((f) => f.endsWith('-5_0.png')), 'thumbnails are cached in .element-picker/thumbs/', fs.existsSync(thumbsDir) ? fs.readdirSync(thumbsDir).join() : 'none');
  check(imageHits.length > 0 && imageHits.every((h) => !h.token), 'image hosts never get the Figma token');
  await page.selectOption(`${btnRow} select[data-sel="cv"]`, '5:1');
  check(await until(() => page.$eval(`${btnRow} .ep-thumb img`, (i) => i.complete && i.naturalWidth === 1 && /5%3A1|5:1/.test(i.src)).catch(() => false)) && imageApiCalls.some((ids) => ids?.split(',').includes('5:1')), 'a variant: its thumbnail comes from the images API', imageApiCalls.join(' '));
  const missing = await fetch(`${url}__element-picker/library/thumb?lib=0123456789&node=9:9`);
  const badId = await fetch(`${url}__element-picker/library/thumb?lib=../x&node=1`);
  check(missing.status === 404 && badId.status === 400, 'the thumbnail route only serves the cache (404) and checks ids (400)', `${missing.status} ${badId.status}`);

  // Link: kept in .element-picker/component-map.json; the header shows it, also after a reload.
  await page.click(`${btnRow} [data-action="comp-link"]`);
  const mapFile = path.join(siteDir, '.element-picker/component-map.json');
  check(await until(() => fs.existsSync(mapFile) && JSON.parse(fs.readFileSync(mapFile, 'utf8')).links['button.chip']?.nodeId === '5:1'), 'Link saves button.chip → Button / Large (node 5:1) in component-map.json', fs.existsSync(mapFile) ? fs.readFileSync(mapFile, 'utf8') : 'none');
  const linked = JSON.parse(fs.readFileSync(mapFile, 'utf8')).links['button.chip'];
  check(linked.name === 'Button / Large' && linked.fileKey === 'AbC123' && linked.key === 'c2', '…with the file key, component key and name', JSON.stringify(linked));
  check(await until(async () => ((await page.textContent(`${P} .ep-libcomp`).catch(() => '')) ?? '').includes('Figma: Button / Large')), 'the header shows "Figma: Button / Large"', await page.textContent(`${P} .ep-libcomp`).catch(() => ''));
  await page.reload();
  await page.keyboard.press('Alt+Shift+E');
  await page.click('#count');
  check(await until(async () => ((await page.textContent(`${P} .ep-libcomp`).catch(() => '')) ?? '').includes('Figma: Button / Large')), 'the link is remembered after a reload');

  // Apply style: one change from the node JSON, through the normal apply path; one undo.
  if (await page.$(`${P} [data-action="scope"][data-v="all"]`)) await page.click(`${P} [data-action="scope"][data-v="all"]`);
  await page.selectOption(`${btnRow} select[data-sel="cv"]`, '5:1');
  const beforeApply = fileText();
  await page.click(`${btnRow} [data-action="comp-apply"]`);
  const wantCss = ['background-color: #0d99ff;', 'border-width: 1px;', 'border-style: solid;', 'border-color: #0066cc;', 'border-radius: 8px;', 'display: flex;', 'flex-direction: row;', 'gap: 6px;', 'padding: 8px 16px;', 'justify-content: center;', 'align-items: center;', 'box-shadow: 0px 2px 4px 0px #00000040;', 'font-family: Inter;', 'font-size: 14px;', 'font-weight: 600;', 'line-height: 20px;', 'color: #ffffff;'];
  const chipLine = () => fileText().split('\n').find((l) => l.includes('.chip {')) ?? '';
  check(await until(() => wantCss.every((d) => chipLine().includes(d))), 'Apply style writes the component’s CSS into the rule (longhands folded into shorthands)', chipLine());
  const applied = await page.$eval('#count', (c) => { const s = getComputedStyle(c); return [s.backgroundColor, s.borderTopLeftRadius, s.display, s.gap, s.paddingLeft, s.boxShadow, s.fontWeight, s.color].join(' | '); });
  check(applied === 'rgb(13, 153, 255) | 8px | flex | 6px | 16px | rgba(0, 0, 0, 0.25) 0px 2px 4px 0px | 600 | rgb(255, 255, 255)', '…and the page shows it', applied);
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === beforeApply), 'one ⌘Z undoes the whole component style, byte-for-byte');
  await page.click(`${btnRow} [data-action="comp-copy"]`);
  const compClip = await page.evaluate(() => navigator.clipboard.readText());
  check(compClip.includes('Button / Large') && compClip.includes('File key: AbC123') && compClip.includes('Node id: 5:1') && compClip.includes('Clicked'), 'Copy for Claude: name, file key, node id and the element', compClip.slice(0, 200));
  await page.keyboard.press('Escape');

  // 27. Move elements (static HTML): keyboard, panel, drag, duplicate; one write and one undo step each.
  const order = () => page.$$eval('.features > .feature', (fs) => fs.map((f) => f.textContent).join(''));
  const fileOrder = () => ['A', 'B', 'C'].map((x) => [x, fileText().indexOf(`>${x}</div>`)]).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1]).map(([x]) => x).join('');
  const selIs = (sel) => page.evaluate((s) => {
    const a = document.querySelector('[data-element-picker="sel"]').getBoundingClientRect();
    const b = document.querySelector(s).getBoundingClientRect();
    return Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1;
  }, sel);
  const toast = () => page.textContent('[data-element-picker="toast"]');
  check(fileText() === original, 'the file is back to the original before moving');
  await page.click('.feature >> nth=0');
  if (await page.$(`${P} [data-action="scope"][data-v="one"]`)) await page.click(`${P} [data-action="scope"][data-v="one"]`);
  await page.keyboard.press('Alt+ArrowRight');
  check(await until(async () => (await order()) === 'BAC' && fileOrder() === 'BAC'), 'Alt+→ moves an element after its next sibling, in the page and the file', `${await order()} / ${fileOrder()}`);
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await order()) === 'ABC'), 'undo restores the file byte-for-byte');
  check(!(await page.$(`${P} [data-action="mv-down"], ${P} [data-action="dup"], ${P} .ep-arr`)), 'no Move / Duplicate button row in the Edit header (keyboard only)');
  await page.keyboard.press('Alt+ArrowDown');
  check(await until(async () => (await order()) === 'BAC' && fileOrder() === 'BAC'), 'Alt+↓ does the same');
  await page.keyboard.press('Alt+ArrowUp');
  check(await until(async () => (await order()) === 'ABC' && fileText() === original), 'Alt+↑ moves it back (file identical)');

  // Multi-select moves together, in order.
  await page.click('.feature >> nth=1');
  await page.click('.feature >> nth=2', { modifiers: ['Shift'] });
  await page.keyboard.press('Alt+ArrowLeft');
  check(await until(async () => (await order()) === 'BCA' && fileOrder() === 'BCA'), 'two selected elements move together, keeping their order', `${await order()} / ${fileOrder()}`);
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), '…one undo');
  await page.keyboard.press('Escape');

  // Drag: past the 4 px threshold, onto a blue line between siblings; a click without moving still selects.
  await page.click('.feature >> nth=2');
  const box = async (s) => (await page.$(s)).boundingBox();
  const c = await box('.feature >> nth=2');
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width / 2 + 2, c.y + c.height / 2, { steps: 2 });
  await page.mouse.up();
  check((await order()) === 'ABC' && fileText() === original && (await selIs('.feature:nth-child(3)')), 'a press that moves under 4 px is a click: nothing moves, the element stays selected');
  await page.click('.feature >> nth=0');
  check(await selIs('.feature:nth-child(1)'), 'click-to-select still works');
  await page.click('.feature >> nth=2');
  const a0 = await box('.feature >> nth=0');
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(a0.x + 2, a0.y + a0.height / 2, { steps: 8 });
  const line = await page.$eval('[data-element-picker="drop"]', (d) => [getComputedStyle(d).display, getComputedStyle(d).backgroundColor].join());
  await page.mouse.up();
  check(line === 'block,rgb(13, 153, 255)', 'while dragging, a blue insertion line shows where it lands', line);
  check(await until(async () => (await order()) === 'CAB' && fileOrder() === 'CAB'), 'dropping before the first sibling moves it there, in the file too', `${await order()} / ${fileOrder()}`);
  check((await selIs('.feature:nth-child(1)')) && !(await page.isVisible('[data-element-picker="drop"]')), 'after the drop the moved element stays selected (the click is not a new selection)');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), '…undo');
  // Esc cancels a drag.
  await page.click('.feature >> nth=0');
  const a1 = await box('.feature >> nth=0');
  await page.mouse.move(a1.x + a1.width / 2, a1.y + a1.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width - 2, c.y + c.height / 2, { steps: 8 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  check((await order()) === 'ABC' && fileText() === original, 'Esc cancels a drag');
  // Into another container: drop on the toolbar's empty end.
  await page.click('.feature >> nth=1');
  const b1 = await box('.feature >> nth=1');
  const tb = await box('.toolbar');
  await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + tb.width - 6, tb.y + tb.height / 2, { steps: 10 });
  await page.mouse.up();
  check(await until(() => fileText().includes('<input id="field"><div class="feature" data-component="Feature">B</div></div>') && page.$eval('.toolbar', (t) => t.lastElementChild.textContent === 'B')), 'drag into another container (the toolbar), in the page and the file', fileText().split('\n')[14]);
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await order()) === 'ABC'), '…undo');

  // Main component: a move inside the instance happens in all 3 Cards; moving out of the component needs Instance.
  await page.click('.card >> nth=0 >> .tag');
  await page.click(`${P} [data-action="scope"][data-v="all"]`);
  await page.keyboard.press('Alt+ArrowUp');
  check(await until(async () => fileText().split('</h4><span class="tag">new</span><p class="sub">').length === 4 && (await page.$$eval('.card', (cs) => cs.every((c) => c.children[1].className === 'tag'))) && /all 3 instances/.test(await toast())), 'Main component: moving .tag up moves it in all 3 Card instances', (await toast()) + fileText().split('\n').filter((l) => l.includes('card')).join('\n'));
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), '…one undo restores all 3');
  await page.keyboard.press('Alt+Shift+ArrowUp');
  check(await until(async () => /Switch to Instance/.test(await toast())) && fileText() === original && /Switch to Instance/.test(await toast()), 'Main component: moving out of the component is refused', await toast());
  await page.click(`${P} [data-action="scope"][data-v="one"]`);
  await page.keyboard.press('Alt+Shift+ArrowUp');
  check(await until(async () => (await page.$$eval('ul.cards > .tag', (t) => t.length)) === 1 && fileText().split('<span class="tag">new</span>').length === 4 && !fileText().split('\n').find((l) => l.includes('One')).includes('tag')), 'Instance: Alt+Shift+↑ moves it out of this card only', (await toast()) + fileText().split('\n').filter((l) => l.includes('card') || l.includes('tag')).join('\n'));
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), '…undo');
  await page.keyboard.press('Escape');

  // Duplicate (⌘D): a copy right after itself, without the id; selected; one undo.
  await page.click('#field');
  await page.keyboard.press('ControlOrMeta+d');
  check(await until(async () => fileText().includes('<input id="field"><input>') && (await page.$$eval('.toolbar input', (i) => i.length)) === 2), '⌘D duplicates the element right after itself (no duplicate id)', fileText().split('\n')[14]);
  check(await selIs('.toolbar input:nth-of-type(2)'), '…and selects the copy');
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === original && (await page.$$eval('.toolbar input', (i) => i.length)) === 1), '…undo');
  await page.click('.feature >> nth=0');
  await page.keyboard.press('ControlOrMeta+d');
  check(await until(async () => (await order()) === 'AABC' && fileText().split('>A</div>').length === 3), '⌘D duplicates a block too', `${await toast()} ${await order()}`);
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(() => fileText() === original), '…undo');

  // Script-generated elements can't be moved in the source: preview only.
  await page.click('.g >> nth=0');
  await page.keyboard.press('Alt+ArrowRight');
  check(await until(async () => /generated by script/.test(await toast())) && fileText() === original, 'moving a script-generated element is refused (preview only)', await toast());
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('Escape');
  // 28. Components mode: the browser, details, drag a component onto the page; the panel steps aside; glass; help.
  const SEG = (m) => `[data-element-picker="toggle"] [data-mode="${m}"]`;
  const isOn = (m) => page.$eval(SEG(m), (b) => b.classList.contains('on'));
  await page.click(SEG('components'));
  check(await until(async () => (await isOn('components')) && !(await isOn('edit')) && (await page.isVisible(`${P} .ep-grid`))), 'the widget has a third segment, Components: it opens the components browser');
  const cardNames = () => page.$$eval(`${P} .ep-grid .ep-card b`, (bs) => bs.map((b) => b.textContent).join());
  check(await until(async () => (await cardNames()) === 'Button,Feature,Card'), 'the browser shows every component as a card', await cardNames());
  check(await until(() => page.$$eval(`${P} .ep-grid .ep-cthumb img`, (is) => is.length === 3 && is.every((i) => i.complete && i.naturalWidth > 0))), 'every card has its thumbnail (asked for in batches)');
  const meta = await page.$eval(`${P} .ep-card:has(b:text-is("Button")) .ep-cmeta`, (e) => e.textContent);
  check(meta.includes('Acme DS') && meta.includes('2 variants'), 'cards show the library and the number of variants', meta);
  const bw = await page.$eval(P, (p) => p.getBoundingClientRect().width);
  check(bw >= 360, 'the browser is wider than the design panel', bw);
  await page.fill(`${P} input[data-lib="cq"]`, 'feat');
  check(await until(async () => (await cardNames()) === 'Feature'), 'search filters the cards', await cardNames());
  await page.fill(`${P} input[data-lib="cq"]`, '');
  check(await until(async () => (await cardNames()) === 'Button,Feature,Card'), '…and clearing it shows them all again');
  await page.keyboard.press('Alt+Shift+C');
  check(!(await page.isVisible(P)) && (await modes()) === 'false,false' && !(await isOn('components')), 'Alt+Shift+C turns Components off…');
  await page.keyboard.press('Alt+Shift+C');
  check(await until(async () => (await page.isVisible(`${P} .ep-grid`)) && (await isOn('components'))), '…and on again');

  // Detail: variants as chips, the actions, Open in Figma.
  await page.click(`${P} .ep-card:has(b:text-is("Button"))`);
  check(await until(() => page.isVisible(`${P} .ep-detail`)), 'clicking a card opens its details');
  const chips = await page.$$eval(`${P} .ep-vchip`, (cs) => cs.map((c) => c.textContent).join());
  check(chips === 'Large,Small', 'variants are chips', chips);
  const acts = await page.$$eval(`${P} .ep-actions .ep-btn span`, (ss) => ss.map((x) => x.textContent).join('|'));
  check(acts === 'Apply style to selection|Link to selection|Place after selection|Copy for Claude|Open in Figma', 'actions: apply, link, place, copy, open in Figma', acts);
  check(await page.$eval(`${P} [data-action="comp-apply"]`, (b) => b.disabled && /Select an element/.test(b.title)), 'with nothing selected, Apply says to select an element first');
  await page.click(`${P} .ep-vchip:text-is("Small")`);
  await page.evaluate(() => {
    window.__opened = [];
    window.open = (u) => (window.__opened.push(u), null);
  });
  await page.click(`${P} [data-action="comp-figma"]`);
  const opened = await page.evaluate(() => window.__opened.join());
  check(opened === 'https://www.figma.com/design/AbC123/?node-id=5-2', 'Open in Figma opens the chosen variant', opened);
  await page.click(`${P} .ep-vchip:text-is("Large")`);
  await page.click(`${P} [data-action="comp-back"]`);

  // Drag a card onto the page: markup and fig-… classes in the file, one undo.
  const dragCard = async (name, tx, ty) => {
    const cb = await (await page.$(`${P} .ep-grid .ep-card:has(b:text-is("${name}"))`)).boundingBox();
    await page.mouse.move(cb.x + cb.width / 2, cb.y + 30);
    await page.mouse.down();
    await page.mouse.move(tx, ty, { steps: 12 });
    const seen = [await page.isVisible('[data-element-picker="ghost"]'), (await page.isVisible('[data-element-picker="drop"]')) || (await page.isVisible('[data-element-picker="dropbox"]'))];
    await page.mouse.up();
    return seen;
  };
  const beforeIns = fileText();
  const tbx = await box('.toolbar');
  const seenDrag = await dragCard('Button', tbx.x + tbx.width - 6, tbx.y + tbx.height / 2);
  check(seenDrag.join() === 'true,true', 'dragging a card shows the component under the pointer and where it lands', seenDrag.join());
  const placed = '<input id="field"><div class="fig-button-large"><div class="fig-button-large-icon"></div><span class="fig-button-large-label">Button</span></div></div>';
  check(await until(() => fileText().includes(placed) && /\.fig-button-large \{[^}]*background-color: #0d99ff;[^}]*border-radius: 8px;/.test(fileText()) && fileText().includes('.fig-button-large-label { font-family: Inter; font-size: 14px; font-weight: 600;')), 'dropping it writes the markup and its fig-… classes into the page', fileText().split('\n').filter((l) => l.includes('fig-')).join('\n'));
  check(await until(() => page.$eval('.toolbar .fig-button-large', (e) => getComputedStyle(e).backgroundColor === 'rgb(13, 153, 255)' && e.textContent === 'Button').catch(() => false)), '…and the page shows it, styled');
  check(await until(async () => /Placed Button \/ Large — saved to index\.html/.test(await toast())), '…with a plain-words toast', await toast());
  await page.keyboard.press('ControlOrMeta+z');
  check(await until(async () => fileText() === beforeIns && !(await page.$('.toolbar .fig-button-large'))), 'one ⌘Z removes it, byte-for-byte');
  // A container made by a script isn't in the file: refused.
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.className = 'dyn';
    d.style.cssText = 'display:flex;gap:4px;padding:10px;width:300px;border:1px solid #ccc';
    d.innerHTML = '<b>x</b><b>y</b>';
    document.querySelector('.features').after(d);
  });
  const dyn = await box('.dyn');
  await dragCard('Feature', dyn.x + dyn.width - 8, dyn.y + dyn.height / 2);
  check(await until(async () => /static \.html only/.test(await toast())) && fileText() === beforeIns && !(await page.$('.dyn [class^="fig-"]')), 'placing into a script-made element is refused: static .html only', await toast());
  await page.evaluate(() => document.querySelector('.dyn').remove());

  // The panel steps aside when it would cover the selection.
  await page.keyboard.press('Alt+Shift+E');
  check(await until(async () => (await isOn('edit')) && !(await isOn('components')) && (await page.isVisible(`${P} .ep-hint`))), 'Alt+Shift+E switches from Components to Edit');
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'under';
    d.style.cssText = 'position:fixed;top:60px;right:0;width:560px;height:60px;background:#eee;z-index:1';
    document.body.append(d);
  });
  const side = () => page.$eval(P, (p) => (p.getBoundingClientRect().left < 200 ? 'left' : 'right'));
  check((await side()) === 'right', 'the panel starts on the right');
  await page.click('#under', { position: { x: 20, y: 30 } });
  check(await until(async () => (await side()) === 'left'), 'selecting something under the panel moves the panel to the other side');
  const tbr = await box('.toolbar');
  await page.click('.toolbar', { position: { x: tbr.width - 20, y: 4 } });
  check(await until(async () => (await side()) === 'right'), '…and back when the selection is on the left');
  await page.evaluate(() => document.getElementById('under').remove());

  // Drag the panel by its header; remembered; double-click puts it back.
  await wait(400); // the side switch slides
  const sub = await box(`${P} header .ep-sub`);
  await page.mouse.move(sub.x + 4, sub.y + 4);
  await page.mouse.down();
  await page.mouse.move(sub.x - 400, sub.y + 160, { steps: 10 });
  await page.mouse.up();
  const pos1 = await page.$eval(P, (p) => [Math.round(p.getBoundingClientRect().left), Math.round(p.getBoundingClientRect().top)].join());
  const [px1, py1] = pos1.split(',').map(Number);
  check(py1 > 120 && px1 < 600, 'the panel can be dragged by its header', pos1);
  check(await page.evaluate(() => localStorage.getItem('element-picker:panelpos')) === JSON.stringify({ x: px1, y: py1 }), '…and its place is remembered');
  await page.click('.feature >> nth=1');
  check((await page.$eval(P, (p) => [Math.round(p.getBoundingClientRect().left), Math.round(p.getBoundingClientRect().top)].join())) === pos1, 'a dragged panel stays where it was put');
  await page.reload();
  check(!(await page.isVisible('[data-element-picker="intro"]')), 'the intro card shows only once');
  await page.keyboard.press('Alt+Shift+E');
  check(await until(async () => (await page.$eval(P, (p) => [Math.round(p.getBoundingClientRect().left), Math.round(p.getBoundingClientRect().top)].join())) === pos1), 'after a reload the panel opens where it was dragged');
  await page.dblclick(`${P} header .ep-hint`);
  check(await until(async () => (await side()) === 'right' && (await page.$eval(P, (p) => Math.round(p.getBoundingClientRect().top))) === 8) && !(await page.evaluate(() => localStorage.getItem('element-picker:panelpos'))), 'double-clicking the header puts it back (automatic again)');

  // Framer look: medium-weight 12px text, borderless 30px wells with an 8px radius, faint dividers, #111 panel.
  const wasLight = (await themeOf('panel')) === 'light';
  if (wasLight) await page.click('[data-element-picker="toggle"] [data-ui="theme"]');
  const surf = await page.evaluate(() => ['panel', 'toggle'].map((r) => {
    const cs = getComputedStyle(document.querySelector(`[data-element-picker="${r}"]`));
    return [cs.backdropFilter, cs.backgroundColor, cs.borderTopStyle, cs.borderTopLeftRadius].join(' ');
  }).join(' | '));
  check(surf === 'none rgb(17, 17, 17) none 12px | none rgb(17, 17, 17) none 12px', 'Framer panels: solid #111, no border, 12px radius, no blur', surf);
  const body = await page.$eval(P, (p) => [getComputedStyle(p).fontSize, getComputedStyle(p).fontWeight].join(' '));
  check(body === '12px 500', 'body text is 12px at weight 500', body);
  // Legibility: no rule anywhere in the picker's stylesheet goes below 11px.
  const small = await page.evaluate(() => {
    const out = [];
    const walk = (rules) => {
      for (const r of rules) {
        if (r.cssRules) walk(r.cssRules);
        const fs = r.style?.fontSize || (r.style?.font || '').match(/(\d+(?:\.\d+)?)px/)?.[0] || '';
        const n = parseFloat(fs);
        if (fs.endsWith('px') && n < 11) out.push(`${r.selectorText}: ${fs}`);
      }
    };
    walk(document.querySelector('style[data-element-picker="style"]').sheet.cssRules);
    return out;
  });
  check(small.length === 0, 'nothing in the picker is smaller than 11px', small.join(' | '));
  await page.click('.feature >> nth=0');
  await page.waitForSelector(`${P} .ep-sub`);
  const sizes = await page.evaluate(() => {
    const px = (sel) => { const e = document.querySelector(sel); return e ? Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10 : 0; };
    return [px('[data-element-picker="panel"] .ep-sub'), px('[data-element-picker="panel"] .ep-chip'), px('[data-element-picker="panel"] .ep-sh'), px('[data-element-picker="tag"]')].join();
  });
  check(sizes === '11,11,12,11', 'the scale: 11px meta and chips, 12px section headers, 11px page tag', sizes);
  const clipped = await page.$$eval(`${P} :is(.ep-sh, .ep-btn, .ep-seg button, .ep-f em, .ep-status)`, (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis').map((e) => e.className).slice(0, 5));
  check(clipped.length === 0, 'nothing overflows its box at the new sizes', clipped.join());
  const well = await page.$eval(`${P} .ep-f`, (f) => { const cs = getComputedStyle(f); return [cs.height, cs.borderTopLeftRadius, cs.borderTopStyle, cs.backgroundColor, cs.boxShadow].join(' | '); });
  check(well === '30px | 8px | none | rgb(43, 43, 43) | none', 'inputs are borderless 30px wells (#2b2b2b, 8px radius)', well);
  await page.focus(`${P} .ep-f input`);
  const ringNow = () => page.$eval(`${P} .ep-f:focus-within`, (f) => getComputedStyle(f).boxShadow);
  const ring = (await until(async () => (await ringNow()) === 'rgb(0, 153, 255) 0px 0px 0px 1px inset')) ? await ringNow() : await ringNow();
  check(ring === 'rgb(0, 153, 255) 0px 0px 0px 1px inset', 'focus is a 1px inset tint ring', ring);
  await page.$eval(`${P} .ep-f input`, (i) => i.blur());
  const strokes = await page.$$eval(`${P} *`, (els) => els.filter((e) => { const cs = getComputedStyle(e); return ['Left', 'Right'].some((s) => cs[`border${s}Style`] !== 'none' && parseFloat(cs[`border${s}Width`]) > 0) || /inset 0px 0px 0px 1px/.test(cs.boxShadow) && !e.matches(':focus-within'); }).map((e) => e.className).slice(0, 5));
  check(strokes.length === 0, 'no 1px borders or outline strokes in the panel (only faint horizontal dividers)', strokes.join());
  await page.click('.card >> nth=0 >> .tag');
  await page.waitForSelector(`${P} .ep-seg button.on`);
  await page.mouse.move(5, 5);
  const segOn = await page.$eval(`${P} .ep-seg button.on`, (b) => getComputedStyle(b).boxShadow).catch(() => 'no seg');
  check(segOn !== 'no seg' && segOn !== 'none' && !/inset/.test(segOn), 'segmented controls: the active segment is a raised pill', segOn);
  const styleText = await page.$eval('style[data-element-picker="style"]', (s) => s.textContent);
  check(!/backdrop-filter:\s*blur|brightness\(|prefers-reduced-transparency/.test(styleText), 'no glass machinery in the stylesheet');
  await page.click('[data-element-picker="toggle"] [data-ui="theme"]');
  const light = await page.$eval(P, (p) => [getComputedStyle(p).backgroundColor, getComputedStyle(p.querySelector('.ep-f')).backgroundColor, getComputedStyle(p).color].join(' '));
  check(light === 'rgb(255, 255, 255) rgb(243, 243, 243) rgb(51, 51, 51)', 'light: #fff panel, #f3f3f3 wells, #333 text', light);
  if (!wasLight) await page.click('[data-element-picker="toggle"] [data-ui="theme"]');

  // "?" reopens the card with the shortcuts.
  await page.click('[data-element-picker="toggle"] [data-ui="help"]');
  const help = (await page.textContent('[data-element-picker="intro"]')) ?? '';
  check((await page.isVisible('[data-element-picker="intro"] .ep-keys')) && ['Alt+Shift+X', 'Alt+Shift+E', 'Alt+Shift+C', 'Shift+A', 'Alt+↑↓←→', 'Alt+Shift+↑', '⌘D', '⌘Z', 'Alt+Shift+H', 'Esc'].every((k) => help.includes(k)), 'the ? button shows the card with every shortcut', help);
  await page.click('[data-element-picker="intro"] [data-ui="intro-ok"]');
  check(!(await page.isVisible('[data-element-picker="intro"]')), '…and Got it closes it');
  const untitled = await page.$$eval('[data-element-picker] button', (bs) => bs.filter((b) => b.offsetParent && !b.title && !b.textContent.trim()).length);
  check(untitled === 0, 'every icon-only button has a tooltip', untitled);
  await page.keyboard.press('Escape');

  // 29. Components via Claude: Claude reads Figma with its MCP connector and POSTs the library here.
  const libsFile = path.join(siteDir, '.element-picker/libraries.json');
  const storeLibs = () => JSON.parse(fs.readFileSync(libsFile, 'utf8')).libraries;
  const kit = {
    name: 'MCP Kit',
    url: 'https://www.figma.com/design/MCPKEY123/MCP-Kit',
    colors: [{ name: 'Brand/Ink', value: '#112233' }],
    text: [{ name: 'Body', fontFamily: 'Inter', fontSize: '16px', fontWeight: '400' }],
    components: [{ name: 'Badge', nodeId: '7:1', variants: [{ name: 'Tone=Info', nodeId: '7:2' }] }],
  };
  const imp = async (library, origin) => (await libApi('import', { library }, origin)).json();
  const libCount = storeLibs().length;
  let ir = await imp(kit);
  const kitLib = () => storeLibs().filter((l) => l.name === 'MCP Kit');
  check(ir.ok && ir.library.source === 'claude-mcp' && /^[a-f0-9]{10}$/.test(ir.library.id) && ir.library.fileKey === 'MCPKEY123' && kitLib().length === 1 && storeLibs().length === libCount + 1, 'import: a library sent by Claude is saved (source claude-mcp, an id, the file key)', JSON.stringify(ir).slice(0, 300));
  const kitId = ir.library.id;
  const rejects = [
    [{ ...kit, script: 'x' }, /unknown field/],
    [{ name: 'Bad', colors: [{ name: 'a', value: 'red;}body{x:y' }] }, /not a color|plain string/],
    [{ name: 'Big', components: Array.from({ length: 1001 }, (_, i) => ({ name: `C${i}` })) }, /at most 1000/],
    [{ name: 42, components: [] }, /name/],
    [{ name: 'X', components: [{ name: 'A', onclick: 'x' }] }, /unknown field/],
    [{ name: 'X', components: [{ name: { a: 1 } }] }, /plain string/],
    [{ name: 'Empty' }, /at least one/],
    [null, /send/],
  ];
  const rejected = [];
  for (const [lib, re] of rejects) {
    const j = await imp(lib);
    rejected.push(!j.ok && re.test(j.reason) ? 'ok' : JSON.stringify(j));
  }
  check(rejected.every((g) => g === 'ok') && storeLibs().length === libCount + 1, 'import: wrong shapes, unknown fields, non-strings and too many items are rejected, nothing saved', rejected.join(' | '));
  ir = await imp({ name: 'MCP Kit', colors: [{ name: 'Brand/Ink', value: '#445566' }] });
  check(ir.ok && kitLib().length === 1 && kitLib()[0].id === kitId && kitLib()[0].colors[0].value === '#445566' && kitLib()[0].components.length === 1, 'import: the same name replaces that library (same id), not a second copy', JSON.stringify(kitLib()));
  ir = await imp({ name: 'MCP Kit', components: [{ name: 'Badge', nodeId: '7:1' }, { name: 'Chip', nodeId: '7:5' }] });
  check(ir.ok && kitLib()[0].components.map((c) => c.name).join() === 'Badge,Chip' && kitLib()[0].colors.length === 1 && kitLib()[0].text.length === 1, 'import: components only merges without wiping colors and text styles', JSON.stringify(kitLib()));
  const evil = await libApi('import', { library: kit }, 'http://evil.example');
  const wrongType = await fetch(`${url}__element-picker/library/import`, { method: 'POST', headers: { origin: url.slice(0, -1), 'content-type': 'text/plain' }, body: JSON.stringify({ library: kit }) });
  check(evil.status === 403 && wrongType.status === 415 && kitLib()[0].components.length === 2, 'import: other origins and non-JSON requests are refused', `${evil.status} ${wrongType.status}`);

  // The panel: "via Claude" on those cards; "Load via Claude" only while no Figma token is set.
  await page.reload();
  await page.click(SEG('components'));
  check(await until(() => page.$$eval(`${P} .ep-card`, (cs) => cs.some((c) => c.textContent.includes('Chip') && c.textContent.includes('via Claude')))), 'cards from a Claude import say "via Claude"');
  check(!(await page.$(`${P} [data-action="comp-claude"]`)), 'no "Load via Claude" while a Figma token is set');
  fs.renameSync(tokenFile, `${tokenFile}.off`);
  try {
    await page.reload();
    await page.click(SEG('components'));
    check(await until(() => page.isVisible(`${P} [data-action="comp-claude"]`)), 'without a token the Components panel offers "Load via Claude"');
    await page.click(`${P} [data-action="comp-claude"]`);
    check(await until(async () => (await toast()) === 'Prompt copied — paste it to Claude.'), '…which copies the prompt', await toast());
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    check(prompt.includes('Figma MCP connector') && prompt.includes(`${url}__element-picker/library/import`) && prompt.includes('Import via MCP'), '…the prompt names the MCP connector, the import URL and the SKILL.md section', prompt);
  } finally {
    fs.renameSync(`${tokenFile}.off`, tokenFile);
  }
  await page.keyboard.press('Escape');

  // 31. Default build: the widget has no icon buttons; the theme follows the system and Alt+Shift+H still collapses.
  const noicons = await ctx.newPage();
  noicons.on('pageerror', (e) => console.log(`PAGEERROR ${e.message}`));
  await noicons.emulateMedia({ colorScheme: 'dark' });
  await noicons.goto(url);
  await noicons.evaluate(() => localStorage.removeItem('element-picker:theme'));
  await noicons.reload();
  await noicons.keyboard.press('Alt+Shift+E');
  await noicons.waitForSelector(TG);
  const pill = await noicons.$$eval(`${TG} button`, (bs) => bs.map((b) => b.dataset.mode ?? b.className).join());
  check(pill === 'pick,edit' && !(await noicons.$(`${TG} button.ep-ico`)) && !(await noicons.$(`${TG} .ep-sep`)), 'by default the widget is just the Pick | Edit pill: no icon buttons, no leftover separator', pill);
  check((await noicons.$eval(TG, (t) => t.getAttribute('data-ep-theme'))) === 'dark', 'without the theme button the theme follows the system (dark here)');
  await noicons.emulateMedia({ colorScheme: 'light' });
  await noicons.reload();
  await noicons.evaluate(() => localStorage.removeItem('element-picker:theme'));
  await noicons.reload();
  await noicons.keyboard.press('Alt+Shift+E');
  await noicons.waitForSelector(TG);
  check((await noicons.$eval(TG, (t) => t.getAttribute('data-ep-theme'))) === 'light', '…and light when the system is light');
  await noicons.evaluate(() => localStorage.setItem('element-picker:theme', 'dark'));
  await noicons.reload();
  await noicons.keyboard.press('Alt+Shift+E');
  await noicons.waitForSelector(TG);
  check((await noicons.$eval(TG, (t) => t.getAttribute('data-ep-theme'))) === 'dark', '…a theme saved earlier still wins');
  await noicons.keyboard.press('Alt+Shift+H');
  await noicons.waitForSelector('[data-element-picker="fab"]', { state: 'visible' });
  check(!(await noicons.isVisible(TG)), 'Alt+Shift+H still collapses to the one icon');
  await noicons.click('[data-element-picker="fab"]');
  check(await until(async () => await noicons.isVisible(TG)), '…and clicking the icon expands it again');
  await noicons.close();

  // 30. Default build: the components features are hidden (Pick | Edit only); the libraries stay.
  const plain = await ctx.newPage();
  plain.on('pageerror', (e) => console.log(`PAGEERROR ${e.message}`));
  await plain.goto(url);
  await plain.waitForSelector('[data-element-picker="toggle"]', { state: 'attached' });
  const segs = await plain.$$eval('[data-element-picker="toggle"] [data-mode]', (bs) => bs.map((b) => b.dataset.mode).join());
  check(segs === 'pick,edit', 'by default the widget is Pick | Edit (no Components)', segs);
  await plain.keyboard.press('Alt+Shift+C');
  await plain.waitForTimeout(150);
  check(!(await plain.isVisible(P)) && !(await plain.evaluate(() => document.documentElement.classList.contains('element-components'))), '…and Alt+Shift+C does nothing');
  await plain.keyboard.press('Alt+Shift+E');
  await plain.waitForSelector(P);
  check(!(await plain.$(`${P} [data-sec="comps"], ${P} .ep-browse, ${P} [data-action="comp-claude"]`)) && !(await plain.$(`${P} [data-sec="libs"]`)), 'the empty Edit panel has no Components / Browse row and no Libraries section');
  await plain.click('.feature >> nth=0');
  await plain.waitForTimeout(200);
  check(!(await plain.$(`${P} [data-sec="comps"], ${P} .ep-browse, ${P} .ep-libcomp`)), 'a selection shows no component suggestions');
  check(!(await plain.$(`${P} [data-sec="libs"], ${P} [data-action="lib-analyze"]`)), 'by default the Edit panel has no Libraries section');
  check(!(await plain.$('[data-element-picker="toggle"] [data-ui="help"]')), 'by default there is no ? button on the widget');
  await plain.evaluate(() => localStorage.removeItem('element-picker:intro'));
  await plain.reload();
  await plain.keyboard.press('Alt+Shift+E');
  await plain.waitForTimeout(250);
  check(!(await plain.isVisible('[data-element-picker="intro"]')), 'by default the first-run card never shows, even with no saved "done" flag');
  await plain.keyboard.press('Alt+Shift+X');
  await plain.waitForTimeout(250);
  check(!(await plain.isVisible('[data-element-picker="intro"]')), '…in Pick mode either');
  await plain.close();

  // 31b. intro: true brings the first-run card back, without the components line or a pointer to ?.
  const withIntro = await ctx.newPage();
  withIntro.on('pageerror', (e) => console.log(`PAGEERROR ${e.message}`));
  await withIntro.addInitScript(() => (window.ElementPickerOptions = { intro: true }));
  await withIntro.goto(url);
  await withIntro.evaluate(() => localStorage.removeItem('element-picker:intro'));
  await withIntro.reload();
  await withIntro.keyboard.press('Alt+Shift+E');
  await withIntro.waitForSelector('[data-element-picker="intro"].on');
  const introHelp = (await withIntro.textContent('[data-element-picker="intro"]')) ?? '';
  check(!introHelp.includes('Components') && !introHelp.includes('? button') && introHelp.includes('Edit'), 'intro: true shows the card, without the components line or a pointer to ?', introHelp);
  await withIntro.close();

  // 32. The Loomwork demo page: it serves, the picker boots on it, and an Edit-mode change round-trips to that file.
  const loom = await ctx.newPage();
  const loomErrors = [];
  loom.on('pageerror', (e) => loomErrors.push(e.message));
  loom.on('console', (m) => { if (m.type() === 'error') loomErrors.push(`console: ${m.text()}`); });
  await loom.goto(`${url}loomwork.html`);
  await loom.waitForSelector('[data-element-picker="toggle"]', { state: 'attached' });
  check(loomErrors.length === 0 && (await loom.isVisible('.hero__title')) && (await loom.$$eval('.solution-card', (c) => c.length)) === 6, 'the Loomwork demo page serves and the picker boots on it', loomErrors.join());
  await loom.keyboard.press('Alt+Shift+E');
  await loom.hover('.nav-item:has(.dropdown--product) > .nav-item__link');
  await loom.waitForSelector('.dropdown--product .dropdown__link-title', { state: 'visible' });
  await loom.click('.dropdown--product .dropdown__link:nth-child(1) .dropdown__link-title', { force: true });
  check(await until(async () => /dropdown__link-title/.test((await loom.textContent(`${P} .ep-sub`)) ?? '')), 'a link inside the open dropdown can be picked', await loom.textContent(`${P} .ep-sub`));
  await loom.keyboard.press('Escape');
  await loom.evaluate(() => window.scrollTo(0, 0));
  await loom.mouse.move(600, 600);
  await wait(300);
  await loom.click('.hero__title', { position: { x: 30, y: 20 } });
  await loom.waitForSelector(`${P} input[data-f="fs"]`);
  await loom.fill(`${P} input[data-f="fs"]`, '60');
  await loom.keyboard.press('Enter');
  check(await until(() => /\.hero__title \{[^}]*font-size: 60px/.test(loomText())), 'a font size written in Edit mode lands in the page\u2019s own .hero__title rule', (loomText().match(/\.hero__title \{[^}]*\}/) ?? [''])[0].slice(0, 120));
  await loom.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await loom.keyboard.press('ControlOrMeta+z');
  check(await until(() => loomText() === loomOriginal), 'undo restores the Loomwork file byte for byte');
  check(fs.readFileSync(path.join(root, 'demo/loomwork.html'), 'utf8') === loomOriginal, 'the real demo/loomwork.html was never written to');

  // The footer's generated-texture canvas: present, hidden from assistive tech, and never in the way of a pick.
  const field = await loom.evaluate(() => {
    const c = document.querySelector('.field__canvas');
    const host = document.querySelector('[data-field]');
    if (!c || !host) return null;
    const cs = getComputedStyle(c), hs = getComputedStyle(host);
    const cr = c.getBoundingClientRect(), hr = host.getBoundingClientRect();
    return {
      aria: c.getAttribute('aria-hidden'), pe: cs.pointerEvents, hostPe: hs.pointerEvents,
      hostOverflow: hs.overflow, backed: c.width > 0 && c.height > 0,
      wide: cr.width > hr.width, tall: cr.height > hr.height, above: cr.top < hr.top, left: cr.left < hr.left,
    };
  });
  check(!!field && field.aria === 'true', 'the footer field canvas exists and is aria-hidden', JSON.stringify(field));
  check(!!field && field.pe === 'none' && field.hostPe === 'none', 'the field canvas and its host are pointer-events:none, so picks fall through', JSON.stringify(field));
  check(!!field && field.backed && field.wide && field.tall && field.above && field.left && field.hostOverflow === 'hidden',
    'the canvas is backed, oversized on every side, and clipped by its host', JSON.stringify(field));

  // Edit mode still writes back for elements inside the footer, above the canvas.
  for (const [sel, prop, value, rule] of [['.site-footer__head', 'fs', '13', 'font-size: 13px'], ['.site-footer__leaf', 'fs', '15', 'font-size: 15px']]) {
    await loom.keyboard.press('Escape');
    await loom.evaluate((s2) => document.querySelector(s2).scrollIntoView({ block: 'center' }), sel);
    await loom.mouse.move(700, 300);
    await wait(250);
    await loom.click(sel, { position: { x: 4, y: 4 } });
    await loom.waitForSelector(`${P} input[data-f="${prop}"]`);
    await loom.fill(`${P} input[data-f="${prop}"]`, value);
    await loom.keyboard.press('Enter');
    // Repeated elements get a generated modifier class, so the written selector may carry extra classes.
    const re = new RegExp(`\\${sel}[\\w.-]* \\{[^}]*${rule}`);
    const landed = await until(() => re.test(loomText()));
    if (!landed) {
      const base = loomOriginal.split('\n');
      const now2 = loomText().split('\n');
      const added = now2.filter((l) => !base.includes(l)).join(' / ').slice(0, 300);
      check(false, `an Edit-mode write lands in the page's own ${sel} rule`, `added: ${added}`);
    } else check(true, `an Edit-mode write lands in the page's own ${sel} rule`);
    await loom.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await loom.keyboard.press('ControlOrMeta+z');
    check(await until(() => loomText() === loomOriginal), `undo restores the file after the ${sel} edit`);
  }
  check(loomErrors.length === 0, 'the Loomwork page logged no console or page errors throughout', loomErrors.join(' | '));
  await loom.close();
} finally {
  await browser.close();
  bridge.kill();
  site.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(siteDir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
