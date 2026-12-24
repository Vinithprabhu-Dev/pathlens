// Incompressible bytes of a requested size, uncached, with timing shared.
export default function handler(req, res) {
  const requested = parseInt(req.query.bytes, 10);
  const size = Math.min(Math.max(Number.isFinite(requested) ? requested : 262144, 1), 8 * 1024 * 1024);

  const buf = Buffer.allocUnsafe(size);
  // xorshift32: deterministic, cheap, and incompressible enough for a transfer test
  let x = 0x9e3779b9 ^ size;
  for (let i = 0; i < size; i++) {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    buf[i] = x & 0xff;
  }

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Encoding', 'identity');
  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Timing-Allow-Origin', '*');
  res.setHeader('Content-Length', String(size));
  res.status(200).send(buf);
}
