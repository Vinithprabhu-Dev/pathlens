// Small helpers around fetch + the Performance APIs. Everything here reports
// what the browser actually returned, including the zeros.

export const now = () => performance.now();

export function fmtMs(v) {
  if (v == null || Number.isNaN(v)) return '—';
  if (v < 1) return v.toFixed(2) + ' ms';
  if (v < 100) return v.toFixed(1) + ' ms';
  return Math.round(v) + ' ms';
}

export function bytes(n) {
  if (n == null) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

export function abs(url) {
  try { return new URL(url, location.href).href; } catch { return url; }
}

export function waitEntry(url, timeout = 400) {
  const key = abs(url);
  return new Promise((resolve) => {
    const t0 = performance.now();
    const poll = () => {
      const list = performance.getEntriesByName(key);
      if (list.length) return resolve(list[list.length - 1]);
      if (performance.now() - t0 > timeout) return resolve(null);
      setTimeout(poll, 20);
    };
    poll();
  });
}

// One request, timed by us and by the browser. Never throws: the failure is data.
export async function fetchTimed(url, opts = {}) {
  const t0 = now();
  let res = null, err = null;
  try {
    res = await fetch(url, { cache: 'no-store', ...opts });
  } catch (e) {
    err = e;
  }
  const wall = now() - t0;
  const entry = await waitEntry(url, 900);
  return { url, res, err, wall, entry };
}

export function entryFields(e) {
  if (!e) return null;
  const d = (a, b) => (a > 0 && b >= a ? b - a : null);
  return {
    startTime: e.startTime,
    duration: e.duration,
    dns: d(e.domainLookupStart, e.domainLookupEnd),
    tcp: d(e.connectStart, e.connectEnd),
    tls: e.secureConnectionStart > 0 ? d(e.secureConnectionStart, e.connectEnd) : null,
    requestToFirstByte: e.requestStart > 0 && e.responseStart > 0 ? e.responseStart - e.requestStart : null,
    download: e.responseStart > 0 && e.responseEnd >= e.responseStart ? e.responseEnd - e.responseStart : null,
    transferSize: e.transferSize ?? null,
    encodedBodySize: e.encodedBodySize ?? null,
    decodedBodySize: e.decodedBodySize ?? null,
    protocol: e.nextHopProtocol || null,
    raw: e
  };
}

export function serverTiming(e) {
  if (!e || !e.serverTiming) return [];
  return Array.from(e.serverTiming).map((s) => ({ name: s.name, dur: s.duration, desc: s.description }));
}

export function parseCfL4(list) {
  const l4 = list.find((s) => s.name === 'cfL4');
  if (!l4 || !l4.desc) return null;
  const q = new URLSearchParams(l4.desc.replace(/^\?/, ''));
  const rtt = q.get('rtt');
  return {
    proto: q.get('proto'),
    rttMs: rtt ? Number(rtt) / 1000 : null,
    lost: q.get('lost'),
    retrans: q.get('retrans')
  };
}

export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
