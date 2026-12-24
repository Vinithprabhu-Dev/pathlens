// Fault lab. Every run performs a real request against a real endpoint and logs
// only what the browser handed back. Where a page cannot see the cause, the
// evidence says so and the question is whether you can rule causes out.

import { fetchTimed, entryFields, fmtMs, bytes, uuid, waitEntry } from './net.js';

const entryTable = (e) => {
  const f = entryFields(e);
  if (!f) return [['resource timing entry', 'none — the browser recorded nothing for this request']];
  return [
    ['startTime', fmtMs(f.startTime)],
    ['duration', fmtMs(f.duration)],
    ['DNS', f.dns == null ? '0 (not performed, or withheld)' : fmtMs(f.dns)],
    ['TCP connect', f.tcp == null ? '0 (not performed, or withheld)' : fmtMs(f.tcp)],
    ['TLS', f.tls == null ? '0 (not performed, or withheld)' : fmtMs(f.tls)],
    ['request to first byte', f.requestToFirstByte == null ? '0 (withheld)' : fmtMs(f.requestToFirstByte)],
    ['first byte to last', f.download == null ? '0 (withheld)' : fmtMs(f.download)],
    ['transferSize', f.transferSize == null ? '—' : bytes(f.transferSize)],
    ['encodedBodySize', f.encodedBodySize == null ? '—' : bytes(f.encodedBodySize)],
    ['nextHopProtocol', f.protocol || '—']
  ];
};

// The resource-timing entry is only final once the body has been consumed, so
// read it after the run has finished with the response.
const timing = async (r, table) => {
  const e = (await waitEntry(r.url, 600)) || r.entry;
  table(entryTable(e));
  return e;
};

const headerRows = (res, names) => {
  if (!res) return [['response headers', 'none — there is no response object']];
  const rows = [];
  for (const n of names) {
    const v = res.headers.get(n);
    if (v != null) rows.push([n, v]);
  }
  if (!rows.length) rows.push(['response headers', 'none of the inspected headers are exposed']);
  return rows;
};

export const FAULTS = [
  {
    id: 'dns',
    stage: 'DNS',
    name: 'A name that cannot resolve',
    sub: 'a random host under .invalid, a TLD reserved so that it never resolves',
    async run(log, table) {
      const url = `https://nx-${uuid()}.invalid/`;
      log('hl', `GET ${url}`);
      log('dim', 'mode: cors · cache: no-store · credentials: same-origin');
      const r = await fetchTimed(url, { mode: 'cors' });
      if (r.err) log('err', `rejected after ${fmtMs(r.wall)}: ${r.err.name}: ${r.err.message}`);
      else log('warn', `resolved with status ${r.res.status} — unexpected`);
      log('dim', 'no response object, no status, no headers, no body');
      await timing(r, table);
      log('dim', 'the browser knows the exact cause and keeps it as a net error; JavaScript is never given it.');
    },
    options: [
      { t: 'The name does not resolve: DNS returned no address.', ok: true, why: 'It failed in a few milliseconds — too fast for any connection to have been attempted — and the host is under <code>.invalid</code>, a top-level domain reserved by RFC 2606 precisely so that it can never resolve. <code>fetch</code> reports every network-level failure as the same <code>TypeError</code>, so the timing and the host are the evidence.' },
      { t: 'The server is down.', ok: false, why: 'A dead server still has to be found first. You would see a DNS lookup and a connection attempt before anything failed, so the failure would take longer than a few milliseconds.' },
      { t: 'The other origin blocked this page with CORS.', ok: false, why: 'CORS is enforced after a response arrives. A blocked response still took a full round trip; this failed before one could happen.' },
      { t: 'The certificate was rejected.', ok: false, why: 'A certificate is only seen after DNS and a TCP handshake, so a TLS failure costs at least one round trip. This never got that far.' }
    ],
    next: 'In DevTools → Network the request carries <code>net::ERR_NAME_NOT_RESOLVED</code>. A page cannot read that string. If the resolver is yours, its query log is the real evidence.'
  },
  {
    id: 'tls-expired',
    stage: 'TLS',
    name: 'An expired certificate',
    sub: 'a real host serving a certificate whose validity window has passed',
    async run(log, table) {
      const url = 'https://expired.badssl.com/';
      log('hl', `GET ${url}`);
      const r = await fetchTimed(url, { mode: 'cors' });
      if (r.err) log('err', `rejected after ${fmtMs(r.wall)}: ${r.err.name}: ${r.err.message}`);
      else log('warn', `status ${r.res.status} — unexpected`);
      log('dim', 'the delay is the tell: a name lookup and a TCP connection completed before this failed');
      await timing(r, table);
      log('dim', 'nothing about the certificate reaches the page. Not the issuer, not the dates, not the reason.');
    },
    options: [
      { t: 'The certificate is not currently valid.', ok: true, why: 'The request spent a round trip or more — lookup, connect, then TLS — and failed with no HTTP response. That puts the failure at or after the handshake. Which certificate problem it was, expired or wrong name or untrusted issuer, is invisible to a page.' },
      { t: 'The name does not resolve.', ok: false, why: 'A resolution failure returns in single-digit milliseconds, before any connection. This took long enough to include a handshake.' },
      { t: 'The connection was refused.', ok: false, why: 'A refusal is an immediate reset from the host, not a wait. This spent time in a handshake first.' },
      { t: 'The response was blocked by CORS.', ok: false, why: 'A CORS block requires a completed TLS handshake and a response. This never produced one.' }
    ],
    next: 'DevTools shows <code>net::ERR_CERT_DATE_INVALID</code> for this host, and lets you open the chain to see the dates. That is the only place they are visible.'
  },
  {
    id: 'tls-name',
    stage: 'TLS',
    name: 'A certificate for the wrong host',
    sub: 'a valid, trusted certificate that does not name the host being requested',
    async run(log, table) {
      const url = 'https://wrong.host.badssl.com/';
      log('hl', `GET ${url}`);
      const r = await fetchTimed(url, { mode: 'cors' });
      if (r.err) log('err', `rejected after ${fmtMs(r.wall)}: ${r.err.name}: ${r.err.message}`);
      else log('warn', `status ${r.res.status} — unexpected`);
      await timing(r, table);
      log('dim', 'compare this with the expired-certificate run: same error, same shape, same missing information.');
    },
    options: [
      { t: 'The certificate does not name this host.', ok: true, why: 'Same evidence as the expired certificate: a round trip was spent, then a failure with no response. The only thing separating the two is information the browser keeps to itself. This is the case for reading the net error instead of guessing from timing.' },
      { t: 'The name does not resolve.', ok: false, why: 'Resolution failures return in milliseconds, before a connection exists.' },
      { t: 'The server is overloaded.', ok: false, why: 'An overloaded server still answers eventually, or times out. It does not fail this fast with no response.' },
      { t: 'The page was blocked by CORS.', ok: false, why: 'No response ever arrived, so there was nothing to block.' }
    ],
    next: 'DevTools shows <code>net::ERR_CERT_COMMON_NAME_INVALID</code>. A wildcard covers exactly one label: <code>*.example.com</code> does not cover <code>a.b.example.com</code>.'
  },
  {
    id: 'status',
    stage: 'HTTP',
    name: 'The server says it is unavailable',
    sub: 'a real 503 with a Retry-After header, from this deployment',
    async run(log, table) {
      const url = `/api/status?code=503&retry=30&cb=${uuid()}`;
      log('hl', `GET ${url}`);
      const r = await fetchTimed(url);
      if (r.err) { log('err', `rejected after ${fmtMs(r.wall)}: ${r.err.name}`); return; }
      const body = await r.res.text();
      log('ok', `resolved: HTTP ${r.res.status} ${r.res.statusText} in ${fmtMs(r.wall)}`);
      log('dim', `body: ${JSON.stringify(body.slice(0, 120))}`);
      table(headerRows(r.res, ['retry-after', 'content-type', 'server', 'server-timing', 'x-vercel-id', 'cache-control']));
      await timing(r, table);
    },
    options: [
      { t: 'The server answered and told you it is temporarily unavailable.', ok: true, why: 'There is a status line, headers and a body. Nothing below HTTP failed: the name resolved, the connection opened, the response arrived. A 503 is a statement from the server, and <code>Retry-After</code> is its instruction for how long to wait.' },
      { t: 'The response was lost on the network.', ok: false, why: 'A lost response produces a <code>TypeError</code> and no status. You have a status code, so the response arrived intact.' },
      { t: 'The name did not resolve.', ok: false, why: 'You received an HTTP response, which means the connection was established to an address.' },
      { t: 'The page was blocked by CORS.', ok: false, why: 'This request went to the same origin as the page, so no CORS check applies, and you can read the body and headers.' }
    ],
    next: 'Check the server\'s own logs for that request, and whether the 503 came from the application or from the platform in front of it.'
  },
  {
    id: 'timeout',
    stage: 'HTTP',
    name: 'A request you give up on',
    sub: 'the server is told to take 9 s; the page stops waiting at 4 s',
    async run(log, table) {
      const url = `/api/slow?ms=9000&cb=${uuid()}`;
      log('hl', `GET ${url}`);
      log('dim', 'AbortController armed for 4000 ms');
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 4000);
      const r = await fetchTimed(url, { signal: ac.signal });
      clearTimeout(t);
      if (r.err) log('err', `rejected after ${fmtMs(r.wall)}: ${r.err.name}: ${r.err.message}`);
      else log('warn', `status ${r.res.status} after ${fmtMs(r.wall)} — the server answered first`);
      log('dim', 'the server was never told. It is still working on a request nobody is waiting for.');
      await timing(r, table);
    },
    options: [
      { t: 'The client stopped waiting; the server may still be working.', ok: true, why: 'The error is <code>AbortError</code>, raised by your own <code>AbortController</code> at the moment you set. It says nothing about the server: it proves only that four seconds passed without a response. Cancelling a request does not cancel the work behind it.' },
      { t: 'The server rejected the request.', ok: false, why: 'A rejection is a response, with a status code. You have none.' },
      { t: 'The name did not resolve.', ok: false, why: 'The connection was already open; this request is on the same origin as the page.' },
      { t: 'The response was corrupted in transit.', ok: false, why: 'There was no response to corrupt. Corruption would surface as a parse or decode error, not an abort.' }
    ],
    next: 'This is why a timeout needs a retry policy and an idempotency key: from the client side, slow and dead look identical, and the work may have happened anyway.'
  },
  {
    id: 'slow',
    stage: 'HTTP',
    name: 'A slow server, a fast transfer',
    sub: 'the endpoint waits 2.5 s, then answers instantly',
    async run(log, table) {
      const url = `/api/slow?ms=2500&cb=${uuid()}`;
      log('hl', `GET ${url}`);
      const r = await fetchTimed(url);
      if (r.err) { log('err', `rejected: ${r.err.name}`); return; }
      const body = await r.res.text();
      log('ok', `HTTP ${r.res.status} in ${fmtMs(r.wall)} · body ${bytes(body.length)}`);
      const f = entryFields(r.entry);
      if (f && f.requestToFirstByte != null && f.download != null) {
        log('hl', `wait for first byte: ${fmtMs(f.requestToFirstByte)} · transfer: ${fmtMs(f.download)}`);
        log('dim', `the ratio is the diagnosis: ${(f.requestToFirstByte / Math.max(f.download, 0.001)).toFixed(0)}x more time spent waiting than moving bytes`);
      }
      await timing(r, table);
    },
    options: [
      { t: 'The server took the time; the network moved the bytes quickly.', ok: true, why: 'The wait before the first byte dominates and the transfer is a fraction of it, on a tiny payload. Bandwidth cannot explain that shape: a slow link stretches the transfer in proportion to size, and this body is a few dozen bytes.' },
      { t: 'The connection has low bandwidth.', ok: false, why: 'Low bandwidth delays the transfer of a body, not the arrival of the first byte. The body here arrived almost instantly.' },
      { t: 'DNS was slow.', ok: false, why: 'This request reused the open connection to this origin: there was no lookup, and the entry shows no DNS time.' },
      { t: 'The TLS handshake was slow.', ok: false, why: 'The connection was already established and encrypted before this request was sent.' }
    ],
    next: 'Look at server-side timings for the same request. A wait like this is usually the application — a query, a lock, a cold start — not the network.'
  },
  {
    id: 'big',
    stage: 'TRANSFER',
    name: 'A payload that costs real time',
    sub: '2 MB from this server, uncached',
    async run(log, table) {
      const size = 2 * 1024 * 1024;
      const url = `/api/blob?bytes=${size}&cb=${uuid()}`;
      log('hl', `GET ${url}`);
      const r = await fetchTimed(url);
      if (r.err) { log('err', `rejected: ${r.err.name}`); return; }
      const buf = await r.res.arrayBuffer();
      const f = entryFields(r.entry);
      const secs = f && f.download ? f.download / 1000 : r.wall / 1000;
      log('ok', `HTTP ${r.res.status} · ${bytes(buf.byteLength)} in ${fmtMs(r.wall)}`);
      if (f) {
        log('hl', `wait for first byte: ${fmtMs(f.requestToFirstByte)} · transfer: ${fmtMs(f.download)}`);
        log('hl', `throughput ~ ${(buf.byteLength / secs / (1024 * 1024)).toFixed(2)} MB/s during the transfer`);
      }
      await timing(r, table);
      log('dim', 'compare with the slow-server run: the shape is the mirror image.');
    },
    options: [
      { t: 'The transfer is bandwidth-bound: latency is fine, moving the bytes is the cost.', ok: true, why: 'The first byte arrives quickly and the rest of the time is spent moving a known number of bytes. Divide the payload by the transfer time and you have the throughput of this path, measured rather than quoted.' },
      { t: 'The server is slow to start responding.', ok: false, why: 'That would put the time before the first byte. Here the first byte is early and the body is what takes time.' },
      { t: 'The name lookup was slow.', ok: false, why: 'The connection was reused, so no lookup happened for this request.' },
      { t: 'The response is compressed and the browser is decompressing it.', ok: false, why: 'This endpoint serves uncompressible bytes with no content encoding, so decompression is not part of the measured time.' }
    ],
    next: 'If this were a real page, the fix is fewer bytes — compression, smaller images, splitting critical from deferred — not a faster server.'
  },
  {
    id: 'cors',
    stage: 'HTTP',
    name: 'A response the browser will not hand over',
    sub: 'a request to another origin that does not allow this page to read it',
    async run(log, table) {
      const url = 'https://example.com/';
      log('hl', `GET ${url}`);
      log('dim', 'mode: cors — the default for fetch across origins');
      const r = await fetchTimed(url, { mode: 'cors' });
      if (r.err) log('err', `rejected after ${fmtMs(r.wall)}: ${r.err.name}: ${r.err.message}`);
      else log('warn', `status ${r.res.status} — unexpected`);
      const f = entryFields(r.entry);
      if (f) {
        log('hl', `resource timing still recorded this request: duration ${fmtMs(f.duration)}`);
        log('dim', `transferSize ${f.transferSize == null ? '—' : f.transferSize} bytes · protocol ${f.protocol || '—'}`);
      }
      await timing(r, table);
      log('dim', 'a duration means something answered. The page is not allowed to see what.');
    },
    options: [
      { t: 'The browser withheld the response: that origin does not allow this page to read it.', ok: true, why: 'The request completed at the network level — a duration was recorded — but <code>fetch</code> rejected with a <code>TypeError</code> and gave you no status, no headers and no body. That is a CORS refusal: the other origin never sent <code>Access-Control-Allow-Origin</code> for this page.' },
      { t: 'The server was unreachable.', ok: false, why: 'An unreachable server records no completed request. There is a duration here, so something answered.' },
      { t: 'The name did not resolve.', ok: false, why: 'A resolution failure would not leave a completed resource entry with a duration.' },
      { t: 'The request timed out.', ok: false, why: 'It finished in a fraction of a second, far below any timeout.' }
    ],
    next: 'Open DevTools → Network: the request shows its real status, often 200, while the console shows a CORS error. That gap between what the network did and what the page may know is the whole lesson.'
  },
  {
    id: 'syn',
    stage: 'TCP',
    name: 'A dropped SYN',
    sub: 'not reproducible from a page: no raw sockets, no control over the handshake',
    available: false,
    why: 'A web page can only make requests through the browser\'s own network stack. There is no API to send a bare packet, drop one, or hold a handshake open. To produce this you need a socket you control — a server, or a machine running tcpdump — and to observe it you need a packet capture. What it would look like: the SYN leaves, nothing comes back, and the client retransmits on a doubling timer until it gives up. From a page it is indistinguishable from a server that is simply slow.'
  }
];

export { entryTable, headerRows };
