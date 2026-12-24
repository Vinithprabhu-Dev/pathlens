import { fetchTimed, entryFields, fmtMs, bytes, uuid, median, serverTiming, parseCfL4, waitEntry } from './net.js';
import { FAULTS } from './lab.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ------------------------------------------------------------------ tabs */

function initTabs() {
  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => { x.classList.remove('is-on'); x.setAttribute('aria-selected', 'false'); });
      t.classList.add('is-on');
      t.setAttribute('aria-selected', 'true');
      const v = t.getAttribute('data-view');
      ['measure', 'break', 'method'].forEach((name) => { $('view-' + name).hidden = name !== v; });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });
}

/* ------------------------------------------------------------------ nav timing */

function navEntry() {
  return performance.getEntriesByType('navigation')[0] || null;
}

function connWasOpened(n) {
  const tcp = n.connectStart > 0 && n.connectEnd >= n.connectStart ? n.connectEnd - n.connectStart : 0;
  const tls = n.secureConnectionStart > 0 ? n.connectEnd - n.secureConnectionStart : 0;
  return tcp > 0 || tls > 0;
}

function renderChips() {
  const n = navEntry();
  if (!n) return;
  $('chip-proto').innerHTML = `protocol <b>${esc(n.nextHopProtocol || 'unknown')}</b>`;
  const reused = !connWasOpened(n);
  $('chip-conn').innerHTML = `connection <b>${reused ? 'reused' : 'new'}</b>`;
  $('chip-origin').innerHTML = `origin <b>${esc(location.host)}</b>`;
}

function stageModel(n) {
  const d = (a, b) => (a > 0 && b >= a ? b - a : 0);
  return [
    { label: 'DNS', color: '#f0b23e', start: n.domainLookupStart, dur: d(n.domainLookupStart, n.domainLookupEnd), note: 'name → address' },
    { label: 'TCP', color: '#3fc7f5', start: n.connectStart, dur: d(n.connectStart, n.connectEnd), note: 'connection opened' },
    { label: 'TLS', color: '#b18cff', start: n.secureConnectionStart, dur: n.secureConnectionStart > 0 ? d(n.secureConnectionStart, n.connectEnd) : 0, note: 'handshake' },
    { label: 'server wait', color: '#5fdc8c', start: n.requestStart, dur: d(n.requestStart, n.responseStart), note: 'request → first byte' },
    { label: 'transfer', color: '#4de2c2', start: n.responseStart, dur: d(n.responseStart, n.responseEnd), note: 'first byte → last' }
  ];
}

function renderWaterfall() {
  const n = navEntry();
  const box = $('waterfall');
  const readout = $('readout');
  if (!n) {
    box.innerHTML = '<div class="empty">this browser does not expose navigation timing</div>';
    readout.innerHTML = '';
    return;
  }

  const stages = stageModel(n);
  const starts = stages.map((s) => s.start).filter((v) => v > 0);
  const t0 = starts.length ? Math.min(...starts) : n.startTime;
  const t1 = n.responseEnd > t0 ? n.responseEnd : t0 + n.duration;
  const span = Math.max(t1 - t0, 0.1);

  box.innerHTML = '';
  for (const s of stages) {
    const row = el('div', 'wf-row');
    const lab = el('div', 'wf-label', s.label);
    lab.style.color = s.dur > 0 ? s.color : '';
    lab.title = s.note;
    row.appendChild(lab);
    const track = el('div', 'wf-track');
    if (s.dur > 0) {
      const bar = el('div', 'wf-bar');
      bar.style.background = s.color;
      bar.style.left = Math.max(0, ((s.start - t0) / span) * 100) + '%';
      bar.style.width = Math.max((s.dur / span) * 100, 0.5) + '%';
      bar.title = `${s.label}: ${fmtMs(s.dur)}`;
      track.appendChild(bar);
    }
    row.appendChild(track);
    const val = el('div', 'wf-val' + (s.dur > 0 ? '' : ' zero'), s.dur > 0 ? fmtMs(s.dur) : '0');
    val.title = s.dur > 0 ? '' : 'not performed on this navigation';
    row.appendChild(val);
    box.appendChild(row);
  }

  const scale = el('div', 'wf-scale');
  scale.appendChild(el('div', ''));
  const ticks = el('div', 'wf-ticks');
  ticks.innerHTML = `<span>0</span><span>${fmtMs(span / 2)}</span><span>${fmtMs(span)}</span>`;
  scale.appendChild(ticks);
  scale.appendChild(el('div', 'wf-total', 'span ' + fmtMs(span)));
  box.appendChild(scale);

  const dns = stages[0].dur, tcp = stages[1].dur, tls = stages[2].dur, wait = stages[3].dur, xfer = stages[4].dur;
  const reused = tcp === 0 && tls === 0;
  const setup = dns + tcp + tls;

  $('nav-meta').textContent = `${n.nextHopProtocol || '?'} · ${n.transferSize ? bytes(n.transferSize) : 'size withheld'} · ${reused ? 'connection reused' : 'new connection'}`;

  readout.innerHTML = `
    <div class="ro is-key"><span class="k">first byte to last</span><span class="v">${fmtMs(span)}</span><span class="s">the request's own timeline</span></div>
    <div class="ro"><span class="k">connection setup</span><span class="v">${setup > 0 ? fmtMs(setup) : '0'}</span><span class="s">${reused ? 'no socket opened' : 'DNS + TCP + TLS'}</span></div>
    <div class="ro"><span class="k">server wait</span><span class="v">${fmtMs(wait)}</span><span class="s">request to first byte</span></div>
    <div class="ro"><span class="k">transfer</span><span class="v">${fmtMs(xfer)}</span><span class="s">${n.transferSize ? bytes(n.transferSize) + ' on the wire' : 'size withheld'}</span></div>
    <div class="ro"><span class="k">protocol</span><span class="v" style="font-size:15px">${esc(n.nextHopProtocol || '?')}</span><span class="s">${reused ? 'reused connection' : 'new connection'}</span></div>
  `;

  const parts = [];
  parts.push(`This document took <b>${fmtMs(span)}</b> from the first stage the browser recorded to the last byte.`);
  if (reused) {
    parts.push('It reused a connection the browser already had, so there was no DNS lookup, no TCP handshake and no TLS handshake for this navigation: three stages that cost nothing because they did not happen. That is the largest single optimisation on the web, and the reason a page cannot always show you those stages.');
  } else if (setup === 0) {
    parts.push('No connection setup is recorded: either the browser reused a socket without reporting it, or the stage finished below its timer resolution.');
  } else {
    parts.push(`Connection setup took <b>${fmtMs(setup)}</b> (DNS ${fmtMs(dns)}, TCP ${fmtMs(tcp)}, TLS ${fmtMs(tls)}), the server took <b>${fmtMs(wait)}</b> to start answering, and <b>${fmtMs(xfer)}</b> went on the transfer.`);
  }
  $('nav-summary').innerHTML = parts.join(' ');
}

/* ------------------------------------------------------------------ probes */

async function runProbes() {
  const box = $('probe-body');
  box.innerHTML = '<p class="muted">running 8 requests…</p>';
  $('probe-meta').textContent = 'running';
  const rows = [];
  for (let i = 0; i < 8; i++) {
    const url = `/api/tick?cb=${uuid()}`;
    const r = await fetchTimed(url);
    if (r.err) { rows.push({ err: r.err.name, ttfb: null, total: r.wall }); continue; }
    await r.res.json().catch(() => null);
    const e = r.entry || await waitEntry(url);
    const f = entryFields(e);
    const st = serverTiming(e);
    rows.push({
      ttfb: f && f.requestToFirstByte != null ? f.requestToFirstByte : r.wall,
      total: f ? f.duration : r.wall,
      server: st.length ? st[0].dur : null,
      proto: f ? f.protocol : null
    });
  }
  const ok = rows.filter((x) => !x.err);
  const ttfbs = ok.map((x) => x.ttfb);
  const totals = ok.map((x) => x.total);
  const srv = ok.map((x) => x.server).filter((x) => x != null);
  const mn = Math.min(...ttfbs), mx = Math.max(...ttfbs), md = median(ttfbs);
  const spread = mx - mn;

  $('probe-meta').textContent = `${ok.length} of 8 returned${ok[0] && ok[0].proto ? ' · ' + ok[0].proto : ''}`;

  box.innerHTML = '';
  const stats = el('div', 'stat-row');
  stats.innerHTML = `
    <div class="stat"><span class="k">median wait</span><span class="v">${fmtMs(md)}</span></div>
    <div class="stat"><span class="k">fastest</span><span class="v">${fmtMs(mn)}</span></div>
    <div class="stat"><span class="k">slowest</span><span class="v">${fmtMs(mx)}</span></div>
    <div class="stat"><span class="k">spread</span><span class="v">${fmtMs(spread)}</span></div>
    ${srv.length ? `<div class="stat"><span class="k">server said</span><span class="v">${fmtMs(median(srv))}</span></div>` : ''}
  `;
  box.appendChild(stats);

  const strip = el('div', 'strip');
  const cap = Math.max(...totals, 1);
  rows.forEach((r) => {
    const b = el('div', 'bar' + (r.err ? ' bad' : ''));
    b.style.height = r.err ? '100%' : Math.max(4, (r.total / cap) * 100) + '%';
    b.title = r.err ? r.err : `${fmtMs(r.ttfb)} wait · ${fmtMs(r.total)} total`;
    strip.appendChild(b);
  });
  box.appendChild(strip);

  const list = el('div', 'probe-list');
  rows.forEach((r, i) => {
    const line = el('div');
    line.innerHTML = r.err
      ? `<span>probe ${i + 1}</span><span style="color:var(--bad)">${esc(r.err)}</span>`
      : `<span>probe ${i + 1}</span><span>${fmtMs(r.ttfb)} wait · ${fmtMs(r.total)} total</span>`;
    list.appendChild(line);
  });
  box.appendChild(list);

  const note = el('p', 'muted');
  note.style.marginTop = '10px';
  note.innerHTML = srv.length
    ? `The server reports its own handling time in <code>Server-Timing</code>. Compare that with the wait above: the difference is what your network and the request queue cost, and it is the part no server-side dashboard can see.`
    : `No <code>Server-Timing</code> header came back, so the server's own handling time is unknown and only the total wait is shown.`;
  box.appendChild(note);
}

/* ------------------------------------------------------------------ bytes */

async function runBytes() {
  const box = $('bytes-body');
  box.innerHTML = '<p class="muted">pulling 256 KB…</p>';
  $('bytes-meta').textContent = 'running';
  const size = 256 * 1024;
  const url = `/api/blob?bytes=${size}&cb=${uuid()}`;
  const r = await fetchTimed(url);
  if (r.err) {
    box.innerHTML = `<p class="muted">the request failed: ${esc(r.err.name)}</p>`;
    $('bytes-meta').textContent = 'failed';
    return;
  }
  const buf = await r.res.arrayBuffer();
  const f = entryFields(r.entry || (await waitEntry(url)));
  const transferMs = f && f.download != null ? f.download : r.wall;
  const mbps = (buf.byteLength / Math.max(transferMs, 0.001)) * 1000 / (1024 * 1024);
  $('bytes-meta').textContent = `${bytes(buf.byteLength)} · ${fmtMs(transferMs)}`;
  box.innerHTML = `
    <div class="stat-row">
      <div class="stat"><span class="k">bytes</span><span class="v">${bytes(buf.byteLength)}</span></div>
      <div class="stat"><span class="k">first byte</span><span class="v">${f && f.requestToFirstByte != null ? fmtMs(f.requestToFirstByte) : '—'}</span></div>
      <div class="stat"><span class="k">transfer</span><span class="v">${fmtMs(transferMs)}</span></div>
      <div class="stat"><span class="k">throughput</span><span class="v">${mbps.toFixed(2)}<small> MB/s</small></span></div>
    </div>
    <p class="muted">Throughput is the payload divided by the transfer time only. The wait before the first byte is excluded, because latency and bandwidth are different costs and adding them together tells you nothing you can act on.</p>
  `;
}

/* ------------------------------------------------------------------ cross origin */

async function runCrossOrigin() {
  const box = $('xo-body');
  box.innerHTML = '<p class="muted">requesting Cloudflare\'s edge…</p>';
  $('xo-meta').textContent = 'running';
  const url = `https://speed.cloudflare.com/__down?bytes=1000&cb=${uuid()}`;
  const r = await fetchTimed(url, { mode: 'cors' });
  if (r.err) {
    box.innerHTML = `<p class="muted">the request failed here: ${esc(r.err.name)}. That may be a network filter or an extension; the rest of the page still works.</p>`;
    $('xo-meta').textContent = 'failed';
    return;
  }
  await r.res.arrayBuffer();
  const f = entryFields(r.entry || (await waitEntry(url)));
  const st = serverTiming(r.entry);
  const l4 = parseCfL4(st);
  $('xo-meta').textContent = `${f && f.protocol ? f.protocol : '?'} · timing shared`;
  const cells = [
    ['DNS', f && f.dns != null ? fmtMs(f.dns) : '0 · not run'],
    ['TCP', f && f.tcp != null ? fmtMs(f.tcp) : '0 · reused'],
    ['TLS', f && f.tls != null ? fmtMs(f.tls) : '0 · reused'],
    ['first byte', f && f.requestToFirstByte != null ? fmtMs(f.requestToFirstByte) : '—']
  ];
  box.innerHTML = `
    <div class="stat-row">
      ${cells.map(([k, v]) => `<div class="stat"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}
    </div>
    ${l4 ? `<dl class="kv">
      <dt>their edge measured</dt><dd>${l4.rttMs != null ? l4.rttMs.toFixed(1) + ' ms round trip, ' + esc(l4.proto || '?') : '—'}</dd>
      <dt>packets lost</dt><dd>${esc(l4.lost ?? '—')} · retransmitted ${esc(l4.retrans ?? '—')}</dd>
    </dl>` : ''}
    <p class="muted" style="margin-top:10px">Cloudflare sends <code>Timing-Allow-Origin</code>, so the browser hands this page the whole breakdown for their origin. Most origins do not, and then the same request reports zeros — which is why the panel below exists.</p>
  `;
}

/* ------------------------------------------------------------------ withheld */

function timerResolution() {
  const d = [];
  let last = performance.now();
  for (let i = 0; i < 20000 && d.length < 40; i++) {
    const t = performance.now();
    const delta = t - last;
    if (delta > 0) d.push(delta);
    last = t;
  }
  d.sort((a, b) => a - b);
  return d.length ? d[Math.floor(d.length / 2)] : null;
}

function renderWithheld() {
  const res = timerResolution();
  const n = navEntry();
  const items = [
    ['why a request failed', 'Every network-level failure arrives as the same <code>TypeError: Failed to fetch</code>. DNS, TLS, refusal, a firewall: one message. The real reason exists only as a net error inside the browser, and a page cannot read it.'],
    ['timing for other origins', 'Unless a server sends <code>Timing-Allow-Origin</code>, its DNS, connect, TLS and byte counts are zeroed in the entry you get. The duration survives; the breakdown does not.'],
    ['whether the connection was new', n && !connWasOpened(n) ? 'For this page load it was <b>reused</b>: no socket was opened, so DNS, TCP and TLS show zero. A zero there does not mean "instant", it means "not attempted".' : 'For this page load a socket was opened, so the DNS, TCP and TLS numbers above are real work done on your behalf.'],
    ['anything below the socket', 'Retransmissions, packet loss, queueing on the path, the TLS alert that was sent: none of it is exposed. A page sees requests and responses, not packets.'],
    ['clock precision', `Timers are deliberately coarse so they cannot be used for side-channel attacks. On this browser the smallest step <code>performance.now()</code> would give me, measured just now, is <b>${res ? (res * 1000).toFixed(0) + ' µs' : 'unknown'}</b>. Anything faster than that is noise.`],
    ['the server\'s real work', 'Only what the server chooses to publish in <code>Server-Timing</code>. Without it, "server wait" is a single number covering queueing, processing and the trip back.']
  ];
  $('withheld-body').innerHTML = `<dl class="kv" style="gap:8px 16px">${items.map(([k, v]) => `<dt>${esc(k)}</dt><dd style="color:var(--dim);font-size:11.5px;line-height:1.6">${v}</dd>`).join('')}</dl>`;
}

/* ------------------------------------------------------------------ fault lab */

let currentFault = null;
let runStart = 0;
let answered = false;

function renderFaultRail() {
  const rail = $('fault-rail');
  rail.innerHTML = '';
  FAULTS.forEach((f) => {
    const b = el('button', 'fault-btn' + (f.available === false ? ' is-na' : '') + (currentFault && currentFault.id === f.id ? ' is-on' : ''));
    b.innerHTML = `<span class="fstage">${esc(f.stage)}</span><span class="fname">${esc(f.name)}</span><span class="fsub">${esc(f.sub)}</span>`;
    b.addEventListener('click', () => selectFault(f));
    rail.appendChild(b);
  });
}

function selectFault(f) {
  currentFault = f;
  answered = false;
  renderFaultRail();
  $('card-evidence').hidden = true;
  $('card-diag').hidden = true;
  $('fault-title').textContent = f.name;
  $('fault-meta').textContent = f.stage + ' · ' + (f.available === false ? 'not testable here' : 'real request');
  const body = $('fault-body');

  if (f.available === false) {
    body.innerHTML = `<p class="muted">${esc(f.why)}</p>
      <div class="verdict"><b>Why it is on this list anyway:</b> it is the failure people most often assume they can reproduce from a browser. They cannot. Knowing which faults need a socket or a capture is part of knowing what a browser can measure.</div>`;
    return;
  }

  body.innerHTML = `
    <p class="muted">Runs one real request that breaks at the <b>${esc(f.stage)}</b> stage, and prints exactly what came back. You will be asked what you think happened before the page says anything.</p>
    <button class="btn btn-primary" id="btn-break-run">break this stage</button>
  `;
  $('btn-break-run').addEventListener('click', () => runFault(f));
}

async function runFault(f) {
  const consoleEl = $('console');
  consoleEl.innerHTML = '';
  $('card-evidence').hidden = false;
  $('card-diag').hidden = true;
  $('evidence-meta').textContent = 'running';
  answered = false;
  runStart = performance.now();

  const log = (kind, text) => {
    const line = el('span', 'ln ' + kind);
    const t = ((performance.now() - runStart) / 1000).toFixed(2).padStart(6, '0');
    line.innerHTML = `<span class="t">${t}s</span>${esc(text)}`;
    consoleEl.appendChild(line);
    consoleEl.scrollTop = consoleEl.scrollHeight;
  };
  const table = (rows) => {
    const t = el('table');
    t.innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
    consoleEl.appendChild(t);
    consoleEl.scrollTop = consoleEl.scrollHeight;
  };

  log('dim', `run started · ${new Date().toLocaleTimeString()}`);
  try {
    await f.run(log, table);
  } catch (e) {
    log('err', `the run itself threw: ${e.name}: ${e.message}`);
  }
  $('evidence-meta').textContent = 'captured from this browser';
  showDiagnosis(f);
}

function showDiagnosis(f) {
  const body = $('diag-body');
  $('card-diag').hidden = false;
  body.innerHTML = '';
  const opts = [...f.options].sort(() => Math.random() - 0.5);
  const list = el('div');
  opts.forEach((o) => {
    const b = el('button', 'diag-opt', esc(o.t));
    b.addEventListener('click', () => {
      if (answered) return;
      answered = true;
      const right = !!o.ok;
      b.classList.add(right ? 'right' : 'wrong');
      if (!right) {
        const correct = opts.find((x) => x.ok);
        [...list.children].forEach((c) => { if (c.textContent === correct.t) c.classList.add('right'); });
      }
      const v = el('div', 'verdict ' + (right ? 'right' : 'wrong'));
      v.innerHTML = `<b>${right ? 'That fits the evidence.' : 'The evidence does not support that.'}</b> ${o.why}
        <div style="margin-top:8px;color:var(--dim)"><b>What an engineer checks next:</b> ${f.next}</div>`;
      body.appendChild(v);
    });
    list.appendChild(b);
  });
  body.appendChild(list);
}

/* ------------------------------------------------------------------ method */

const METHOD = `
<h2>What this page measures</h2>
<p>Everything numeric on this page comes from the <code>Performance</code> APIs of the browser you are using, for requests made by that browser, on this device, at the moment you pressed the button. There is no sample data, no benchmark table, and no server-side estimate presented as your connection.</p>
<ul>
  <li><b>This page's own load</b> is a <code>PerformanceNavigationTiming</code> entry: the browser's own record of the DNS lookup, connection, handshake, request and response for the document you are reading.</li>
  <li><b>The probes</b> are <code>fetch</code> requests to this deployment, each with a cache-buster, read back through <code>PerformanceResourceTiming</code>. Sequential, so they queue behind each other exactly as a browser's would.</li>
  <li><b>The cross-origin panel</b> is a request to Cloudflare's speed endpoint, which sends <code>Timing-Allow-Origin</code> and therefore lets this page see the full breakdown for a path that is not this server's.</li>
  <li><b>The faults</b> are real requests to real endpoints: a reserved <code>.invalid</code> host, two hosts with deliberately broken certificates, and endpoints on this deployment that delay, fail or stream on request.</li>
</ul>

<h2>What it deliberately does not do</h2>
<ul>
  <li><b>No throughput number dressed up as "your internet speed".</b> A single 256 KB transfer measures one path to one server at one moment. It is a measurement, not a verdict, and it is labelled as the former.</li>
  <li><b>No invented baselines.</b> Nothing here compares you to an average, a country or a provider, because this page has no honest source for those numbers.</li>
  <li><b>No claim to see packets.</b> Retransmissions, loss, queueing and the actual TLS alert are invisible from JavaScript. Where they matter, the page says they are invisible.</li>
  <li><b>No hidden telemetry.</b> The requests this page makes go to this deployment and, for one panel, to Cloudflare. Nothing about you is sent anywhere else, and no measurement leaves the page.</li>
</ul>

<h2>Why a zero is not a zero</h2>
<p>Three different things produce a zero in a timing field, and they mean different things:</p>
<ul>
  <li><b>Not attempted.</b> The connection was reused, so there was no DNS lookup and no handshake. A zero here is an optimisation, not a measurement.</li>
  <li><b>Withheld.</b> The other origin did not send <code>Timing-Allow-Origin</code>, so the browser zeroes the detail fields on purpose. The request still happened.</li>
  <li><b>Faster than the clock.</b> Timers are quantised to protect against side channels. On Chrome the step is typically 100 µs; anything below that is not resolvable.</li>
</ul>

<h2>The limits of diagnosing from a page</h2>
<div class="callout">A page can see <b>that</b> a request failed, how long it took, and what came back if anything did. It cannot see <b>why</b>. Every network-level failure is collapsed into one <code>TypeError</code> by the Fetch standard, and the real reason — <code>ERR_NAME_NOT_RESOLVED</code>, <code>ERR_CERT_DATE_INVALID</code>, <code>ERR_CONNECTION_REFUSED</code> — stays inside the browser, visible in DevTools and nowhere else. That constraint is the point of the fault lab: you get real evidence, and then you have to reason about what it can and cannot rule out.</div>

<h2>What it depends on</h2>
<ul>
  <li>Two public test hosts with broken certificates (<code>expired.badssl.com</code>, <code>wrong.host.badssl.com</code>) and one ordinary origin (<code>example.com</code>) for the CORS case. If any of them is unreachable from your network, that card fails in its own way — which is itself honest evidence.</li>
  <li>Cloudflare's speed endpoint for the cross-origin panel. If it is blocked, the panel says so and the rest of the page is unaffected.</li>
  <li>Serverless endpoints on this deployment for the delay, status, payload and probe cases. They set <code>Cache-Control: no-store</code> and <code>Timing-Allow-Origin: *</code>.</li>
</ul>

<h2>Reading a browser's timing correctly</h2>
<ul>
  <li><b>Server wait</b> is <code>responseStart − requestStart</code>: queueing plus processing plus one trip back. It is not CPU time.</li>
  <li><b>Transfer</b> is <code>responseEnd − responseStart</code>: everything after the first byte, including the rest of the body.</li>
  <li><b>Setup</b> is DNS + TCP + TLS. On a reused connection it is zero, and the page says so rather than pretending it was fast.</li>
</ul>
`;

/* ------------------------------------------------------------------ boot */

function init() {
  initTabs();
  renderChips();
  renderWaterfall();
  renderWithheld();
  renderFaultRail();
  $('method-body').innerHTML = METHOD;

  $('btn-run').addEventListener('click', async () => {
    const b = $('btn-run');
    b.disabled = true;
    b.textContent = 'measuring…';
    renderWaterfall();
    await runProbes();
    await runBytes();
    await runCrossOrigin();
    b.disabled = false;
    b.textContent = 'run again';
  });

  $('btn-reload').addEventListener('click', () => {
    location.reload();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
