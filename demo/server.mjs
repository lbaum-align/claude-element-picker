// Demo: serves demo/index.html with the picker on http://localhost:5180. Picks are copied to the clipboard; Edit-mode
// changes are saved into demo/index.html's <style> block by the apply handler mounted here (same origin).
//   npm run demo          (PORT=5190 npm run demo for another port)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApplyHandler } from '../bridge/apply.mjs';

const root = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.PORT || 5180);
const apply = createApplyHandler({ root: path.join(root, 'demo') });
const files = { '/': ['demo/index.html', 'text/html'], '/element-picker.iife.js': ['templates/element-picker.iife.js', 'text/javascript'] };

http
  .createServer((req, res) => {
    if (apply(req, res)) return;
    const f = files[req.url.split('?')[0]];
    if (!f) return void res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': `${f[1]}; charset=utf-8`, 'cache-control': 'no-store' }).end(fs.readFileSync(path.join(root, f[0])));
  })
  .listen(PORT, '127.0.0.1', () => console.log(`demo: http://localhost:${PORT}`));

