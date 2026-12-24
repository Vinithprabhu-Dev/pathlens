// Local harness: serves the static site and mirrors the /api endpoints so the
// page can be exercised without a deploy. Not shipped to Vercel as a function.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4173;

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

function apiHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Timing-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;

  if (p === '/api/tick') {
    const t0 = process.hrtime.bigint();
    const body = JSON.stringify({ ok: true, at: Date.now() });
    const dur = Number(process.hrtime.bigint() - t0) / 1e6;
    apiHeaders(res);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Server-Timing', 'fn;dur=' + dur.toFixed(2));
    return res.end(body);
  }
  if (p === '/api/blob') {
    const size = Math.min(Math.max(parseInt(url.searchParams.get('bytes') || '262144', 10), 1), 8 * 1024 * 1024);
    const buf = Buffer.allocUnsafe(size);
    let x = 0x9e3779b9 ^ size;
    for (let i = 0; i < size; i++) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; buf[i] = x & 0xff; }
    apiHeaders(res);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(size));
    return res.end(buf);
  }
  if (p === '/api/slow') {
    const ms = Math.min(Math.max(parseInt(url.searchParams.get('ms') || '1000', 10), 0), 9000);
    const started = Date.now();
    return setTimeout(() => {
      const body = JSON.stringify({ ok: true, waitedMs: ms, at: Date.now() });
      apiHeaders(res);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Server-Timing', 'fn;dur=' + (Date.now() - started));
      res.end(body);
    }, ms);
  }
  if (p === '/api/status') {
    const code = parseInt(url.searchParams.get('code') || '503', 10);
    const retry = parseInt(url.searchParams.get('retry') || '', 10);
    const body = JSON.stringify({ ok: false, status: code, message: 'deliberate failure for the fault lab' });
    apiHeaders(res);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (Number.isFinite(retry)) res.setHeader('Retry-After', String(retry));
    res.statusCode = code;
    return res.end(body);
  }
  if (p === '/api/echo') {
    const body = JSON.stringify({ method: req.method, path: req.url, headers: req.headers }, null, 2);
    apiHeaders(res);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(body);
  }

  let file = p === '/' ? '/index.html' : p;
  const full = path.join(root, path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
  fs.readFile(full, (err, data) => {
    if (err) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', types[path.extname(full)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(data);
  });
});

server.listen(PORT, () => console.log('serving on http://localhost:' + PORT));
