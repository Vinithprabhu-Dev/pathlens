// Waits, then answers. Used to separate server think time from transfer time.
export default function handler(req, res) {
  const requested = parseInt(req.query.ms, 10);
  const ms = Math.min(Math.max(Number.isFinite(requested) ? requested : 1000, 0), 9000);
  const started = Date.now();
  setTimeout(() => {
    const body = JSON.stringify({ ok: true, waitedMs: ms, at: Date.now() });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Timing-Allow-Origin', '*');
    res.setHeader('Server-Timing', 'fn;dur=' + (Date.now() - started));
    res.setHeader('Content-Length', Buffer.byteLength(body));
    res.status(200).send(body);
  }, ms);
}
