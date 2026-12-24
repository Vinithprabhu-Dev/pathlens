// Returns a chosen status code, optionally with Retry-After.
export default function handler(req, res) {
  const code = parseInt(req.query.code, 10);
  const status = [400, 401, 403, 404, 429, 500, 502, 503, 504].includes(code) ? code : 503;
  const retry = parseInt(req.query.retry, 10);
  const body = JSON.stringify({ ok: false, status, message: 'deliberate failure for the fault lab' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Timing-Allow-Origin', '*');
  if (Number.isFinite(retry)) res.setHeader('Retry-After', String(Math.min(Math.max(retry, 1), 3600)));
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.status(status).send(body);
}
