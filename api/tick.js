// A minimal, uncacheable response used to measure request latency.
export default function handler(req, res) {
  const t0 = process.hrtime.bigint();
  const body = JSON.stringify({ ok: true, at: Date.now() });
  const dur = Number(process.hrtime.bigint() - t0) / 1e6;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Timing-Allow-Origin', '*');
  res.setHeader('Server-Timing', 'fn;dur=' + dur.toFixed(2));
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.status(200).send(body);
}
