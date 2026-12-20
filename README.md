# Blipscope

A browser-only internet latency and packet-loss monitor — a single-file rebuild of
apenwarr's [blip](https://github.com/apenwarr/blip).

It fires real cross-origin HTTP requests at selectable CDN targets (Google, Cloudflare,
Microsoft, Apple, Amazon, GitHub, Fastly, Netflix, plus your own URLs) and plots the
round-trip time and packet loss on a live canvas. No backend — everything runs in the page.

**Live:** open `index.html` on the published GitHub Pages URL, or just open the file locally.

Notes:
- Measures HTTPS round-trip time (includes a little TLS/HTTP overhead), not raw ICMP ping.
- Measures latency and loss, not bandwidth.
- "Max speed" refresh fires the next probe as soon as the last returns.

## Blipscope Drive

[`drive/`](drive/) is a second app: it scores your internet along a drive and shows the route as a 3D map.
**Live:** https://badrian404.github.io/blipscope/drive/
