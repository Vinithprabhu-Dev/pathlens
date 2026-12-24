# PATHLENS

Your connection, measured — then broken on purpose.

Most "how the web works" pages animate a canned diagram. This one measures the visitor's own connection with the browser's own timing APIs, shows the real numbers for each stage, and then lets them break a stage and diagnose it from evidence rather than from a caption.

**Live:** https://pathlens-xi.vercel.app

## What it does

**Measure** reads `PerformanceNavigationTiming` and `PerformanceResourceTiming` for requests made from the visitor's browser:

- this page's own load: DNS, TCP, TLS, server wait, transfer, drawn as a waterfall on the request's own timeline
- eight sequential probes to this deployment, reporting the distribution of wait times plus the server's self-reported handling time from `Server-Timing`
- a 256 KB transfer, reporting throughput separately from latency
- a cross-origin request to Cloudflare's speed endpoint, which sends `Timing-Allow-Origin`, so the page can show the full DNS/TCP/TLS breakdown for a path that is not this server's

**Break it** performs real failing requests and prints only what the browser hands back:

| fault | produced by |
| --- | --- |
| a name that cannot resolve | a random host under `.invalid` (RFC 2606) |
| an expired certificate | `expired.badssl.com` |
| a certificate for the wrong host | `wrong.host.badssl.com` |
| a 503 with `Retry-After` | `/api/status?code=503&retry=30` |
| a client-side timeout | `/api/slow?ms=9000`, aborted at 4 s |
| a slow server, a fast transfer | `/api/slow?ms=2500` |
| a bandwidth-bound transfer | `/api/blob?bytes=2097152` |
| a response the browser withholds | a cross-origin fetch to an origin without CORS |

Each run logs the error object, the elapsed time, the resource-timing fields and any readable headers. Then it asks the visitor what they think happened, and only then says whether the evidence supports it. A ninth entry explains why a dropped SYN cannot be produced from a page at all.

## Honesty rules the code follows

- A zero in a timing field is never rendered as "fast". It is either *not attempted* (reused connection), *withheld* (no `Timing-Allow-Origin`), or *below timer resolution* — and the page says which.
- No baselines, no averages from other people, no "your internet speed is X".
- No packet-level claims: retransmissions, loss and TLS alerts are invisible to JavaScript, and the page says so.
- Nothing measured leaves the page. There is no analytics and no logging endpoint.

## Endpoints

All serverless functions are `no-store`, `Access-Control-Allow-Origin: *` and `Timing-Allow-Origin: *`.

| path | purpose |
| --- | --- |
| `/api/tick` | minimal JSON response, with `Server-Timing: fn;dur=…` |
| `/api/blob?bytes=N` | N bytes of incompressible payload (1 B – 8 MB) |
| `/api/slow?ms=N` | waits N ms (0 – 9000) then answers |
| `/api/status?code=N&retry=N` | returns a chosen 4xx/5xx status, optional `Retry-After` |
| `/api/echo` | echoes method, headers and region |

## Run it locally

```bash
node dev-server.mjs        # http://localhost:4173
```

`dev-server.mjs` serves the static site and mirrors the API routes, so the whole page works without a deploy. It is not deployed.

## Deploy

Static site plus Vercel Functions, no build step:

```bash
vercel --prod
```

## Layout

```
index.html          three views: measure, break it, method
assets/app.js       timing reads, waterfall, probes, fault UI
assets/net.js       fetch + Performance API helpers
assets/lab.js       the fault definitions and their evidence
assets/app.css      styling
api/*.js            serverless endpoints used by the probes and faults
```

## Notes

- Addresses and hostnames are real public endpoints on purpose: the measurements are real, so the targets are too.
- Two of the faults depend on public test hosts (`badssl.com`, `example.com`). If your network blocks them, that card fails in its own way, which is still evidence.
- Browser timer resolution (typically 100 µs in Chrome) is measured on the page and shown, because it bounds how much any number here can be trusted.
