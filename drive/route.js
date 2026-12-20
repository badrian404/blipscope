// Turns raw one-second samples into a route and its statistics.
// Sample: [ms since start, lat, lon, packets/s, reply ms, loss 0-1, score, metres/s, [packets/s per site]]
export const MAX_PER_SITE = 16;
const mix = (a, b, t) => a + (b - a) * t;
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

export function score(rate, rtt, loss, sites) {
  if (rate < 0.5) return 1;
  const q = Math.min(1, rate / (MAX_PER_SITE * Math.max(1, sites)));
  return Math.max(1, Math.min(100, Math.round(100 * (0.6 * q + 0.25 * Math.max(0, Math.min(1, 1 - (rtt - 20) / 180)) + 0.15 * (1 - loss)))));
}
export const band = s => s < 0 ? "Not measured" : s < 20 ? "Dead zone" : s < 40 ? "Rough" : s < 60 ? "Patchy" : s < 80 ? "Good" : s < 95 ? "Great" : "Best ever";

export const metres = (a, b) => { const k = Math.PI / 180, x = (b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * k), y = b[0] - a[0]; return Math.hypot(x, y) * k * 6371000; };
// Flat metres around an origin; y grows southwards, like the screen.
export const toLocal = (lat, lon, o) => [(lon - o[1]) * Math.cos(o[0] * Math.PI / 180) * 111320, (o[0] - lat) * 110574];

export function analyse(d) {
  const S = d.samples, n = d.sites.length, first = S.findIndex(s => s[1] != null);
  const r = { secs: S.length ? S[S.length - 1][0] / 1000 : 0, dist: 0, pts: [], place: null };
  const dt = S.map((s, i) => i ? Math.min(5, (s[0] - S[i - 1][0]) / 1000) : 1);
  // position for every sample: carry on between fixes, ignore GPS jitter when standing still
  const walk = [];
  if (first >= 0) {
    let last = [S[first][1], S[first][2]], cum = 0; r.place = last;
    const fixes = [];
    S.forEach((s, i) => { if (s[1] == null) return; const p = [s[1], s[2]], m = metres(last, p); if (i === first) fixes.push([i, p, 0]); else if (m >= 12) { cum += m; last = p; fixes.push([i, p, cum]); } });
    r.dist = cum;
    for (let k = 0; k < fixes.length - 1; k++) {
      const [i0, p0, c0] = fixes[k], [i1, p1, c1] = fixes[k + 1];
      const hole = S[i1][0] - S[i1 - 1][0] > 12000 && c1 - c0 > 300; // the page was asleep here
      for (let i = i0; i < i1; i++) { const t = (S[i][0] - S[i0][0]) / Math.max(1, S[i1][0] - S[i0][0]); walk.push({ lat: mix(p0[0], p1[0], t), lon: mix(p0[1], p1[1], t), c: mix(c0, c1, t), i, hole: false }); }
      if (hole) walk.push({ lat: p0[0], lon: p0[1], c: c0 + 1, i: i1 - 1, hole: true });
    }
    if (fixes.length) { const f = fixes[fixes.length - 1]; walk.push({ lat: f[1][0], lon: f[1][1], c: f[2], i: f[0], hole: false }); }
  }
  if (r.dist >= 80) {
    const N = Math.max(10, Math.min(130, Math.round(r.dist / 50))), step = r.dist / N; let j = 0;
    for (let b = 0; b < N; b++) {
      const lo = b * step, hi = lo + step, mid = lo + step / 2;
      const inside = walk.filter(w => w.c >= lo && w.c < hi && !w.hole);
      while (j < walk.length - 2 && walk[j + 1].c <= mid) j++;
      const a = walk[j], z = walk[Math.min(j + 1, walk.length - 1)], t = z.c > a.c ? (mid - a.c) / (z.c - a.c) : 0;
      const use = inside.length ? inside.map(w => S[w.i]) : [S[a.i]], none = !inside.length && a.hole;
      r.pts.push({ lat: mix(a.lat, z.lat, t), lon: mix(a.lon, z.lon, t), rate: none ? 0 : mean(use.map(s => s[3])), rtt: mean(use.filter(s => s[4]).map(s => s[4])), loss: mean(use.map(s => s[5])), score: none ? -1 : Math.round(mean(use.map(s => s[6]))), speed: mean(use.map(s => s[7] || 0)), t: use[use.length >> 1][0], at: mid });
    }
  }
  const known = r.pts.filter(p => p.score >= 0), list = known.length ? known.map(p => p.score) : S.map(s => s[6]);
  r.score = Math.max(1, Math.round(mean(list)));
  const T = dt.reduce((a, b) => a + b, 0) || 1, by = f => S.reduce((a, s, i) => a + f(s) * dt[i], 0) / T;
  r.avg = by(s => s[3]); r.top = Math.max(0, ...S.map(s => s[3]));
  const rt = S.filter(s => s[4]).map(s => s[4]).sort((a, b) => a - b); r.rtt = rt.length ? rt[rt.length >> 1] : 0;
  r.packets = d.total || Math.round(r.avg * T);
  r.bytes = r.packets * 800 + (d.mapBytes || 0);
  r.per = d.sites.map((_, k) => by(s => (s[8] || [])[k] || 0));
  const pct = (a, b) => list.filter(s => s >= a && s < b).length / (list.length || 1) * 100;
  r.share = [pct(0, 20), pct(20, 60), pct(60, 80)].map(Math.round); r.share.push(Math.max(0, 100 - r.share.reduce((a, b) => a + b, 0)));
  r.gone = Math.round(S.reduce((a, s, i) => a + (s[3] < 0.5 ? dt[i] : 0), 0));
  if (known.length >= 6) {
    const w = Math.max(3, Math.round(r.pts.length * 0.12)); let top = -1;
    for (let i = 0; i + w <= r.pts.length; i++) { const run = r.pts.slice(i, i + w); if (run.some(p => p.score < 0)) continue; const m = mean(run.map(p => p.score)); if (m > top) { top = m; r.best = { from: i, to: i + w - 1, mid: i + (w >> 1), score: Math.round(m) }; } }
    let run = null, dead = null; // the longest time without an answer, or the weakest stretch if it never dropped
    S.forEach((s, i) => { if (s[3] >= 0.5) { run = null; return; } run = run || { a: s[0], b: s[0], secs: 0 }; run.b = s[0]; run.secs += dt[i]; if (!dead || run.secs > dead.secs) dead = run; });
    if (dead && dead.secs >= 3) { const bin = t => r.pts.reduce((b, p, i) => Math.abs(p.t - t) < Math.abs(r.pts[b].t - t) ? i : b, 0); r.worst = { from: bin(dead.a), to: bin(dead.b), dead: true, secs: Math.round(dead.secs) }; }
    else { let low = 101; for (let i = 0; i + w <= r.pts.length; i++) { const q = r.pts.slice(i, i + w); if (q.some(p => p.score < 0)) continue; const m = mean(q.map(p => p.score)); if (m < low) { low = m; r.worst = { from: i, to: i + w - 1, dead: false, score: Math.round(m) }; } } }
    if (r.worst) { r.worst.mid = (r.worst.from + r.worst.to) >> 1; }
  }
  return r;
}

// The last earlier drive that began and ended near the same places.
export const sameTrip = (d, list) => {
  const ends = x => x.a.pts.length ? [x.a.pts[0], x.a.pts[x.a.pts.length - 1]].map(p => [p.lat, p.lon]) : null, e = ends(d);
  return e && list.filter(x => x.start < d.start && x.id !== d.id && ends(x)).sort((a, b) => b.start - a.start).find(x => { const f = ends(x); return metres(e[0], f[0]) < 600 && metres(e[1], f[1]) < 600; });
};
