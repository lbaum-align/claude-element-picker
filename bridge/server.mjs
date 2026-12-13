#!/usr/bin/env node
// Element picker → Claude bridge. No dependencies.
//  • HTTP on 127.0.0.1:47381: the picker in the browser POSTs each pick to /pick; it lands in the shared inbox.
//    Only pages served from localhost / 127.0.0.1 / [::1] / *.localhost may send (other origins: ELEMENT_PICKER_ORIGINS,
//    comma-separated, e.g. "http://192.168.1.20:5173"), so a website you visit can't put text into your Claude session.
//  • MCP over stdio: tools get_picked_elements and wait_for_pick read the inbox.
// The UserPromptSubmit hook (hook.mjs) reads the same inbox, so picks also arrive with your next message.
//
//   claude mcp add --scope user element-picker -- node ~/.claude/skills/element-picker/bridge/server.mjs
import http from 'node:http';
import { add, drain, format } from './inbox.mjs';

const PORT = Number(process.env.ELEMENT_PICKER_PORT || 47381);
const EXTRA_ORIGINS = (process.env.ELEMENT_PICKER_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_BODY = 256 * 1024;
const log = (...a) => console.error('[element-picker bridge]', ...a);

// ── HTTP: receive picks from the browser ──

function allowedOrigin(origin) {
  if (!origin) return false;
  if (EXTRA_ORIGINS.includes(origin)) return true;
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');
  } catch {
    return false;
  }
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (!allowedOrigin(origin)) return void res.writeHead(403).end();
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') {
    return void res
      .writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Max-Age': '600',
      })
      .end();
  }
  if (req.method !== 'POST' || req.url !== '/pick' || !String(req.headers['content-type']).startsWith('application/json')) {
    return void res.writeHead(404).end();
  }
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > MAX_BODY) {
      res.writeHead(413).end();
      req.destroy();
    }
  });
  req.on('end', () => {
    if (res.writableEnded) return;
    try {
      const pick = JSON.parse(body);
      if (typeof pick.text !== 'string' || !pick.text.trim()) throw new Error('no text');
      add({ text: pick.text, page: String(pick.page ?? ''), at: Date.now() });
      res.writeHead(204).end();
    } catch {
      res.writeHead(400).end();
    }
  });
});

// Two Claude sessions: the first one listens; picks go to the shared inbox, so both can read them. If that
// session ends, this one takes the port over.
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') setTimeout(() => server.listen(PORT, '127.0.0.1'), 10_000).unref();
  else log(e.message);
});
server.on('listening', () => log(`receiving picks on http://127.0.0.1:${PORT}`));
server.listen(PORT, '127.0.0.1');

// ── MCP over stdio (newline-delimited JSON-RPC) ──

const TOOLS = [
  {
    name: 'get_picked_elements',
    description:
      'Elements the user picked in their browser with the element picker that have not been read yet (component, source file, ' +
      'DOM path, size, styles, parent layout, and layout changes they tried live). Call when the user refers to something ' +
      'they picked, pointed at or changed in the browser. Returns nothing if there are none.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'wait_for_pick',
    description: 'Wait until the user picks an element in the browser, then return it. Use after asking the user to pick one.',
    inputSchema: {
      type: 'object',
      properties: { timeout_seconds: { type: 'number', description: 'How long to wait (default 120, max 600).' } },
    },
  },
];

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const text = (t) => ({ content: [{ type: 'text', text: t }] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callTool(name, args = {}) {
  if (name === 'get_picked_elements') {
    const picks = drain();
    return text(picks.length ? format(picks) : 'No picked elements waiting. Ask the user to pick one (Pick button, bottom-left, or Alt+Shift+X).');
  }
  if (name === 'wait_for_pick') {
    const until = Date.now() + Math.min(Math.max(Number(args.timeout_seconds) || 120, 1), 600) * 1000;
    while (Date.now() < until) {
      const picks = drain();
      if (picks.length) return text(format(picks));
      await sleep(500);
    }
    return text('No element was picked in time.');
  }
  throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
}

async function handle(msg) {
  if (msg.id === undefined || msg.id === null) return; // notification
  const reply = (result) => send({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => send({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
  try {
    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: msg.params?.protocolVersion ?? '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'element-picker', version: '1.0.0' },
          instructions:
            'Receives UI elements the user picks in their browser with the element picker. Picks usually arrive with the ' +
            "user's message; if the user refers to a pick you don't see, call get_picked_elements.",
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call':
        return reply(await callTool(msg.params?.name, msg.params?.arguments));
      default:
        return fail(-32601, `Method not found: ${msg.method}`);
    }
  } catch (e) {
    fail(e.code ?? -32603, e.message);
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  for (let i; (i = buf.indexOf('\n')) >= 0; ) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    try {
      void handle(JSON.parse(line));
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
  }
});
process.stdin.on('end', () => process.exit(0));
