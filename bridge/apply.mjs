#!/usr/bin/env node
// Element picker → write Edit-mode changes into CSS source. No dependencies, no Claude involved.
//
// The picker's Edit mode POSTs { file, styleIndex?, fsPath?, selector, occurrence, prop, value } (or decls: [{ prop,
// value } | { prop, remove: true }, …]) to /__element-picker/apply. This finds that rule — the Nth rule with that
// selector in the .css file, or in the page's Nth <style> block of an .html file — and rewrites one declaration in place,
// keeping the file's formatting, or adds it before the closing brace. Writes are atomic (temp file + rename).
//  • Only .css / .html / .htm files under root, never outside it (also not through symlinks).
//  • Only pages on localhost / 127.0.0.1 / [::1] / *.localhost may call it (more: ELEMENT_PICKER_ORIGINS, comma-separated).
//
//   node bridge/apply.mjs --root . [--port 47382]       standalone, next to any dev server (Vite, webpack, …)
//   import { createApplyHandler } from './apply.mjs'     in your own Node server: if (apply(req, res)) return;
// It also serves the Edit panel's design libraries (bridge/libraries.mjs, kept next to this file).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLibrariesHandler } from './libraries.mjs';

export const APPLY_PATH = '/__element-picker/apply';
export const UNDO_PATH = '/__element-picker/undo';
export const MOVE_PATH = '/__element-picker/move';
export const DUPLICATE_PATH = '/__element-picker/duplicate';
export const INSERT_PATH = '/__element-picker/insert';
const HISTORY_PER_FILE = 50;
const MAX_BODY = 64 * 1024;
const EXTS = new Set(['.css', '.html', '.htm']);

const envOrigins = () => (process.env.ELEMENT_PICKER_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

/** Same policy as the bridge: localhost pages only, plus ELEMENT_PICKER_ORIGINS. */
export function allowedOrigin(origin, extra = envOrigins()) {
  if (!origin) return false;
  if (extra.includes(origin)) return true;
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');
  } catch {
    return false;
  }
}

/** (req, res) => true when the request was for the apply endpoint (and has been answered). */
export function createApplyHandler({ root, origins } = {}) {
  if (!root) throw new Error('createApplyHandler: root is required');
  const rootReal = fs.realpathSync(path.resolve(root));
  const extra = origins ?? envOrigins();
  // Undo history: every write, oldest first ({ file, before, after }); at most HISTORY_PER_FILE per file.
  const history = [];
  const future = [];
  const write = (file, before, after) => {
    writeAtomic(file, after);
    history.push({ file, before, after });
    future.length = 0;
    const mine = history.filter((h) => h.file === file);
    if (mine.length > HISTORY_PER_FILE) history.splice(history.indexOf(mine[0]), 1);
  };
  const step = (from, to, count, label) => {
    let file = '';
    for (let k = 0; k < count; k++) {
      const e = from.pop();
      if (!e) fail(409, `nothing to ${label}`);
      const now = fs.readFileSync(e.file, 'utf8');
      if (now !== (label === 'undo' ? e.after : e.before)) {
        from.push(e);
        fail(409, `${path.basename(e.file)} changed since that edit; not ${label}ne`);
      }
      writeAtomic(e.file, label === 'undo' ? e.before : e.after);
      to.push(e);
      file = path.relative(rootReal, e.file).split(path.sep).join('/');
    }
    return { ok: true, file, steps: count, left: from.length };
  };
  const dispatch = (msg) => {
    const count = Math.min(Math.max(Number.isInteger(msg?.count) ? msg.count : 1, 1), 50);
    if (msg?.op === 'undo') return step(history, future, count, 'undo');
    if (msg?.op === 'redo') return step(future, history, count, 'redo');
    if (['delete', 'wrap', 'modifier', 'move', 'duplicate', 'insert'].includes(msg?.op)) return structEdit(rootReal, msg, write);
    return applyEdit(rootReal, msg, write);
  };
  // Design libraries for the panel (bridge/libraries.mjs): same origin policy.
  const libraries = createLibrariesHandler({ root: rootReal, allow: (o) => allowedOrigin(o, extra) });
  return function handleApply(req, res) {
    const route = (req.url || '').split('?')[0];
    if (libraries(req, res)) return true;
    if (route !== APPLY_PATH && route !== UNDO_PATH && route !== MOVE_PATH && route !== DUPLICATE_PATH && route !== INSERT_PATH) return false;
    const origin = req.headers.origin;
    // Availability probe. Same-origin GETs carry no Origin header; it reveals nothing.
    if (req.method === 'GET' && !origin) return send(res, 200, { ok: true, apply: 1 });
    if (!allowedOrigin(origin, extra)) return void res.writeHead(403).end() || true;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res
        .writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, POST',
          'Access-Control-Allow-Headers': 'content-type',
          'Access-Control-Allow-Private-Network': 'true',
          'Access-Control-Max-Age': '600',
        })
        .end();
      return true;
    }
    if (req.method === 'GET') return send(res, 200, { ok: true, apply: 1 });
    if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'POST only' });
    // application/json forces a CORS preflight, so a cross-site form can't post here.
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      return send(res, 415, { ok: false, reason: 'content-type must be application/json' });
    }
    let body = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY) {
        send(res, 413, { ok: false, reason: 'request too large' });
        req.destroy();
      } else body += chunk;
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      let msg;
      try {
        msg = JSON.parse(body);
      } catch {
        return send(res, 400, { ok: false, reason: 'invalid JSON' });
      }
      try {
        if (route === UNDO_PATH) msg = { ...msg, op: msg?.redo ? 'redo' : 'undo' };
        if (route === MOVE_PATH) msg = { ...msg, op: 'move' };
        if (route === DUPLICATE_PATH) msg = { ...msg, op: 'duplicate' };
        if (route === INSERT_PATH) msg = { ...msg, op: 'insert' };
        send(res, 200, dispatch(msg));
      } catch (e) {
        send(res, e.status || 500, { ok: false, reason: e.status ? e.message : `internal error: ${e.message}` });
      }
    });
    return true;
  };
}

function send(res, status, obj) {
  if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
  return true;
}

const fail = (status, reason) => {
  throw Object.assign(new Error(reason), { status });
};

// ── One request: validate, find the file and the rule, rewrite, write ──

export function applyEdit(rootReal, msg, write = (file, _before, after) => writeAtomic(file, after)) {
  if (!msg || typeof msg !== 'object') fail(400, 'invalid request');
  const decls = Array.isArray(msg.decls) ? msg.decls : [{ prop: msg.prop, value: msg.value, remove: msg.remove }];
  if (!decls.length || decls.length > 32) fail(400, 'no declarations');
  for (const d of decls) {
    if (typeof d?.prop !== 'string' || !/^-?[a-z][a-z0-9-]*$/i.test(d.prop)) fail(400, 'invalid property');
    if (d.remove) continue;
    if (typeof d.value !== 'string' || !d.value.trim() || d.value.length > 1000 || /[;{}<\n\r]|\/\*|\*\//.test(d.value)) {
      fail(400, `invalid value for ${d.prop}`);
    }
  }
  const selector = msg.selector;
  if (typeof selector !== 'string' || !selector.trim() || selector.length > 2000 || /[{}]/.test(selector)) fail(400, 'invalid selector');
  const occurrence = Number.isInteger(msg.occurrence) && msg.occurrence >= 0 ? msg.occurrence : 0;

  const file = resolveFile(rootReal, msg.file, msg.fsPath === true);
  const rel = path.relative(rootReal, file).split(path.sep).join('/');
  const text = fs.readFileSync(file, 'utf8');
  let start = 0;
  let end = text.length;
  if (/\.html?$/i.test(file)) {
    const blocks = styleBlocks(text);
    if (!blocks.length) fail(404, `no <style> block in ${rel}`);
    let b = blocks[Number.isInteger(msg.styleIndex) ? msg.styleIndex : 0];
    if (!b || !findRule(text.slice(b.start, b.end), selector, occurrence)) {
      // Scripts may have added <style> elements to the page: accept the one block that has the rule.
      const hits = blocks.filter((x) => findRule(text.slice(x.start, x.end), selector, occurrence));
      if (hits.length !== 1) fail(404, `rule ${selector} not found in ${rel}`);
      b = hits[0];
    }
    ({ start, end } = b);
  }

  let css = text.slice(start, end);
  const changes = [];
  let at = -1;
  for (const d of decls) {
    const r = findRule(css, selector, occurrence);
    if (!r) fail(404, `rule ${selector} not found in ${rel}`);
    const prop = d.prop.toLowerCase();
    const out = d.remove ? removeDecl(css, r, prop) : setDecl(css, r, prop, d.value.trim());
    css = out.css;
    if (at < 0) at = out.at;
    changes.push({ prop: d.prop, actual: out.prop, previous: out.previous });
  }
  const next = text.slice(0, start) + css + text.slice(end);
  if (next !== text) write(file, text, next);
  return { ok: true, file: rel, line: next.slice(0, start + at).split('\n').length, changes, writes: next !== text ? 1 : 0 };
}

const inside = (root, p) => p === root || p.startsWith(root + path.sep);

/** URL pathname (or, for Vite's <style data-vite-dev-id>, an absolute path) → a real .css/.html file under root. */
export function resolveFile(rootReal, file, fsPath = false) {
  if (typeof file !== 'string' || !file || file.length > 2000) fail(400, 'missing file');
  let p = file.split(/[?#]/)[0];
  try {
    p = decodeURIComponent(p);
  } catch {
    fail(400, 'invalid file path');
  }
  if (p.includes('\0')) fail(400, 'invalid file path');
  let abs;
  if (fsPath) abs = path.resolve(p);
  else {
    const rel = p.replace(/^[/\\]+/, '');
    abs = path.resolve(rootReal, rel);
    if (!inside(rootReal, abs)) fail(403, 'outside the project root');
    if (!rel || /[/\\]$/.test(rel) || isDir(abs)) abs = path.join(abs, 'index.html');
    if (!fs.existsSync(abs)) {
      const alt = path.resolve(rootReal, 'public', rel); // Vite / CRA public/ folder
      if (inside(rootReal, alt) && fs.existsSync(alt)) abs = alt;
    }
  }
  if (!EXTS.has(path.extname(abs).toLowerCase())) fail(403, 'only .css and .html files can be edited');
  let real;
  try {
    real = fs.realpathSync(abs);
  } catch {
    fail(404, `${p} not found under the project root`);
  }
  if (!inside(rootReal, real)) fail(403, 'outside the project root');
  if (!fs.statSync(real).isFile()) fail(404, `${p} is not a file`);
  return real;
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function writeAtomic(file, data) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, data, { mode: fs.statSync(file).mode });
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** Content ranges of the <style>…</style> blocks of an HTML file, in order (not ones inside scripts or comments). */
export function styleBlocks(html) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children) {
      if (c.tag === 'style') {
        const close = /<\/style\s*>$/i.exec(html.slice(c.openEnd, c.end));
        out.push({ start: c.openEnd, end: close ? c.end - close[0].length : c.end });
      } else walk(c);
    }
  };
  walk(parseHtml(html));
  return out;
}

// ── CSS text: rules, declarations, rewriting ──

function skipComment(s, i) {
  const e = s.indexOf('*/', i + 2);
  return e < 0 ? s.length : e + 2;
}

function skipString(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === q || s[j] === '\n') return j + 1;
  }
  return s.length;
}

/** Every block in the text: { prelude, open, close } (open/close: index of { and its matching }). */
export function rulesOf(css) {
  const out = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < css.length; ) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      i = skipComment(css, i);
      continue;
    }
    if (c === '"' || c === "'") {
      i = skipString(css, i);
      continue;
    }
    if (c === '{') {
      const r = { prelude: css.slice(start, i), open: i, close: css.length };
      out.push(r);
      stack.push(r);
      start = i + 1;
    } else if (c === '}') {
      const r = stack.pop();
      if (r) r.close = i;
      start = i + 1;
    } else if (c === ';') start = i + 1;
    i++;
  }
  return out;
}

/** Whitespace-, comment- and quote-insensitive form of a selector, comparable with the browser's selectorText. */
export function normSelector(s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'/g, '"')
    .replace(/\[\s*([^\]\s=~|^$*]+)\s*([~|^$*]?=)\s*([^\]"\s]+?)\s*\]/g, '[$1$2"$3"]')
    .replace(/\s+/g, ' ')
    .replace(/\s*([>+~,])\s*/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim()
    .toLowerCase();
}

/** The Nth style rule whose whole prelude is this selector (so ".card .body" never matches inside ".x.card .body"). */
export function findRule(css, selector, occurrence = 0) {
  const want = normSelector(selector);
  const hits = rulesOf(css).filter((r) => {
    const p = r.prelude.trim();
    return p && p[0] !== '@' && normSelector(p) === want;
  });
  return hits[occurrence] ?? null;
}

function indexAtTop(s, ch, from, to) {
  let depth = 0;
  for (let i = from; i < to; i++) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '*') i = skipComment(s, i) - 1;
    else if (c === '"' || c === "'") i = skipString(s, i) - 1;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ch && depth <= 0) return i;
  }
  return -1;
}

/** Declarations of a rule: name, start (of the name), vs/ve (value, without !important), stop (end of text), end (after ;). */
export function declsOf(css, r) {
  const out = [];
  const push = (a, b, semi) => {
    let i = a;
    for (;;) {
      while (i < b && /\s/.test(css[i])) i++;
      if (css.startsWith('/*', i)) {
        i = skipComment(css, i);
        continue;
      }
      break;
    }
    if (i >= b) return;
    const colon = indexAtTop(css, ':', i, b);
    if (colon < 0) return;
    let vs = colon + 1;
    while (vs < b && /\s/.test(css[vs])) vs++;
    let ve = b;
    while (ve > vs && /\s/.test(css[ve - 1])) ve--;
    const stop = ve;
    const imp = /\s*!\s*important$/i.exec(css.slice(vs, ve));
    if (imp) ve -= imp[0].length;
    out.push({ name: css.slice(i, colon).trim().toLowerCase(), start: i, vs, ve, stop, end: semi ? b + 1 : stop, semi });
  };
  let seg = r.open + 1;
  let depth = 0;
  for (let i = r.open + 1; i < r.close; ) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      i = skipComment(css, i);
      continue;
    }
    if (c === '"' || c === "'") {
      i = skipString(css, i);
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ';' && depth <= 0) {
      push(seg, i, true);
      seg = i + 1;
    }
    i++;
  }
  push(seg, r.close, false);
  return out;
}

const SIDES = ['top', 'right', 'bottom', 'left'];
const SUB = {
  padding: SIDES.map((s) => `padding-${s}`),
  margin: SIDES.map((s) => `margin-${s}`),
  inset: SIDES,
  'border-radius': ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => `border-${c}-radius`),
  'border-width': SIDES.map((s) => `border-${s}-width`),
  'border-style': SIDES.map((s) => `border-${s}-style`),
  'border-color': SIDES.map((s) => `border-${s}-color`),
  border: ['border-width', 'border-style', 'border-color'],
  ...Object.fromEntries(SIDES.map((s) => [`border-${s}`, [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`]])),
  gap: ['row-gap', 'column-gap'],
  'grid-gap': ['row-gap', 'column-gap'],
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'],
  'flex-flow': ['flex-direction', 'flex-wrap'],
  background: ['background-color', 'background-image', 'background-position', 'background-size', 'background-repeat', 'background-attachment', 'background-origin', 'background-clip'],
  font: ['font-style', 'font-variant', 'font-weight', 'font-stretch', 'font-size', 'line-height', 'font-family'],
  'place-items': ['align-items', 'justify-items'],
  'place-content': ['align-content', 'justify-content'],
  'place-self': ['align-self', 'justify-self'],
  overflow: ['overflow-x', 'overflow-y'],
};
const leaves = (p) => (SUB[p] ? SUB[p].flatMap(leaves) : [p]);
const BOX = ['padding', 'margin', 'inset', 'border-radius', 'border-width', 'border-style', 'border-color'];

function splitTop(v) {
  const out = [];
  let cur = '';
  let depth = 0;
  for (const c of v.trim()) {
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (/\s/.test(c) && depth <= 0) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

function minimize([t, r, b, l]) {
  if (r !== l) return `${t} ${r} ${b} ${l}`;
  if (t !== b) return `${t} ${r} ${b}`;
  return t === r ? t : `${t} ${r}`;
}

/** New value for shorthand `short` with its part `prop` set to `nv`; null when the shorthand can't be edited safely. */
function partReplace(short, val, prop, nv) {
  const tokens = splitTop(val);
  const hasVar = /var\(/i.test(val);
  if (BOX.includes(short)) {
    const idx = SUB[short].indexOf(prop);
    if (idx < 0 || !tokens.length || tokens.length > 4 || val.includes('/') || (hasVar && tokens.length < 4)) return null;
    const [t, r = t, b = t, l = r] = tokens;
    const four = [t, r, b, l];
    four[idx] = nv;
    return minimize(four);
  }
  if (short === 'gap' || short === 'grid-gap') {
    const idx = ['row-gap', 'column-gap'].indexOf(prop);
    if (idx < 0 || !tokens.length || tokens.length > 2 || (hasVar && tokens.length < 2)) return null;
    const two = [tokens[0], tokens[1] ?? tokens[0]];
    two[idx] = nv;
    return two[0] === two[1] ? two[0] : two.join(' ');
  }
  if (short === 'border') {
    const kind = { 'border-width': 'w', 'border-style': 's', 'border-color': 'c' }[prop];
    if (!kind) return null;
    const at = { w: -1, s: -1, c: -1 };
    const unknown = [];
    tokens.forEach((t, i) => {
      if (/^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i.test(t)) at.s = i;
      else if (/^(thin|medium|thick|-?[\d.]+[a-z%]*|calc\(.*\))$/i.test(t)) at.w = i;
      else unknown.push(i);
    });
    if (unknown.length > 1) return null;
    if (unknown.length === 1) {
      if (/var\(/i.test(tokens[unknown[0]]) && (at.w < 0 || at.s < 0)) return null;
      at.c = unknown[0];
    }
    if (at[kind] >= 0) tokens[at[kind]] = nv;
    else tokens.push(nv);
    return tokens.join(' ');
  }
  if (short === 'background' && prop === 'background-color') {
    return tokens.length === 1 && !/url\(|gradient\(|^none$/i.test(tokens[0]) ? nv : null;
  }
  if (short === 'flex-flow') {
    const isWrap = (t) => /^(nowrap|wrap|wrap-reverse)$/i.test(t);
    const i = tokens.findIndex((t) => (prop === 'flex-wrap' ? isWrap(t) : !isWrap(t)));
    if (hasVar) return null;
    if (i >= 0) tokens[i] = nv;
    else tokens.push(nv);
    return tokens.join(' ');
  }
  return null;
}

const replaceValue = (css, d, value, prop) => ({
  css: css.slice(0, d.vs) + value + css.slice(d.ve),
  at: d.start,
  prop,
  previous: css.slice(d.vs, d.ve),
});

function lineIndent(css, idx) {
  const lineStart = css.lastIndexOf('\n', idx - 1) + 1;
  return /^[ \t]*/.exec(css.slice(lineStart))[0];
}

/** Set prop in rule r: replace its declaration, or the matching part of a shorthand that sets it, or add it. */
export function setDecl(css, r, prop, value) {
  const want = new Set(leaves(prop));
  const related = declsOf(css, r).filter((d) => leaves(d.name).some((l) => want.has(l)));
  const last = related[related.length - 1];
  if (last && last.name === prop) return replaceValue(css, last, value, prop);
  if (last && leaves(prop).every((l) => leaves(last.name).includes(l))) {
    const nv = partReplace(last.name, css.slice(last.vs, last.ve), prop, value);
    if (nv !== null) return replaceValue(css, last, nv, last.name);
  }
  // Add it after the last declaration (later declarations win), in the rule's own style.
  const ds = declsOf(css, r);
  const tail = ds[ds.length - 1];
  const body = css.slice(r.open + 1, r.close);
  const at = tail ? (tail.semi ? tail.end : tail.stop) : r.open + 1;
  const pre = tail && !tail.semi ? ';' : '';
  const text = body.includes('\n')
    ? `${pre}\n${tail ? lineIndent(css, tail.start) : lineIndent(css, r.open) + '  '}${prop}: ${value};`
    : `${pre} ${prop}: ${value};${body.length ? '' : ' '}`;
  return { css: css.slice(0, at) + text + css.slice(at), at: at + text.indexOf(prop), prop, previous: null };
}

/** Remove the last declaration of prop from rule r, with the whitespace before it. */
export function removeDecl(css, r, prop) {
  const d = declsOf(css, r).filter((x) => x.name === prop).pop();
  if (!d) return { css, at: r.open, prop, previous: null };
  let a = d.start;
  while (a > r.open + 1 && /\s/.test(css[a - 1])) a--;
  return { css: css.slice(0, a) + css.slice(d.end), at: a, prop, previous: css.slice(d.vs, d.ve) };
}

// ── Structural edits in .html source: delete, wrap in an auto-layout frame, add a modifier class ──
//
// The browser sends each element as a path from <body>: [{ tag, i }, …] (i = index among element children, the
// picker's own nodes not counted) plus its class and id. The server walks the same path in the source tree and
// refuses on any mismatch: elements made by scripts (or by a framework) aren't in the file.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const CLOSES_P = new Set(['address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);

function tagEnd(html, i) {
  for (let q = ''; i < html.length; i++) {
    const c = html[i];
    if (q) {
      if (c === q) q = '';
    } else if (c === '"' || c === "'") q = c;
    else if (c === '>') return i + 1;
  }
  return html.length;
}

/** Element tree of an HTML text: { tag, start, openEnd, end, attrs, children, parent } with source offsets. */
export function parseHtml(html) {
  const root = { tag: '#root', start: 0, openEnd: 0, end: html.length, attrs: '', children: [], parent: null };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  for (let i = 0; i < html.length; ) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 4);
      i = e < 0 ? html.length : e + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      i = tagEnd(html, lt);
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][\w:-]*)/.exec(html.slice(lt, lt + 80));
    if (!m) {
      i = lt + 1;
      continue;
    }
    const tag = m[2].toLowerCase();
    const gt = tagEnd(html, lt + m[0].length);
    if (m[1]) {
      const k = stack.map((n) => n.tag).lastIndexOf(tag);
      if (k > 0) while (stack.length > k) stack.pop().end = stack.length === k ? gt : lt;
      i = gt;
      continue;
    }
    const t = top().tag;
    if ((t === 'p' && CLOSES_P.has(tag)) || (t === tag && /^(li|option|tr|dt|dd)$/.test(tag)) || (/^(td|th)$/.test(t) && /^(td|th|tr)$/.test(tag))) stack.pop().end = lt;
    const node = { tag, start: lt, openEnd: gt, end: gt, attrs: html.slice(lt + m[0].length, gt - 1), children: [], parent: top() };
    top().children.push(node);
    if (VOID.has(tag) || html[gt - 2] === '/') {
      i = gt;
      continue;
    }
    if (RAW.has(tag)) {
      const re = new RegExp(`</${tag}\\s*>`, 'ig');
      re.lastIndex = gt;
      const mm = re.exec(html);
      node.end = mm ? mm.index + mm[0].length : html.length;
      i = node.end;
      continue;
    }
    stack.push(node);
    i = gt;
  }
  while (stack.length > 1) stack.pop().end = html.length;
  return root;
}

function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}
const normClass = (c) => (c || '').trim().split(/\s+/).filter(Boolean).join(' ');

function find(root, tag) {
  for (const c of root.children) {
    if (c.tag === tag) return c;
    const d = find(c, tag);
    if (d) return d;
  }
  return null;
}

/** The source element for a browser path; throws when it isn't there (generated by script) or differs. */
function locateEl(tree, t, rel) {
  if (!t || !Array.isArray(t.path) || !t.path.length || t.path.length > 64) fail(400, 'invalid element path');
  let node = find(tree, 'body');
  if (!node) fail(404, `no <body> in ${rel}`);
  for (const s of t.path) {
    const kid = Number.isInteger(s?.i) ? node.children[s.i] : null;
    if (!kid || kid.tag !== String(s.tag).toLowerCase()) fail(404, 'generated by script — the element is not in the source file');
    node = kid;
  }
  if (normClass(attr(node.attrs, 'class')) !== normClass(t.cls)) fail(409, 'element differs from the source file (class changed by script?)');
  if ((attr(node.attrs, 'id') ?? '') !== (t.id ?? '')) fail(409, 'element differs from the source file (id)');
  return node;
}

/** A destination parent: like locateEl, and an empty path is <body>. */
function locateParent(tree, t, rel) {
  if (t && Array.isArray(t.path) && !t.path.length) {
    const body = find(tree, 'body');
    if (!body) fail(404, `no <body> in ${rel}`);
    return body;
  }
  return locateEl(tree, t, rel);
}

/** Where an element's content ends: the start of its closing tag. */
function innerEnd(text, n) {
  const i = text.lastIndexOf('</', n.end);
  return i >= n.openEnd && text.slice(i + 2, i + 2 + n.tag.length).toLowerCase() === n.tag ? i : n.end;
}

/** Apply { at, end, text } edits made against the original text; they must not overlap. */
function applyEdits(text, edits) {
  const sorted = [...edits].sort((x, y) => y.at - x.at || y.end - y.at - (x.end - x.at));
  for (let k = 1; k < sorted.length; k++) if (sorted[k].end > sorted[k - 1].at) fail(400, 'the edits overlap');
  let out = text;
  for (const e of sorted) out = out.slice(0, e.at) + e.text + out.slice(e.end);
  return out;
}

const lineStartOf = (s, i) => s.lastIndexOf('\n', i - 1) + 1;
/** Is the element the only thing on its line(s)? Then removing it removes the line. */
function ownLine(s, n) {
  const a = lineStartOf(s, n.start);
  let b = s.indexOf('\n', n.end);
  if (b < 0) b = s.length;
  return !s.slice(a, n.start).trim() && !s.slice(n.end, b).trim() ? { a, b: Math.min(b + 1, s.length) } : null;
}

function validDecls(decls) {
  if (!Array.isArray(decls) || !decls.length || decls.length > 32) fail(400, 'no declarations');
  for (const d of decls) {
    if (typeof d?.prop !== 'string' || !/^-?[a-z][a-z0-9-]*$/i.test(d.prop)) fail(400, 'invalid property');
    if (typeof d.value !== 'string' || !d.value.trim() || d.value.length > 1000 || /[;{}<\n\r]|\/\*|\*\//.test(d.value)) fail(400, `invalid value for ${d.prop}`);
  }
  return decls;
}

/** Add a rule at the end of a stylesheet text, in the style of its last rule (one-line or multi-line, indent). */
function appendRule(css, selector, decls) {
  const rules = rulesOf(css).filter((r) => r.prelude.trim() && r.prelude.trim()[0] !== '@');
  const last = rules[rules.length - 1];
  const body = decls.map((d) => `${d.prop}: ${d.value};`);
  if (!last) {
    const lead = css.endsWith('\n') || !css ? '' : '\n';
    return { css: `${css}${lead}${selector} { ${body.join(' ')} }\n`, at: css.length + lead.length };
  }
  const preStart = last.open - last.prelude.length + (last.prelude.length - last.prelude.trimStart().length);
  const indent = lineIndent(css, preStart);
  const multi = css.slice(last.open, last.close).includes('\n');
  const text = multi
    ? `\n${indent}${selector} {\n${body.map((b) => `${indent}  ${b}`).join('\n')}\n${indent}}`
    : `\n${indent}${selector} { ${body.join(' ')} }`;
  return { css: css.slice(0, last.close + 1) + text + css.slice(last.close + 1), at: last.close + 2 + indent.length };
}

/** Put a rule into the target stylesheet: a .css file, or the Nth <style> block of an .html file (made if missing). */
function addRuleTo(text, isHtml, styleIndex, selector, decls) {
  if (!isHtml) return appendRule(text, selector, decls);
  const blocks = styleBlocks(text);
  const b = blocks[Number.isInteger(styleIndex) && blocks[styleIndex] ? styleIndex : blocks.length - 1];
  if (!b) {
    const at = text.search(/<\/head\s*>/i);
    if (at < 0) fail(404, 'no <style> block or </head> to add the rule to');
    const block = `  <style>\n    ${selector} { ${decls.map((d) => `${d.prop}: ${d.value};`).join(' ')} }\n  </style>\n`;
    return { css: text.slice(0, at) + block + text.slice(at), at: at + 12 };
  }
  const out = appendRule(text.slice(b.start, b.end), selector, decls);
  return { css: text.slice(0, b.start) + out.css + text.slice(b.end), at: b.start + out.at };
}

const INSERT_TAGS = new Set(['div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** { tag, cls, text?, children? } → one line of HTML: allowed tags, one fig-… class each, escaped text; ≤ 200 elements. */
function buildMarkup(node) {
  let count = 0;
  const walk = (n, depth) => {
    if (!n || typeof n !== 'object' || depth > 8 || ++count > 200) fail(400, 'invalid markup');
    if (!INSERT_TAGS.has(n.tag)) fail(400, `tag ${String(n.tag).slice(0, 20)} is not allowed`);
    if (!/^fig-[a-z0-9-]{1,100}$/.test(String(n.cls))) fail(400, 'invalid class');
    const text = n.text === undefined ? '' : escText(String(n.text).slice(0, 500));
    const kids = Array.isArray(n.children) ? n.children.map((c) => walk(c, depth + 1)).join('') : '';
    return `<${n.tag} class="${n.cls}">${text}${kids}</${n.tag}>`;
  };
  return walk(node, 0);
}

const freeName = (base, texts, n = 1) => {
  const used = (k) => texts.some((t) => new RegExp(`(^|[\\s"'.])${base}${k}(?![\\w-])`).test(t));
  while (used(n)) n++;
  return `${base}${n}`;
};

export function structEdit(rootReal, msg, write) {
  const file = resolveFile(rootReal, msg.file, false);
  if (!/\.html?$/i.test(file)) fail(400, 'structural edits work on .html files only');
  const rel = path.relative(rootReal, file).split(path.sep).join('/');
  const text = fs.readFileSync(file, 'utf8');
  const tree = parseHtml(text);
  // A rule may go to a .css file instead of this page's <style> block.
  const ruleFile = msg.rule?.file && !msg.rule.sameFile ? resolveFile(rootReal, msg.rule.file, msg.rule.fsPath === true) : file;
  const ruleText = ruleFile === file ? null : fs.readFileSync(ruleFile, 'utf8');
  let next = text;
  let line = 1;
  let name = '';

  const addRule = (selector, decls) => {
    if (ruleFile === file) {
      const out = addRuleTo(next, true, msg.rule?.styleIndex, selector, decls);
      next = out.css;
      return out.at;
    }
    return addRuleTo(ruleText, /\.html?$/i.test(ruleFile), msg.rule?.styleIndex, selector, decls);
  };

  if (msg.op === 'delete') {
    const nodes = (msg.targets ?? []).map((t) => locateEl(tree, t, rel));
    if (!nodes.length || nodes.length > 100) fail(400, 'nothing to delete');
    if (nodes.some((a) => nodes.some((b) => a !== b && a.start <= b.start && b.end <= a.end))) fail(400, 'elements are nested');
    for (const n of [...nodes].sort((x, y) => y.start - x.start)) {
      const r = ownLine(next, n) ?? { a: n.start, b: n.end };
      next = next.slice(0, r.a) + next.slice(r.b);
    }
    line = text.slice(0, Math.min(...nodes.map((n) => n.start))).split('\n').length;
  } else if (msg.op === 'move') {
    // moves: [{ targets: [element…], parent: element, index }] — one per instance in Main component mode.
    const moves = Array.isArray(msg.moves) ? msg.moves : [];
    if (!moves.length || moves.length > 100) fail(400, 'nothing to move');
    const edits = [];
    let first = Infinity;
    for (const mv of moves) {
      const nodes = (Array.isArray(mv?.targets) ? mv.targets : []).map((t) => locateEl(tree, t, rel)).sort((x, y) => x.start - y.start);
      if (!nodes.length || nodes.length > 100) fail(400, 'nothing to move');
      if (nodes.some((a) => nodes.some((b) => a !== b && a.start <= b.start && b.end <= a.end))) fail(400, 'elements are nested');
      const parent = locateParent(tree, mv.parent, rel);
      if (nodes.some((n) => n.start <= parent.start && parent.end <= n.end)) fail(400, "can't move an element into itself or its own descendant");
      const rest = parent.children.filter((c) => !nodes.includes(c));
      const index = Number.isInteger(mv.index) ? Math.max(0, Math.min(mv.index, rest.length)) : rest.length;
      const before = rest[index] ?? null;
      const last = rest[rest.length - 1] ?? null;
      const pieces = nodes.map((n) => text.slice(n.start, n.end));
      const ownBefore = before && ownLine(text, before);
      const ownLast = !before && last && ownLine(text, last);
      if (ownBefore) {
        const indent = text.slice(ownBefore.a, before.start);
        edits.push({ at: ownBefore.a, end: ownBefore.a, text: pieces.map((x) => `${indent}${x}\n`).join('') });
      } else if (before) edits.push({ at: before.start, end: before.start, text: pieces.join('') });
      else if (ownLast) {
        const indent = text.slice(ownLast.a, last.start);
        edits.push({ at: ownLast.b, end: ownLast.b, text: pieces.map((x) => `${indent}${x}\n`).join('') });
      } else edits.push({ at: innerEnd(text, parent), end: innerEnd(text, parent), text: pieces.join('') });
      for (const n of nodes) {
        const r = ownLine(text, n) ?? { a: n.start, b: n.end };
        edits.push({ at: r.a, end: r.b, text: '' });
      }
      first = Math.min(first, edits[edits.length - nodes.length - 1].at, ...nodes.map((n) => n.start));
    }
    next = applyEdits(text, edits);
    line = text.slice(0, first).split('\n').length;
  } else if (msg.op === 'insert') {
    // node: { tag, cls, text?, children? } built from a Figma component; rules: [{ selector: '.fig-…', decls }].
    const parent = locateParent(tree, msg.parent, rel);
    const markup = buildMarkup(msg.node);
    const rest = parent.children;
    const index = Number.isInteger(msg.index) ? Math.max(0, Math.min(msg.index, rest.length)) : rest.length;
    const before = rest[index] ?? null;
    const last = rest[rest.length - 1] ?? null;
    const ownBefore = before && ownLine(text, before);
    const ownLast = !before && last && ownLine(text, last);
    let edit;
    if (ownBefore) edit = { at: ownBefore.a, text: `${text.slice(ownBefore.a, before.start)}${markup}\n` };
    else if (before) edit = { at: before.start, text: markup };
    else if (ownLast) edit = { at: ownLast.b, text: `${text.slice(ownLast.a, last.start)}${markup}\n` };
    else edit = { at: innerEnd(text, parent), text: markup };
    next = text.slice(0, edit.at) + edit.text + text.slice(edit.at);
    line = text.slice(0, edit.at).split('\n').length + (ownBefore || ownLast ? 0 : 0);
    const rules = Array.isArray(msg.rules) ? msg.rules : [];
    if (rules.length > 100) fail(400, 'too many rules');
    for (const r of rules) {
      const sel = String(r?.selector ?? '');
      if (!/^\.fig-[a-z0-9-]{1,100}$/.test(sel)) fail(400, 'invalid selector');
      // The same component placed again shares its classes.
      if (new RegExp(`${sel.replace(/[.-]/g, '\\$&')}\\s*\\{`).test(next)) continue;
      next = addRuleTo(next, true, undefined, sel, validDecls(r.decls)).css;
    }
    name = msg.node?.cls ?? '';
  } else if (msg.op === 'duplicate') {
    // Each element is copied right after itself (without its id, which must stay unique).
    const nodes = (Array.isArray(msg.targets) ? msg.targets : []).map((t) => locateEl(tree, t, rel));
    if (!nodes.length || nodes.length > 100) fail(400, 'nothing to duplicate');
    if (nodes.some((a) => nodes.some((b) => a !== b && a.start <= b.start && b.end <= a.end))) fail(400, 'elements are nested');
    const edits = nodes.map((n) => {
      const piece = text.slice(n.start, n.end).replace(/^(<[^>]*?)\s+id\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '$1');
      const own = ownLine(text, n);
      return own ? { at: own.b, end: own.b, text: `${text.slice(own.a, n.start)}${piece}\n` } : { at: n.end, end: n.end, text: piece };
    });
    next = applyEdits(text, edits);
    line = text.slice(0, Math.min(...nodes.map((n) => n.start))).split('\n').length + 1;
  } else if (msg.op === 'wrap') {
    // targets: one group of siblings; groups: the same siblings in several component instances (one name, one rule).
    const decls = validDecls(msg.decls);
    const lists = Array.isArray(msg.groups) ? msg.groups : [msg.targets ?? []];
    if (!lists.length || lists.length > 100) fail(400, 'nothing to wrap');
    const groups = lists.map((targets) => {
      const nodes = (Array.isArray(targets) ? targets : []).map((t) => locateEl(tree, t, rel)).sort((x, y) => x.start - y.start);
      if (!nodes.length || nodes.length > 100) fail(400, 'nothing to wrap');
      if (nodes.some((n) => n.parent !== nodes[0].parent)) fail(400, 'the elements must have the same parent');
      return nodes;
    });
    groups.sort((x, y) => x[0].start - y[0].start);
    for (let k = 1; k < groups.length; k++) {
      const prevEnd = Math.max(...groups[k - 1].map((n) => n.end));
      if (groups[k][0].start < prevEnd) fail(400, 'the groups overlap');
    }
    name = freeName('auto-layout-', [text, ruleText ?? '']);
    // Last group first, so earlier offsets stay valid.
    for (const nodes of [...groups].reverse()) {
      const first = nodes[0];
      const own = ownLine(text, first);
      const indent = own ? text.slice(own.a, first.start) : '';
      const pieces = nodes.map((n) => text.slice(n.start, n.end));
      const wrapped = own
        ? `${indent}<div class="${name}">\n${pieces.map((p) => `${indent}  ${p.replace(/\n/g, '\n  ')}`).join('\n')}\n${indent}</div>\n`
        : `<div class="${name}">${pieces.join('')}</div>`;
      for (const n of [...nodes].reverse()) {
        const r = ownLine(next, n) ?? { a: n.start, b: n.end };
        next = next.slice(0, r.a) + (n === first ? wrapped : '') + next.slice(r.b);
      }
    }
    line = text.slice(0, groups[0][0].start).split('\n').length;
    const out = addRule(`.${name}`, decls);
    if (ruleText !== null) {
      write(ruleFile, ruleText, out.css);
    }
  } else {
    // modifier: <div class="card"> → <div class="card card--2"> plus .card.card--2 { … }
    const decls = validDecls(msg.decls);
    const base = String(msg.base ?? '');
    if (!/^-?[_a-zA-Z][\w-]*$/.test(base)) fail(400, 'invalid class');
    const node = locateEl(tree, msg.target, rel);
    if (!normClass(attr(node.attrs, 'class')).split(' ').includes(base)) fail(409, `element has no class ${base} in the source file`);
    name = freeName(`${base}--`, [text, ruleText ?? ''], Number.isInteger(msg.n) && msg.n > 0 ? msg.n : 1);
    const m = /(\sclass\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(node.attrs);
    const attrStart = node.start + 1 + node.tag.length + m.index;
    const valueEnd = attrStart + m[0].length - (m[4] === undefined ? 1 : 0);
    const add = m[4] === undefined ? ` ${name}` : '';
    next = m[4] === undefined ? next.slice(0, valueEnd) + add + next.slice(valueEnd) : next.slice(0, attrStart) + `${m[1]}"${m[4]} ${name}"` + next.slice(attrStart + m[0].length);
    line = text.slice(0, node.start).split('\n').length;
    const out = addRule(`.${base}.${name}`, decls);
    if (ruleText !== null) write(ruleFile, ruleText, out.css);
  }
  write(file, text, next);
  return { ok: true, file: rel, line, name, writes: 1 + (ruleText !== null && msg.op !== 'delete' ? 1 : 0) };
}

// ── Standalone ──

const self = fileURLToPath(import.meta.url);
let isMain = false;
try {
  isMain = !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self);
} catch {
  isMain = false;
}
if (isMain) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(name);
    return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
  };
  const root = path.resolve(arg('--root', '.'));
  const port = Number(arg('--port', process.env.ELEMENT_PICKER_APPLY_PORT || 47382));
  const handler = createApplyHandler({ root });
  http
    .createServer((req, res) => {
      if (!handler(req, res)) res.writeHead(404).end();
    })
    .listen(port, '127.0.0.1', () =>
      console.error(`[element-picker apply] writing .css/.html edits under ${root} — http://127.0.0.1:${port}${APPLY_PATH}`),
    );
}
