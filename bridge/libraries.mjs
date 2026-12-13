// Element picker → design libraries for Edit mode. No dependencies, no Claude involved.
//
// Analyzes a URL into one shape the panel uses for swatches, text styles and spacing / radius suggestions:
//   { id, name, source, url, colors: [{ name, value, cssVar? }], text: [{ name, fontFamily, fontSize, fontWeight,
//     lineHeight, letterSpacing, cssVar? }], spacing: [{ name, value, cssVar? }], radius: [{ name, value, cssVar? }],
//     components: [{ name, key?, description?, nodeId?, thumbnail?, variants?: [{ name, nodeId, key? }] }], notes: [string],
//     fileKey? (Figma) }
// Sources: a Figma file (REST API: published styles, components, local variables), a tokens.json (Tokens Studio or W3C
// DTCG), a CSS file (custom properties), or any web page (its CSS variables, most-used colors and fonts).
// Results are stored in <root>/.element-picker/libraries.json. The apply server mounts this (createApplyHandler).
//
// Fetching is done here, not in the browser: only http(s), 5 MB and 10 s per response, and never to private or
// link-local addresses (localhost is allowed), checked on every DNS answer and redirect.
// Figma token: env FIGMA_TOKEN, else ~/.claude/element-picker/figma-token (mode 0600; ELEMENT_PICKER_FIGMA_TOKEN_FILE
// overrides the path). It is never sent back to the page and never logged. ELEMENT_PICKER_FIGMA_API overrides the
// API base (tests).
//
// Components (Figma): thumbnails are fetched here and cached in <root>/.element-picker/thumbs/ (served by GET
// /library/thumb, cache only); /library/component-css maps a component's node to CSS (fills, strokes, radius, auto
// layout, shadows, its first text); /library/link keeps <root>/.element-picker/component-map.json (element ↔ component).
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const LIBRARIES_PATH = '/__element-picker/libraries';
const LIB = '/__element-picker/library/';
const MAX_FETCH = 5 * 1024 * 1024;
const TIMEOUT = 10_000;
const MAX_SHEETS = 10;
const MAX_BODY = 16 * 1024;
const MAX_IMPORT = 2 * 1024 * 1024;

const err = (status, reason, extra = {}) => Object.assign(new Error(reason), { status, ...extra });

// ── Safe fetch ──

const v4 = (ip) => ip.split('.').map(Number);
/** 'loopback' (allowed), 'private' (refused: RFC 1918, link-local, CGNAT, unique-local, multicast …) or 'public'. */
export function ipKind(ip) {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const dotted = /^(?:0*:)*:?ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (dotted) return ipKind(dotted[1]);
    const hex = /^(?:0*:)*:?ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);
    if (hex) {
      const a = parseInt(hex[1], 16);
      const b = parseInt(hex[2], 16);
      return ipKind(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`);
    }
    if (v === '::1') return 'loopback';
    if (v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || v.startsWith('64:ff9b:') || v.startsWith('2002:')) return 'private';
    return 'public';
  }
  if (!net.isIPv4(ip)) return 'private';
  const [a, b] = v4(ip);
  if (a === 127) return 'loopback';
  if (a === 0 || a === 10 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))) {
    return 'private';
  }
  return 'public';
}

/** DNS lookup that refuses private answers, so the connection goes to the address that was checked. */
function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { all: true, family: options?.family || 0 }, (e, addrs) => {
    if (e) return cb(e);
    const bad = addrs.find((a) => ipKind(a.address) === 'private');
    if (bad || !addrs.length) return cb(err(403, `${hostname} is a private network address; libraries can't be fetched from it`, { code: 'EPRIVATE' }));
    if (options?.all) cb(null, addrs);
    else cb(null, addrs[0].address, addrs[0].family);
  });
}

/** GET url → { status, type, body, url }. Rejects with { status, message } on anything unsafe or too slow / large. */
export function safeFetch(url, { headers = {}, max = MAX_FETCH, timeout = TIMEOUT, redirects = 5, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return reject(err(400, 'not a valid URL'));
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(err(400, 'only http and https URLs can be analyzed'));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && ipKind(host) === 'private') return reject(err(403, `${host} is a private network address; libraries can't be fetched from it`));
    let done = false;
    const settle = (fn, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(v);
    };
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method: 'GET', headers: { 'user-agent': 'element-picker', accept: '*/*', ...headers }, lookup: safeLookup });
    const timer = setTimeout(() => {
      settle(reject, err(504, `${u.host} didn't answer within ${timeout / 1000} s`));
      req.destroy();
    }, timeout);
    req.on('response', (res) => {
      const loc = res.headers.location;
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && loc) {
        res.resume();
        if (!redirects) return settle(reject, err(502, 'too many redirects'));
        const next = new URL(loc, u);
        // Credentials only follow a redirect on the same origin.
        const h = next.origin === u.origin ? headers : Object.fromEntries(Object.entries(headers).filter(([k]) => !/token|authorization|cookie/i.test(k)));
        return settle(resolve, safeFetch(next.href, { headers: h, max, timeout, redirects: redirects - 1, binary }));
      }
      if (Number(res.headers['content-length']) > max) {
        req.destroy();
        return settle(reject, err(413, `${u.host} sent more than ${max / 1024 / 1024} MB`));
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > max) {
          settle(reject, err(413, `${u.host} sent more than ${max / 1024 / 1024} MB`));
          req.destroy();
        } else chunks.push(c);
      });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        settle(resolve, { status: res.statusCode, type: String(res.headers['content-type'] || ''), body: binary ? buf : buf.toString('utf8'), url: u.href });
      });
      res.on('error', (e) => settle(reject, err(502, `couldn't read ${u.host}: ${e.message}`)));
    });
    req.on('error', (e) => settle(reject, e.status ? e : err(502, `couldn't fetch ${u.host}: ${e.code || e.message}`)));
    req.end();
  });
}

// ── Shared helpers ──

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const round = (n, d = 2) => +Number(n).toFixed(d);
const COLOR_FN = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const NAMED = new Set(['black', 'white', 'red', 'green', 'blue', 'gray', 'grey', 'orange', 'purple', 'yellow', 'pink', 'teal', 'navy', 'silver', 'maroon', 'olive', 'lime', 'aqua', 'fuchsia', 'cyan', 'magenta']);
export const isColor = (v) => /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || COLOR_FN.test(v) || NAMED.has(String(v).toLowerCase());
const isLength = (v) => /^-?(?:\d*\.)?\d+(?:px|rem|em)?$/i.test(String(v).trim());
const px = (v) => (typeof v === 'number' ? `${round(v)}px` : /^-?(?:\d*\.)?\d+$/.test(String(v).trim()) ? `${String(v).trim()}px` : String(v).trim());
const WEIGHT_NAMES = { thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, normal: 400, book: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900 };
const weight = (v) => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'number' || /^\d+$/.test(String(v))) return String(v);
  const w = WEIGHT_NAMES[String(v).toLowerCase().replace(/[\s_-]|italic/g, '')];
  return w ? String(w) : undefined;
};
const family = (v) => {
  if (v === undefined || v === null || v === '') return undefined;
  const list = Array.isArray(v) ? v : [v];
  return list.map((f) => (/[\s]/.test(String(f).trim()) && !/^["']/.test(String(f).trim()) && !/,/.test(String(f)) ? `"${String(f).trim()}"` : String(f).trim())).join(', ');
};
const kindOfName = (name) => {
  const n = name.toLowerCase();
  if (/radius|rounded|corner/.test(n)) return 'radius';
  if (/font-?family|typeface|(^|[-_/.])fonts?($|[-_/.])/.test(n) && !/size|weight|height|spacing/.test(n)) return 'font';
  if (/(font|text)[-_/.]?size|(^|[-_/.])fs[-_/.]/.test(n)) return 'fontSize';
  if (/spac|gap|gutter|pad|margin|inset|(^|[-_/.])(s|sp)[-_/.]?\d/.test(n)) return 'spacing';
  return '';
};
function emptyLib(source, url, name) {
  return { id: crypto.createHash('sha1').update(url).digest('hex').slice(0, 10), name, source, url, colors: [], text: [], spacing: [], radius: [], components: [], notes: [] };
}
const dedupe = (list, key = (x) => x.name) => {
  const seen = new Set();
  return list.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
};

// ── CSS custom properties ──

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
/** First definition of every --custom-property. */
export function cssVars(css) {
  const vars = new Map();
  const re = /(?:^|[;{\s])(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]*)/g;
  let m;
  const text = stripComments(css);
  while ((m = re.exec(text))) if (!vars.has(m[1]) && m[2].trim()) vars.set(m[1], m[2].trim().replace(/\s*!important$/, ''));
  return vars;
}
function resolveVar(value, vars, depth = 0) {
  if (depth > 8) return value;
  return value.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^()]*))?\)/g, (all, name, fb) => {
    const v = vars.get(name) ?? fb;
    return v === undefined ? all : resolveVar(v.trim(), vars, depth + 1);
  });
}
/** Sort custom properties into colors, fonts, font sizes, spacing and radius, by value and name. */
export function classifyVars(vars, lib) {
  for (const [name, raw] of vars) {
    const value = resolveVar(raw, vars);
    const short = name.slice(2);
    const kind = kindOfName(short);
    if (isColor(value)) lib.colors.push({ name: short, value, cssVar: name });
    else if (kind === 'font') lib.text.push({ name: short, fontFamily: value, cssVar: name });
    else if (kind === 'fontSize' && isLength(value)) lib.text.push({ name: short, fontSize: value, cssVar: name });
    else if (kind === 'radius' && isLength(value)) lib.radius.push({ name: short, value, cssVar: name });
    else if (kind === 'spacing' && isLength(value)) lib.spacing.push({ name: short, value, cssVar: name });
  }
  return lib;
}

export function analyzeCss(css, url, name = fileName(url)) {
  return classifyVars(cssVars(css), emptyLib('css', url, name));
}

const fileName = (url) => {
  try {
    const u = new URL(url);
    return decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.host);
  } catch {
    return url;
  }
};

// ── Web page: CSS variables, most-used colors and fonts ──

const attrOf = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined);
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;
const FN = /\b(?:rgba?|hsla?)\([^()]*\)/gi;
const normHex = (h) => {
  h = h.toLowerCase();
  return h.length === 4 || h.length === 5 ? `#${[...h.slice(1)].map((c) => c + c).join('')}` : h;
};
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|inherit|initial|unset|emoji|math)$/i;

export async function analyzePage(html, url, fetcher = safeFetch) {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim();
  const lib = emptyLib('page', url, title || new URL(url).host);
  const sheets = [];
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) sheets.push(m[1]);
  const links = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((t) => /(^|\s)stylesheet(\s|$)/i.test(attrOf(t, 'rel') || ''))
    .map((t) => attrOf(t, 'href'))
    .filter(Boolean)
    .map((h) => {
      try {
        return new URL(h.replace(/&amp;/g, '&'), url);
      } catch {
        return null;
      }
    })
    .filter((u) => u && (u.protocol === 'http:' || u.protocol === 'https:'));
  const origin = new URL(url).origin;
  // Same-origin sheets first; MAX_SHEETS in all.
  const order = [...links.filter((u) => u.origin === origin), ...links.filter((u) => u.origin !== origin)].slice(0, MAX_SHEETS);
  if (links.length > MAX_SHEETS) lib.notes.push(`Read the first ${MAX_SHEETS} of ${links.length} stylesheets.`);
  for (const u of order) {
    try {
      const r = await fetcher(u.href);
      if (r.status >= 200 && r.status < 300) sheets.push(r.body);
      else lib.notes.push(`${fileName(u.href)}: HTTP ${r.status}`);
    } catch (e) {
      lib.notes.push(`${fileName(u.href)}: ${e.message}`);
    }
  }
  const css = sheets.join('\n');
  const vars = cssVars(css);
  classifyVars(vars, lib);
  // Most-used literal colors and fonts, beyond the variables.
  const known = new Set(lib.colors.map((c) => (c.value.startsWith('#') ? normHex(c.value) : c.value.replace(/\s+/g, ''))));
  const colorUse = new Map();
  const fontUse = new Map();
  const decl = /(?:^|[;{\s])([a-z-]+)\s*:\s*([^;{}]+)/gi;
  let m;
  const text = stripComments(css);
  while ((m = decl.exec(text))) {
    const prop = m[1].toLowerCase();
    const val = m[2];
    if (prop.startsWith('--')) continue;
    if (/color|background|border|fill|stroke|outline|shadow/.test(prop)) {
      for (const c of [...(val.match(HEX) ?? []).map(normHex), ...(val.match(FN) ?? []).map((f) => f.replace(/\s+/g, ''))]) {
        if (!known.has(c)) colorUse.set(c, (colorUse.get(c) ?? 0) + 1);
      }
    }
    if (prop === 'font-family' && !/var\(/.test(val)) {
      const first = val.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '')).find((f) => f && !GENERIC.test(f));
      if (first) fontUse.set(first, { n: (fontUse.get(first)?.n ?? 0) + 1, value: val.trim() });
    }
  }
  [...colorUse].sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([value, n]) => lib.colors.push({ name: `${value} (${n}×)`, value }));
  [...fontUse].sort((a, b) => b[1].n - a[1].n).slice(0, 6).forEach(([name, f]) => lib.text.push({ name, fontFamily: f.value }));
  lib.colors = dedupe(lib.colors);
  return lib;
}

// ── tokens.json: Tokens Studio ({ value, type }) and W3C DTCG ({ $value, $type }) ──

export function analyzeTokens(json, url, name = fileName(url)) {
  const lib = emptyLib('tokens', url, name);
  const sets = new Set([...(json?.$metadata?.tokenSetOrder ?? []), ...(Array.isArray(json?.$themes) && json.$themes.length ? Object.keys(json).filter((k) => !k.startsWith('$')) : [])]);
  const flat = [];
  const isToken = (node) => node && typeof node === 'object' && !Array.isArray(node) && ('$value' in node || ('value' in node && ('type' in node || typeof node.value !== 'object')));
  const walk = (node, p, type) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const t = node.$type ?? type;
    if (isToken(node)) return void flat.push({ path: p, value: node.$value ?? node.value, type: String(node.$type ?? node.type ?? t ?? '').toLowerCase(), description: node.$description ?? node.description });
    for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) walk(v, [...p, k], t);
  };
  walk(json, [], undefined);
  const index = new Map();
  for (const tk of flat) index.set(tk.path.join('.'), tk);
  for (const tk of flat) if (tk.path.length > 1 && !index.has(tk.path.slice(1).join('.'))) index.set(tk.path.slice(1).join('.'), tk);
  const resolve = (v, depth = 0) => {
    if (depth > 10) return v;
    if (typeof v === 'string') {
      const whole = /^\{([^{}]+)\}$/.exec(v.trim());
      if (whole) {
        const tk = index.get(whole[1]);
        return tk ? resolve(tk.value, depth + 1) : v;
      }
      return v.replace(/\{([^{}]+)\}/g, (all, ref) => {
        const tk = index.get(ref);
        const r = tk ? resolve(tk.value, depth + 1) : all;
        return typeof r === 'object' ? all : String(r);
      });
    }
    if (Array.isArray(v)) return v.map((x) => resolve(x, depth + 1));
    if (v && typeof v === 'object') {
      if ('value' in v && 'unit' in v && Object.keys(v).length === 2) return `${v.value}${v.unit}`;
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x, depth + 1)]));
    }
    return v;
  };
  const dim = (v) => {
    const r = resolve(v);
    return r && typeof r === 'object' && 'value' in r ? `${r.value}${r.unit ?? 'px'}` : px(r);
  };
  const letter = (v) => {
    if (v === undefined || v === null || v === '') return undefined;
    const s = String(dim(v));
    return /%$/.test(s) ? `${round(parseFloat(s) / 100, 4)}em` : s;
  };
  const lineH = (v) => {
    if (v === undefined || v === null || v === '') return undefined;
    const r = resolve(v);
    if (/^auto$/i.test(String(r))) return 'normal';
    if (typeof r === 'number') return r <= 4 ? String(r) : `${r}px`;
    return String(dim(r));
  };
  for (const tk of flat) {
    const p = sets.has(tk.path[0]) && tk.path.length > 1 ? tk.path.slice(1) : tk.path;
    const name = p.join('/');
    const cssVar = `--${p.map(slug).join('-')}`;
    const value = resolve(tk.value);
    const type = tk.type.replace(/[\s_-]/g, '');
    if (type === 'color' && typeof value === 'string') lib.colors.push({ name, value, cssVar });
    else if (type === 'typography' && value && typeof value === 'object') {
      lib.text.push({
        name,
        fontFamily: family(value.fontFamily),
        fontSize: value.fontSize !== undefined ? dim(value.fontSize) : undefined,
        fontWeight: weight(value.fontWeight),
        lineHeight: lineH(value.lineHeight),
        letterSpacing: letter(value.letterSpacing),
      });
    } else if ((type === 'fontfamilies' || type === 'fontfamily') && value !== undefined) lib.text.push({ name, fontFamily: family(value), cssVar });
    else if (type === 'borderradius' || (/dimension|sizing|number/.test(type) && kindOfName(name) === 'radius')) lib.radius.push({ name, value: dim(value), cssVar });
    else if (type === 'spacing' || (/dimension|sizing|number/.test(type) && kindOfName(name) === 'spacing')) lib.spacing.push({ name, value: dim(value), cssVar });
  }
  for (const t of lib.text) for (const k of Object.keys(t)) if (t[k] === undefined) delete t[k];
  if (!flat.length) throw err(422, "no design tokens found in that JSON (expected Tokens Studio or W3C DTCG format)");
  return lib;
}

// ── Figma ──

const figmaApi = () => (process.env.ELEMENT_PICKER_FIGMA_API || 'https://api.figma.com').replace(/\/$/, '');
const tokenFile = () => process.env.ELEMENT_PICKER_FIGMA_TOKEN_FILE || path.join(os.homedir(), '.claude', 'element-picker', 'figma-token');
function figmaToken() {
  const env = (process.env.FIGMA_TOKEN || '').trim();
  if (env) return env;
  try {
    return fs.readFileSync(tokenFile(), 'utf8').trim() || null;
  } catch {
    return null;
  }
}
function saveFigmaToken(token) {
  const t = String(token ?? '').trim();
  if (!/^[\x21-\x7e]{8,256}$/.test(t)) throw err(400, "that doesn't look like a Figma personal access token");
  const file = tokenFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, t + '\n', { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

/** figma.com/design/:key/…, /file/:key/…, …/branch/:branchKey/… → the key to query; null: not a Figma file URL. */
export function figmaKey(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)figma\.com$/i.test(u.hostname)) return null;
  const m = /^\/(?:design|file|board|proto)\/([A-Za-z0-9]+)(?:\/[^/]*)?(?:\/branch\/([A-Za-z0-9]+))?/.exec(u.pathname);
  if (!m) return null;
  const branch = /\/branch\/([A-Za-z0-9]+)/.exec(u.pathname)?.[1];
  return branch || m[1];
}

const figHex = (c, opacity = 1) => {
  const a = round((c.a ?? 1) * opacity, 3);
  const h = (x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${a < 1 ? h(a) : ''}`;
};

export async function analyzeFigma(url, key, fetcher = safeFetch) {
  const token = figmaToken();
  if (!token) throw err(401, 'Figma needs a personal access token', { needsToken: true });
  const api = figmaApi();
  const get = async (p, opts = {}) => {
    const r = await fetcher(`${api}/v1/files/${encodeURIComponent(key)}${p}`, { headers: { 'X-Figma-Token': token }, ...opts });
    let j = null;
    try {
      j = JSON.parse(r.body);
    } catch {
      // not JSON
    }
    return { status: r.status, json: j };
  };
  const lib = emptyLib('figma', `https://www.figma.com/design/${key}`, 'Figma file');
  lib.url = url;
  lib.id = crypto.createHash('sha1').update(`figma:${key}`).digest('hex').slice(0, 10);
  const meta = await get('?depth=1');
  if (meta.status === 403 || meta.status === 401) throw err(403, 'Figma refused the token — paste a new one (it needs file read access)', { needsToken: true });
  if (meta.status === 404) throw err(404, "Figma can't find that file (check the link, or that the token's account can open it)");
  if (meta.status !== 200) throw err(502, `Figma answered ${meta.status}`);
  lib.name = meta.json?.name || lib.name;

  // Published styles: fills and type from their nodes.
  const styles = (await get('/styles')).json?.meta?.styles ?? [];
  const wanted = styles.filter((s) => s.style_type === 'FILL' || s.style_type === 'TEXT');
  const nodes = {};
  for (let i = 0; i < wanted.length; i += 100) {
    const ids = wanted.slice(i, i + 100).map((s) => s.node_id).join(',');
    Object.assign(nodes, (await get(`/nodes?ids=${encodeURIComponent(ids)}`)).json?.nodes ?? {});
  }
  const textOf = (name, st = {}) => ({
    name,
    fontFamily: family(st.fontFamily),
    fontSize: st.fontSize !== undefined ? `${round(st.fontSize)}px` : undefined,
    fontWeight: weight(st.fontWeight),
    lineHeight: st.lineHeightUnit === 'INTRINSIC_%' || st.lineHeightPx === undefined ? 'normal' : `${round(st.lineHeightPx)}px`,
    letterSpacing: st.letterSpacing !== undefined ? `${round(st.letterSpacing)}px` : undefined,
  });
  const solid = (fills) => (fills ?? []).find((x) => x.visible !== false && x.type === 'SOLID');
  const addStyle = (name, type, doc) => {
    if (!doc) return;
    if (type === 'FILL') {
      const f = solid(doc.fills);
      if (f) lib.colors.push({ name, value: figHex(f.color, f.opacity ?? 1), cssVar: `--${slug(name)}` });
    } else lib.text.push(textOf(name, doc.style));
  };
  for (const s of wanted) addStyle(s.name, s.style_type, nodes[s.node_id]?.document);
  for (const t of lib.text) for (const k of Object.keys(t)) if (t[k] === undefined) delete t[k];

  // Components: sets by their name, plus single components.
  const sets = (await get('/component_sets')).json?.meta?.component_sets ?? [];
  const comps = (await get('/components')).json?.meta?.components ?? [];
  const inSet = (c) => c.containing_frame?.containingComponentSet;
  const variantsOf = (set) =>
    comps
      .filter((c) => inSet(c) && (inSet(c).nodeId ? inSet(c).nodeId === set.node_id : inSet(c).name === set.name))
      .filter((c) => c.node_id)
      .map((c) => clean({ name: c.name, nodeId: c.node_id, key: c.key }));
  lib.components = dedupe([
    ...sets.map((c) => clean({ name: c.name, key: c.key, description: c.description, nodeId: c.node_id, thumbnail: c.thumbnail_url, variants: variantsOf(c) })),
    ...comps.filter((c) => !inSet(c) && !/=/.test(c.name)).map((c) => clean({ name: c.name, key: c.key, description: c.description, nodeId: c.node_id, thumbnail: c.thumbnail_url })),
  ]);
  lib.fileKey = key;

  // Variables (Enterprise plans only): colors, spacing and radius in the default mode.
  const vars = await get('/variables/local');
  if (vars.status === 403) lib.notes.push('Figma variables need an Enterprise plan; skipped. Styles and components are in.');
  else if (vars.status !== 200) lib.notes.push(`Figma variables: HTTP ${vars.status}; skipped.`);
  else {
    const all = vars.json?.meta?.variables ?? {};
    const cols = vars.json?.meta?.variableCollections ?? {};
    const valueOf = (v, depth = 0) => {
      const mode = cols[v.variableCollectionId]?.defaultModeId ?? Object.keys(v.valuesByMode ?? {})[0];
      const val = v.valuesByMode?.[mode];
      if (val && val.type === 'VARIABLE_ALIAS') return depth < 10 && all[val.id] ? valueOf(all[val.id], depth + 1) : undefined;
      return val;
    };
    for (const v of Object.values(all)) {
      const val = valueOf(v);
      if (val === undefined || v.remote) continue;
      const cssVar = `--${slug(v.name)}`;
      if (v.resolvedType === 'COLOR' && typeof val === 'object') lib.colors.push({ name: v.name, value: figHex(val), cssVar });
      else if (v.resolvedType === 'FLOAT' && typeof val === 'number') {
        const k = kindOfName(v.name);
        if (k === 'radius') lib.radius.push({ name: v.name, value: `${round(val)}px`, cssVar });
        else if (k === 'spacing') lib.spacing.push({ name: v.name, value: `${round(val)}px`, cssVar });
      }
    }
  }
  // Unpublished files: the /styles and /components endpoints list only published ones,
  // so read the whole file for its local styles and components, and failing that, what it uses most.
  if (!lib.colors.length || !lib.text.length || !lib.components.length) await addFromFile(lib, get, textOf, solid, addStyle);
  lib.colors = dedupe(lib.colors);
  lib.text = dedupe(lib.text);
  for (const t of lib.text) for (const k of Object.keys(t)) if (t[k] === undefined) delete t[k];
  if (!lib.colors.length && !lib.text.length && !lib.components.length) {
    lib.notes.push('No styles, components or colors found in this file. Export its variables to tokens.json and attach that instead.');
  }
  return lib;
}

const FIGMA_FILE_MAX = 100 * 1024 * 1024;

async function addFromFile(lib, get, textOf, solid, addStyle) {
  // Figma lists styles and components only for the layers it returns, and design-system files
  // can be hundreds of MB, so read a few levels deep (pages, frames, their children), then fewer.
  let full;
  let problem = '';
  for (const [depth, timeout] of [[4, 60000], [2, 30000]]) {
    try {
      full = await get(`?depth=${depth}&geometry=omit`, { max: FIGMA_FILE_MAX, timeout });
      if (full.status === 200 && full.json) break;
      problem = `Figma answered ${full.status}`;
    } catch (e) {
      problem = e.message;
    }
    full = null;
  }
  if (!full) {
    lib.notes.push(`Couldn't read the file (${problem}); only published styles and components are in.`);
    return;
  }
  const f = full.json;
  const want = (type) => (type === 'FILL' ? !lib.colors.length : !lib.text.length);

  // Local styles: their ids are the nodes that define them.
  if (want('FILL') || want('TEXT')) {
    const local = Object.entries(f.styles ?? {}).filter(([, s]) => !s.remote && (s.styleType === 'FILL' || s.styleType === 'TEXT') && want(s.styleType));
    for (let i = 0; i < local.length; i += 100) {
      const part = local.slice(i, i + 100);
      const ids = part.map(([id]) => id).join(',');
      const nodes = (await get(`/nodes?ids=${encodeURIComponent(ids)}`)).json?.nodes ?? {};
      for (const [id, s] of part) addStyle(s.name, s.styleType, nodes[id]?.document);
    }
  }

  // Local components and component sets.
  if (!lib.components.length) {
    const all = Object.entries(f.components ?? {}).filter(([, c]) => !c.remote);
    const sets = Object.entries(f.componentSets ?? {})
      .filter(([, c]) => !c.remote)
      .map(([id, c]) => clean({ name: c.name, key: c.key, description: c.description, nodeId: id, variants: all.filter(([, v]) => v.componentSetId === id).map(([vid, v]) => clean({ name: v.name, nodeId: vid, key: v.key })) }));
    const comps = all.filter(([, c]) => !c.componentSetId && !/=/.test(c.name)).map(([id, c]) => clean({ name: c.name, key: c.key, description: c.description, nodeId: id }));
    lib.components = dedupe([...sets, ...comps]).slice(0, 1000);
  }

  // No color or no text styles: the colors and text settings the file uses most.
  const noColors = !lib.colors.length;
  const noText = !lib.text.length;
  if (noColors || noText) {
    const colors = new Map();
    const texts = new Map();
    const walk = (n, depth = 0) => {
      if (!n || depth > 200 || n.visible === false) return;
      const s = solid(n.fills);
      if (s && n.type !== 'DOCUMENT' && n.type !== 'CANVAS') {
        const hex = figHex(s.color, s.opacity ?? 1);
        colors.set(hex, (colors.get(hex) ?? 0) + 1);
      }
      if (n.type === 'TEXT' && n.style) {
        const t = textOf('', n.style);
        const k = JSON.stringify(t);
        const e = texts.get(k) ?? { t, n: 0 };
        e.n++;
        texts.set(k, e);
      }
      for (const c of n.children ?? []) walk(c, depth + 1);
    };
    walk(f.document);
    if (noColors) for (const [hex] of [...colors].sort((a, b) => b[1] - a[1]).slice(0, 16)) lib.colors.push({ name: hex.toUpperCase(), value: hex });
    if (noText) {
      for (const { t } of [...texts.values()].sort((a, b) => b.n - a.n).slice(0, 10)) {
        t.name = [t.fontFamily?.split(',')[0].replace(/["']/g, ''), t.fontSize, t.fontWeight].filter(Boolean).join(' · ');
        lib.text.push(t);
      }
    }
    const used = [noColors && lib.colors.length && 'color', noText && lib.text.length && 'text'].filter(Boolean);
    if (used.length) lib.notes.push(`This file has no ${used.join(' or ')} styles, so the ${used.map((u) => (u === 'color' ? 'colors' : 'text settings')).join(' and ')} it uses most are shown instead.`);
  }
}

// ── Any URL ──

export async function analyzeUrl(url, fetcher = safeFetch) {
  const key = figmaKey(url);
  if (key) return analyzeFigma(url, key, fetcher);
  const r = await fetcher(url);
  if (r.status < 200 || r.status >= 300) throw err(502, `the URL answered HTTP ${r.status}`);
  const finalUrl = r.url || url;
  const body = r.body;
  const t = r.type.toLowerCase();
  const pathName = new URL(finalUrl).pathname.toLowerCase();
  if (/json/.test(t) || pathName.endsWith('.json') || /^\s*[{[]/.test(body)) {
    let json;
    try {
      json = JSON.parse(body);
    } catch {
      throw err(422, "that URL isn't valid JSON");
    }
    const lib = analyzeTokens(json, url);
    return lib;
  }
  if (/text\/css/.test(t) || pathName.endsWith('.css')) {
    const lib = analyzeCss(body, url);
    if (!lib.colors.length && !lib.text.length && !lib.spacing.length && !lib.radius.length) lib.notes.push('No CSS custom properties (--name: value) found.');
    return lib;
  }
  if (/html/.test(t) || /<html|<!doctype html/i.test(body.slice(0, 2000))) return analyzePage(body, url, fetcher);
  throw err(415, `can't read ${t || 'that content'}: use a Figma file, tokens.json, CSS file or web page URL`);
}

/** Drops empty values: undefined, '' and []. */
function clean(o) {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k];
  return o;
}

const ALIGN = { MIN: 'flex-start', CENTER: 'center', MAX: 'flex-end', SPACE_BETWEEN: 'space-between', BASELINE: 'baseline' };

/** A Figma node (REST JSON) → CSS longhands: fills, strokes, corner radius, auto layout, shadows, opacity, its first text. */
export function figmaNodeCss(n, { text = true } = {}) {
  const css = {};
  if (!n || typeof n !== 'object') return css;
  const solid = (list) => (list ?? []).find((x) => x && x.visible !== false && x.type === 'SOLID' && x.color);
  const isText = n.type === 'TEXT';
  if (!isText) {
    const f = solid(n.fills);
    if (f) css['background-color'] = figHex(f.color, f.opacity ?? 1);
    const s = solid(n.strokes);
    const w = n.strokeWeight ?? 1;
    if (s && w > 0) {
      css['border-width'] = `${round(w)}px`;
      css['border-style'] = n.strokeDashes?.length ? 'dashed' : 'solid';
      css['border-color'] = figHex(s.color, s.opacity ?? 1);
    }
    const r = Array.isArray(n.rectangleCornerRadii) && n.rectangleCornerRadii.length === 4 ? n.rectangleCornerRadii : typeof n.cornerRadius === 'number' ? [n.cornerRadius, n.cornerRadius, n.cornerRadius, n.cornerRadius] : null;
    if (r) ['top-left', 'top-right', 'bottom-right', 'bottom-left'].forEach((c, i) => (css[`border-${c}-radius`] = `${round(r[i])}px`));
    if (n.layoutMode === 'HORIZONTAL' || n.layoutMode === 'VERTICAL') {
      css.display = 'flex';
      css['flex-direction'] = n.layoutMode === 'HORIZONTAL' ? 'row' : 'column';
      if (n.layoutWrap === 'WRAP') css['flex-wrap'] = 'wrap';
      if (n.primaryAxisAlignItems !== 'SPACE_BETWEEN') css.gap = `${round(n.itemSpacing ?? 0)}px`;
      for (const side of ['top', 'right', 'bottom', 'left']) css[`padding-${side}`] = `${round(n[`padding${side[0].toUpperCase()}${side.slice(1)}`] ?? 0)}px`;
      css['justify-content'] = ALIGN[n.primaryAxisAlignItems] ?? 'flex-start';
      css['align-items'] = ALIGN[n.counterAxisAlignItems] ?? 'flex-start';
    }
    const shadows = (n.effects ?? [])
      .filter((e) => e && e.visible !== false && (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW') && e.color)
      .map((e) => `${e.type === 'INNER_SHADOW' ? 'inset ' : ''}${round(e.offset?.x ?? 0)}px ${round(e.offset?.y ?? 0)}px ${round(e.radius ?? 0)}px ${round(e.spread ?? 0)}px ${figHex(e.color)}`);
    if (shadows.length) css['box-shadow'] = shadows.join(', ');
  }
  if (typeof n.opacity === 'number' && n.opacity < 1) css.opacity = String(round(n.opacity, 3));
  // Type: the node itself when it is text, else its first text layer.
  const firstText = (x, depth = 0) => {
    if (!x || depth > 50 || x.visible === false) return null;
    if (x.type === 'TEXT') return x;
    for (const c of x.children ?? []) {
      const t = firstText(c, depth + 1);
      if (t) return t;
    }
    return null;
  };
  const t = text || n.type === 'TEXT' ? firstText(n) : null;
  if (t?.style) {
    const st = t.style;
    if (st.fontFamily) css['font-family'] = family(st.fontFamily);
    if (st.fontSize !== undefined) css['font-size'] = `${round(st.fontSize)}px`;
    if (st.fontWeight !== undefined) css['font-weight'] = String(weight(st.fontWeight));
    if (st.lineHeightPx !== undefined && st.lineHeightUnit !== 'INTRINSIC_%') css['line-height'] = `${round(st.lineHeightPx)}px`;
    if (st.letterSpacing) css['letter-spacing'] = `${round(st.letterSpacing)}px`;
    const c = solid(t.fills);
    if (c) css.color = figHex(c.color, c.opacity ?? 1);
  }
  return css;
}

/**
 * A Figma node → markup to place on a page: { tree: { tag, cls, text?, children? }, rules: [{ selector, decls }] }.
 * Frames become <div>s, text layers <span>s with their characters; every layer gets a class fig-<name>-<layer>
 * with the node's CSS (fills, strokes, radius, auto layout, shadows, type), sizes for fixed and empty layers.
 */
export function figmaNodeTree(doc, name = doc?.name, max = 80) {
  const rules = [];
  const used = new Map();
  let count = 0;
  const root = `fig-${slug(name || 'component') || 'component'}`;
  const cls = (layer, isRoot) => {
    const base = isRoot ? root : `${root}-${slug(layer || 'layer') || 'layer'}`;
    const k = (used.get(base) ?? 0) + 1;
    used.set(base, k);
    return k > 1 ? `${base}-${k}` : base;
  };
  const add = (c, css, at = rules.length) => {
    const r = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((k) => css[`border-${k}-radius`]);
    if (r[0] && r.every((v) => v === r[0])) {
      for (const k of ['top-left', 'top-right', 'bottom-right', 'bottom-left']) delete css[`border-${k}-radius`];
      css['border-radius'] = r[0];
    }
    const decls = Object.entries(css).map(([prop, value]) => ({ prop, value: String(value) }));
    if (decls.length) rules.splice(at, 0, { selector: `.${c}`, decls: decls.slice(0, 32) });
  };
  const walk = (n, depth, isRoot = false) => {
    if (!n || typeof n !== 'object' || n.visible === false || count >= max || depth > 6) return null;
    count++;
    const c = cls(n.name, isRoot);
    const box = n.absoluteBoundingBox;
    if (n.type === 'TEXT') {
      add(c, figmaNodeCss(n));
      return { tag: 'span', cls: c, text: String(n.characters ?? '').slice(0, 500) };
    }
    const at = rules.length;
    const css = figmaNodeCss(n, { text: false });
    const children = (n.children ?? []).map((k) => walk(k, depth + 1)).filter(Boolean);
    const sizeX = n.layoutSizingHorizontal;
    const sizeY = n.layoutSizingVertical;
    if (box && (sizeX === 'FIXED' || (!children.length && !n.layoutMode))) css.width = `${round(box.width)}px`;
    if (box && (sizeY === 'FIXED' || (!children.length && !n.layoutMode))) css.height = `${round(box.height)}px`;
    if (sizeX === 'HUG' && css.display === 'flex') css.width = 'fit-content';
    if (sizeX === 'FILL') css['align-self'] = 'stretch';
    if (!children.length && !Object.keys(css).length) return null;
    add(c, css, at);
    return { tag: 'div', cls: c, ...(children.length ? { children } : {}) };
  };
  const tree = walk(doc, 0, true) ?? { tag: 'div', cls: root };
  return { tree, rules };
}

// ── Import (Claude with the Figma MCP connector sends a library it read) ──

const IMPORT_KEYS = new Set(['name', 'source', 'url', 'fileKey', 'colors', 'text', 'spacing', 'radius', 'components', 'notes']);
const SOURCES = new Set(['claude-mcp', 'figma', 'tokens', 'css', 'page']);
const SAFE = /^[^<>{};\u0000-\u001f]*$/;

/** Checks an imported library strictly: known keys only, plain strings, size caps. Returns only the fields given. */
export function sanitizeImport(raw) {
  const bad = (why) => {
    throw err(400, `library rejected: ${why}`);
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('send { library: { name, … } }');
  for (const k of Object.keys(raw)) if (!IMPORT_KEYS.has(k)) bad(`unknown field "${String(k).slice(0, 40)}"`);
  const str = (v, what, max = 200, re = SAFE) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max || !re.test(v)) bad(`${what} must be a short plain string`);
    return v.trim();
  };
  const opt = (v, what, max, re) => (v === undefined ? undefined : str(v, what, max, re));
  const list = (v, what, max, item) => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) bad(`${what} must be an array`);
    if (v.length > max) bad(`at most ${max} ${what}`);
    return v.map((x, i) => {
      if (!x || typeof x !== 'object' || Array.isArray(x)) bad(`${what}[${i}] must be an object`);
      return item(x, `${what}[${i}]`);
    });
  };
  const only = (x, where, keys) => {
    for (const k of Object.keys(x)) if (!keys.includes(k)) bad(`${where} has an unknown field "${String(k).slice(0, 40)}"`);
  };
  const cssVar = (v, where) => opt(v, `${where}.cssVar`, 100, /^--[A-Za-z0-9_-]+$/);
  const length = /^-?(?:\d*\.)?\d+(?:px|rem|em|%)?$/;
  const out = { name: str(raw.name, 'name') };
  if (raw.source !== undefined) {
    if (!SOURCES.has(raw.source)) bad(`source must be one of ${[...SOURCES].join(', ')}`);
    out.source = raw.source;
  }
  if (raw.url !== undefined) out.url = str(raw.url, 'url', 2048, /^https?:\/\/[^\s<>"]+$/);
  if (raw.fileKey !== undefined) out.fileKey = str(raw.fileKey, 'fileKey', 64, /^[A-Za-z0-9]+$/);
  if (!out.fileKey && out.url) {
    const k = figmaKey(out.url);
    if (k) out.fileKey = k;
  }
  out.colors = list(raw.colors, 'colors', 200, (c, w) => {
    only(c, w, ['name', 'value', 'cssVar']);
    const value = str(c.value, `${w}.value`, 100);
    if (!isColor(value)) bad(`${w}.value is not a color`);
    return clean({ name: str(c.name, `${w}.name`), value, cssVar: cssVar(c.cssVar, w) });
  });
  out.text = list(raw.text, 'text', 200, (t, w) => {
    only(t, w, ['name', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'cssVar']);
    return clean({
      name: str(t.name, `${w}.name`),
      fontFamily: opt(t.fontFamily, `${w}.fontFamily`),
      fontSize: opt(t.fontSize, `${w}.fontSize`, 20, length),
      fontWeight: t.fontWeight === undefined ? undefined : String(opt(String(t.fontWeight), `${w}.fontWeight`, 4, /^[1-9]00$/)),
      lineHeight: opt(t.lineHeight, `${w}.lineHeight`, 20, /^(normal|-?(?:\d*\.)?\d+(?:px|rem|em|%)?)$/),
      letterSpacing: opt(t.letterSpacing, `${w}.letterSpacing`, 20, length),
      cssVar: cssVar(t.cssVar, w),
    });
  });
  const dim = (kind) => (d, w) => {
    only(d, w, ['name', 'value', 'cssVar']);
    return clean({ name: str(d.name, `${w}.name`), value: str(d.value, `${w}.value`, 20, length), cssVar: cssVar(d.cssVar, w) });
  };
  out.spacing = list(raw.spacing, 'spacing', 200, dim('spacing'));
  out.radius = list(raw.radius, 'radius', 200, dim('radius'));
  const node = (v, w) => opt(v, w, 64, /^[A-Za-z0-9:;_-]+$/);
  out.components = list(raw.components, 'components', 1000, (c, w) => {
    only(c, w, ['name', 'key', 'description', 'nodeId', 'thumbnail', 'variants']);
    return clean({
      name: str(c.name, `${w}.name`),
      key: opt(c.key, `${w}.key`, 100, /^[A-Za-z0-9:_-]+$/),
      description: opt(c.description, `${w}.description`, 500),
      nodeId: node(c.nodeId, `${w}.nodeId`),
      thumbnail: opt(c.thumbnail, `${w}.thumbnail`, 2048, /^https:\/\/[^\s<>"]+$/),
      variants: list(c.variants, `${w}.variants`, 200, (v, vw) => {
        only(v, vw, ['name', 'nodeId', 'key']);
        return clean({ name: str(v.name, `${vw}.name`), nodeId: str(v.nodeId, `${vw}.nodeId`, 64, /^[A-Za-z0-9:;_-]+$/), key: opt(v.key, `${vw}.key`, 100, /^[A-Za-z0-9:_-]+$/) });
      }),
    });
  });
  if (raw.notes !== undefined) {
    out.notes = list(raw.notes.map ? raw.notes.map((n) => ({ n })) : raw.notes, 'notes', 20, (x, w) => str(x.n, w, 300));
  }
  if (!['colors', 'text', 'spacing', 'radius', 'components'].some((k) => out[k])) bad('send at least one of components, colors, text, spacing, radius');
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

// ── Store and endpoints ──

function storeFile(rootReal) {
  return path.join(rootReal, '.element-picker', 'libraries.json');
}
function readStore(rootReal) {
  try {
    const j = JSON.parse(fs.readFileSync(storeFile(rootReal), 'utf8'));
    return Array.isArray(j?.libraries) ? j.libraries : [];
  } catch {
    return [];
  }
}
function writeStore(rootReal, libraries) {
  const file = storeFile(rootReal);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, libraries }, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function mapFile(rootReal) {
  return path.join(rootReal, '.element-picker', 'component-map.json');
}
function readLinks(rootReal) {
  try {
    const j = JSON.parse(fs.readFileSync(mapFile(rootReal), 'utf8'));
    return j && typeof j.links === 'object' && !Array.isArray(j.links) ? j.links : {};
  } catch {
    return {};
  }
}
function writeLinks(rootReal, links) {
  const file = mapFile(rootReal);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, links }, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

const THUMB_MAX = 3 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const thumbDir = (rootReal) => path.join(rootReal, '.element-picker', 'thumbs');
const thumbFile = (rootReal, libId, node) => path.join(thumbDir(rootReal), `${libId}-${String(node).replace(/[^\w-]/g, '_')}.png`);
const thumbPath = (libId, node) => `${LIB}thumb?lib=${encodeURIComponent(libId)}&node=${encodeURIComponent(node)}`;

/** The component (or variant) with this node id in a library: { comp, variant? }. */
function findNode(lib, nodeId) {
  for (const comp of lib?.components ?? []) {
    if (comp.nodeId === nodeId) return { comp };
    const variant = (comp.variants ?? []).find((v) => v.nodeId === nodeId);
    if (variant) return { comp, variant };
  }
  return null;
}
/** "Type=Primary, Size=Large" → "Primary, Large". */
const variantLabel = (name) => String(name).split(',').map((p) => p.split('=').pop().trim()).join(', ');
const isFigmaSource = (lib) => lib.source === 'figma' || lib.source === 'claude-mcp';
const fileKeyOf = (lib) => lib.fileKey || figmaKey(lib.url);

function send(res, status, obj) {
  if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(obj));
  return true;
}

/** (req, res) → true when it was a libraries request. allow(origin) is the apply server's origin policy. */
export function createLibrariesHandler({ root, allow }) {
  const rootReal = fs.realpathSync(path.resolve(root));
  let busy = Promise.resolve();
  const serial = (fn) => (busy = busy.then(fn, fn));
  const upsert = (lib) => {
    const list = readStore(rootReal).filter((l) => l.id !== lib.id && l.url !== lib.url);
    list.push({ ...lib, analyzedAt: new Date().toISOString() });
    writeStore(rootReal, list);
    return list[list.length - 1];
  };
  /** msg.id + msg.nodeId → a Figma library and one of its components (never an arbitrary node). */
  const figmaNode = (msg) => {
    const lib = readStore(rootReal).find((l) => l.id === msg?.id);
    if (!lib) throw err(404, 'no such library');
    const key = fileKeyOf(lib);
    if (!isFigmaSource(lib) || !key) throw err(400, `${lib.name} is not a Figma file`);
    const found = findNode(lib, String(msg?.nodeId ?? ''));
    if (!found) throw err(404, `${lib.name} has no component with node ${msg?.nodeId}`);
    return { lib, key, found };
  };
  /** The Figma node of a component (a set: its chosen variant, else the first): { lib, found, doc, name }. */
  const fetchNode = async (msg) => {
    const { lib, key, found } = figmaNode(msg);
    const token = figmaToken();
    if (!token) throw err(401, 'Figma needs a personal access token', { needsToken: true });
    const variant = found.variant ?? (found.comp.variants?.length ? found.comp.variants[0] : null);
    const nodeId = variant ? variant.nodeId : msg.nodeId;
    const r = await safeFetch(`${figmaApi()}/v1/files/${encodeURIComponent(key)}/nodes?ids=${encodeURIComponent(nodeId)}`, { headers: { 'X-Figma-Token': token }, timeout: 30000 });
    if (r.status === 401 || r.status === 403) throw err(403, 'Figma refused the token — paste a new one', { needsToken: true });
    if (r.status !== 200) throw err(502, `Figma answered ${r.status}`);
    let doc;
    try {
      doc = JSON.parse(r.body)?.nodes?.[nodeId]?.document;
    } catch {
      // not JSON
    }
    if (!doc) throw err(404, `Figma has no node ${nodeId} in ${lib.name}`);
    const name = variant && found.comp.variants?.length ? `${found.comp.name} ${variantLabel(variant.name)}` : found.comp.name;
    return { lib, found, doc, name };
  };
  /** Thumbnails for up to 40 components: published ones from thumbnail_url, the rest in one images API call. */
  const thumbs = async (msg) => {
    const lib = readStore(rootReal).find((l) => l.id === msg?.id);
    if (!lib) throw err(404, 'no such library');
    const key = fileKeyOf(lib);
    if (!isFigmaSource(lib) || !key) throw err(400, `${lib.name} is not a Figma file`);
    const nodes = [...new Set((Array.isArray(msg.nodes) ? msg.nodes : []).map(String))].filter((n) => findNode(lib, n)).slice(0, 40);
    const out = {};
    const missing = [];
    for (const n of nodes) (fs.existsSync(thumbFile(rootReal, lib.id, n)) ? (out[n] = thumbPath(lib.id, n)) : missing.push(n));
    if (!missing.length) return { ok: true, thumbs: out };
    const save = async (n, src) => {
      try {
        // Image hosts get no token.
        const r = await safeFetch(src, { binary: true, max: THUMB_MAX, timeout: 15000 });
        if (r.status !== 200 || !r.body.subarray(0, 4).equals(PNG)) return;
        fs.mkdirSync(thumbDir(rootReal), { recursive: true });
        const file = thumbFile(rootReal, lib.id, n);
        fs.writeFileSync(`${file}.tmp`, r.body);
        fs.renameSync(`${file}.tmp`, file);
        out[n] = thumbPath(lib.id, n);
      } catch {
        // no thumbnail for this one
      }
    };
    const rest = [];
    for (const n of missing) {
      const f = findNode(lib, n);
      if (!f.variant && f.comp.thumbnail) await save(n, f.comp.thumbnail);
      if (!out[n]) rest.push(n);
    }
    let reason;
    const token = figmaToken();
    if (rest.length && token) {
      try {
        const r = await safeFetch(`${figmaApi()}/v1/images/${encodeURIComponent(key)}?ids=${encodeURIComponent(rest.join(','))}&format=png&scale=1`, { headers: { 'X-Figma-Token': token }, timeout: 30000 });
        const images = r.status === 200 ? JSON.parse(r.body)?.images ?? {} : {};
        if (r.status !== 200) reason = `Figma images: HTTP ${r.status}`;
        await Promise.all(rest.filter((n) => typeof images[n] === 'string').map((n) => save(n, images[n])));
      } catch (e) {
        reason = e.message;
      }
    } else if (rest.length) reason = 'Figma needs a personal access token';
    return { ok: true, thumbs: out, ...(reason ? { reason } : {}) };
  };
  const run = async (route, msg) => {
    if (route === `${LIB}figma-token`) {
      saveFigmaToken(msg?.token);
      return { ok: true };
    }
    if (route === `${LIB}analyze` || route === `${LIB}refresh`) {
      let url = typeof msg?.url === 'string' ? msg.url.trim() : '';
      if (route === `${LIB}refresh`) {
        const lib = readStore(rootReal).find((l) => l.id === msg?.id);
        if (!lib) throw err(404, 'no such library');
        url = lib.url;
      }
      if (!url || url.length > 2048) throw err(400, 'paste a URL to analyze');
      const lib = await analyzeUrl(url);
      return { ok: true, library: await serial(() => upsert(lib)) };
    }
    if (route === `${LIB}thumbs`) return thumbs(msg);
    if (route === `${LIB}import`) {
      const incoming = sanitizeImport(msg?.library);
      return serial(() => {
        const list = readStore(rootReal);
        const old = list.find((l) => l.name === incoming.name);
        let lib;
        if (old) {
          // Same name: the fields sent replace the old ones; the rest (e.g. colors on a components-only import) stay.
          lib = { ...old };
          for (const [k, v] of Object.entries(incoming)) if (k !== 'name') lib[k] = v;
        } else {
          lib = { ...emptyLib(incoming.source ?? 'claude-mcp', incoming.url ?? `claude-mcp:${incoming.name}`, incoming.name), ...incoming };
          lib.source = incoming.source ?? 'claude-mcp';
          lib.id = crypto.createHash('sha1').update(`claude-mcp:${incoming.name}`).digest('hex').slice(0, 10);
        }
        const next = [...list.filter((l) => l !== old), { ...lib, analyzedAt: new Date().toISOString() }];
        writeStore(rootReal, next);
        return { ok: true, library: next[next.length - 1], merged: !!old };
      });
    }
    if (route === `${LIB}component-html`) {
      const { found, doc, name } = await fetchNode(msg);
      const out = figmaNodeTree(doc, name);
      return { ok: true, name, tree: out.tree, rules: out.rules, comp: found.comp.name };
    }
    if (route === `${LIB}component-css`) {
      const { lib, key, found } = figmaNode(msg);
      const token = figmaToken();
      if (!token) throw err(401, 'Figma needs a personal access token', { needsToken: true });
      // A variant set's own frame is only a container: its first (default) variant has the styling.
      const nodeId = !found.variant && found.comp.variants?.length ? found.comp.variants[0].nodeId : msg.nodeId;
      const r = await safeFetch(`${figmaApi()}/v1/files/${encodeURIComponent(key)}/nodes?ids=${encodeURIComponent(nodeId)}`, { headers: { 'X-Figma-Token': token }, timeout: 30000 });
      if (r.status === 401 || r.status === 403) throw err(403, 'Figma refused the token — paste a new one', { needsToken: true });
      if (r.status !== 200) throw err(502, `Figma answered ${r.status}`);
      let doc;
      try {
        doc = JSON.parse(r.body)?.nodes?.[nodeId]?.document;
      } catch {
        // not JSON
      }
      if (!doc) throw err(404, `Figma has no node ${nodeId} in ${lib.name}`);
      const css = figmaNodeCss(doc);
      if (!Object.keys(css).length) throw err(422, `${found.comp.name} has no fills, strokes, radius, layout, shadows or text to apply`);
      return { ok: true, css, name: found.comp.name };
    }
    if (route === `${LIB}link`) {
      const target = typeof msg?.target === 'string' ? msg.target.trim() : '';
      if (!target || target.length > 300) throw err(400, 'nothing to link');
      const { lib, key, found } = figmaNode(msg);
      const name = found.variant ? `${found.comp.name} / ${variantLabel(found.variant.name)}` : found.comp.name;
      return serial(() => {
        const links = readLinks(rootReal);
        links[target] = clean({ lib: lib.id, libName: lib.name, fileKey: key, nodeId: msg.nodeId, key: (found.variant ?? found.comp).key, name, linkedAt: new Date().toISOString() });
        writeLinks(rootReal, links);
        return { ok: true, links };
      });
    }
    if (route === `${LIB}unlink`) {
      return serial(() => {
        const links = readLinks(rootReal);
        if (!(msg?.target in links)) throw err(404, 'not linked');
        delete links[msg.target];
        writeLinks(rootReal, links);
        return { ok: true, links };
      });
    }
    if (route === `${LIB}remove`) {
      return serial(() => {
        const list = readStore(rootReal);
        const next = list.filter((l) => l.id !== msg?.id);
        if (next.length === list.length) throw err(404, 'no such library');
        writeStore(rootReal, next);
        return { ok: true };
      });
    }
    throw err(404, 'unknown libraries endpoint');
  };
  return function handleLibraries(req, res) {
    const route = (req.url || '').split('?')[0];
    if (route !== LIBRARIES_PATH && !route.startsWith(LIB)) return false;
    const origin = req.headers.origin;
    // Same-origin GETs carry no Origin header. Libraries hold no secrets (never the token).
    if (origin) {
      if (!allow(origin)) return void res.writeHead(403).end() || true;
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      if (!origin) return void res.writeHead(403).end() || true;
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
    if (route === LIBRARIES_PATH) {
      if (req.method !== 'GET') return send(res, 405, { ok: false, reason: 'GET only' });
      return send(res, 200, { ok: true, libraries: readStore(rootReal), links: readLinks(rootReal), figmaToken: !!figmaToken() });
    }
    if (route === `${LIB}thumb`) {
      // Cached thumbnails only: a GET never reaches Figma.
      if (req.method !== 'GET') return send(res, 405, { ok: false, reason: 'GET only' });
      const q = new URL(req.url, 'http://x').searchParams;
      const lib = q.get('lib') ?? '';
      const node = q.get('node') ?? '';
      if (!/^[a-f0-9]{6,40}$/.test(lib) || !/^[\w:;-]{1,100}$/.test(node)) return send(res, 400, { ok: false, reason: 'bad thumbnail id' });
      let buf;
      try {
        buf = fs.readFileSync(thumbFile(rootReal, lib, node));
      } catch {
        return send(res, 404, { ok: false, reason: 'no thumbnail' });
      }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=3600', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" });
      res.end(buf);
      return true;
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'POST only' });
    if (!origin) return send(res, 403, { ok: false, reason: 'Origin header required' });
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      return send(res, 415, { ok: false, reason: 'content-type must be application/json' });
    }
    let body = '';
    let size = 0;
    const limit = route === `${LIB}import` ? MAX_IMPORT : MAX_BODY;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > limit) {
        send(res, 413, { ok: false, reason: 'request too large' });
        req.destroy();
      } else body += chunk;
    });
    req.on('end', async () => {
      if (res.writableEnded) return;
      let msg;
      try {
        msg = JSON.parse(body);
      } catch {
        return send(res, 400, { ok: false, reason: 'invalid JSON' });
      }
      try {
        send(res, 200, await run(route, msg));
      } catch (e) {
        // Errors are answered with 200 + ok:false so the panel can show them; never with the token.
        send(res, 200, { ok: false, reason: e.status ? e.message : `internal error: ${e.message}`, ...(e.needsToken ? { needsToken: true } : {}) });
      }
    });
    return true;
  };
}
