// Web Worker: sends one small request at a time to each site and times the answer.
// A "packet" is one request plus its reply. At most 16 a second per site, to stay polite.
"use strict";
const MIN_GAP = 62.5, TIMEOUT = 3000;
let sites = [], log = [], running = false, total = 0;

const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));

async function once(site) {
  const ctl = new AbortController(), t0 = performance.now(), to = setTimeout(() => ctl.abort(), TIMEOUT);
  const url = site.url + (site.url.includes("?") ? "&" : "?") + "_bs=" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let ok = true;
  try { await fetch(url, { method: site.method, mode: "no-cors", cache: "no-store", credentials: "omit", signal: ctl.signal }); } catch (e) { ok = false; }
  clearTimeout(to);
  return { i: site.i, t: performance.now(), rtt: performance.now() - t0, ok };
}

async function loop(site, run) {
  while (running === run) {
    const t0 = performance.now(), r = await once(site);
    if (running !== run) return;
    if (!site.blocked) log.push(r);
    if (r.ok) { site.fails = 0; site.lastOk = r.t; site.blocked = false; total++; }
    else if (++site.fails >= 6 && sites.some(s => s !== site && r.t - s.lastOk < 1500)) {
      // Other sites answer but this one never does: it refuses HEAD, or refuses us. Not a signal problem.
      site.fails = 0;
      if (site.method === "HEAD") site.method = "GET"; else site.blocked = true;
      log = log.filter(x => x.i !== site.i || x.ok);
    }
    await sleep(site.blocked ? 15000 : Math.max(r.ok ? 0 : 250, MIN_GAP - (performance.now() - t0)));
  }
}

function report() {
  const now = performance.now();
  log = log.filter(r => now - r.t < 5000);
  const live = sites.filter(s => !s.blocked), two = log.filter(r => r.ok && now - r.t < 2000);
  const rtts = log.filter(r => r.ok && now - r.t < 3000).map(r => r.rtt).sort((a, b) => a - b);
  const bad = log.filter(r => !r.ok).length;
  postMessage({
    rate: two.length / 2, rtt: rtts.length ? rtts[rtts.length >> 1] : 0,
    loss: two.length ? bad / log.length : 1,
    per: sites.map(s => two.filter(r => r.i === s.i).length / 2),
    blocked: sites.map(s => !!s.blocked), live: live.length, total
  });
}

let timer = null;
onmessage = e => {
  clearInterval(timer); running = false; log = [];
  if (e.data.sites) {
    total = 0; running = Symbol();
    sites = e.data.sites.map((url, i) => ({ url, i, method: "HEAD", fails: 0, lastOk: -1e9, blocked: false }));
    sites.forEach(s => loop(s, running));
    timer = setInterval(report, 500);
  }
};
