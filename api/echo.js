// Echoes what the request looked like from the server's side.
export default function handler(req, res) {
  const body = JSON.stringify({
    method: req.method,
    path: req.url,
    headers: {
      'user-agent': req.headers['user-agent'] || null,
      accept: req.headers.accept || null,
      'accept-encoding': req.headers['accept-encoding'] || null,
      'x-forwarded-for': req.headers['x-forwarded-for'] || null
    },
    region: req.headers['x-vercel-id'] || null,
    at: Date.now()
  }, null, 2);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Timing-Allow-Origin', '*');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.status(200).send(body);
}
