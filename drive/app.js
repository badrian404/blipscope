import { Scene, Rig, rgba, mix, fine, lap, tour } from "./scene.js";
import { analyse, score, band, metres, toLocal, sameTrip, MAX_PER_SITE } from "./route.js";
import { fetchBox, fetchAlong, world, roadAt, usage } from "./tiles.js";
import * as store from "./store.js";

const stage = document.getElementById("stage"), prefs = store.prefs;
const esc = s => String(s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const simulate = location.hash === "#simulate";

/* ---- settings ---- */
const SITES = [
  ["Google", "https://www.gstatic.com/generate_204"], ["Cloudflare", "https://cp.cloudflare.com/generate_204"],
  ["Apple", "https://captive.apple.com/hotspot-detect.html"], ["Netflix", "https://www.netflix.com/favicon.ico"],
  ["Microsoft", "https://www.microsoft.com/favicon.ico"], ["Amazon", "https://aws.amazon.com/favicon.ico"],
  ["GitHub", "https://github.com/favicon.ico"], ["Fastly", "https://www.fastly.com/favicon.ico"]
];
let own = prefs.get("own", []), chosen = prefs.get("sites", SITES.slice(0, 4).map(s => s[1]));
const sites = () => [...SITES, ...own].filter(s => chosen.includes(s[1]));
let miles = prefs.get("miles", /^en-(US|GB)$|^en$/.test(navigator.language || ""));
const far = m => miles ? m / 1609.344 : m / 1000, unit = () => miles ? "mile" : "km";
const length = m => far(m).toFixed(far(m) < 100 ? 1 : 0) + (miles ? " miles" : " km");
const clock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const day = t => new Date(t).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const weekday = t => new Date(t).toLocaleDateString([], { weekday: "long" });
const span = s => s < 90 ? [Math.round(s), s >= 1.5 ? "seconds" : "second"] : [Math.round(s / 60), "minutes"];
const size = b => b < 1e6 ? Math.max(1, Math.round(b / 1000)) + " KB" : b < 1e7 ? (b / 1e6).toFixed(1) + " MB" : Math.round(b / 1e6) + " MB";
const partOfDay = t => { const h = new Date(t).getHours(); return h < 5 ? "night" : h < 12 ? "morning" : h < 18 ? "afternoon" : "evening"; };
const title = d => d.name || weekday(d.start) + " " + partOfDay(d.start);

/* ---- drives ---- */
let drives = [], examples = false, example = null;
const ready = d => { if (!d.a) d.a = analyse(d); return d; };
async function loadDrives() {
  let list = []; try { list = await store.all(); } catch (e) { /* storage is off */ }
  for (const d of list) if (d.live) { delete d.live; save(d); }
  drives = list.filter(d => d.samples.length > 4).map(ready); examples = false;
}
const save = d => { const { a, ...rest } = d; return store.put(rest).catch(() => { }); };
async function loadExamples() {
  if (!example) example = await (await fetch("example.json")).json();
  const now = new Date(); now.setHours(8, 12, 0, 0); examples = true;
  drives = example.drives.map((e, i) => {
    const S = [], U = example.unit; let t = 0;
    e.p.forEach((p, k) => { const q = e.p[Math.min(k + 1, e.p.length - 1)], n = Math.max(1, Math.round(p[6])); for (let s = 0; s < n; s++) { const f = s / n, rate = mix(p[2], q[2], f); S.push([t * 1000, -mix(p[1], q[1], f) * U / 110574, mix(p[0], q[0], f) * U / 111320, p[2] ? rate : 0, p[3], p[4], p[5], 15, [0.27, 0.34, 0.21, 0.18].map(x => (p[2] ? rate : 0) * x)]); t++; } });
    return ready({ id: -1 - i, start: now - (e.ago * 24 - e.later) * 36e5, name: e.name, example: true, sites: SITES.slice(0, 4).map(s => s[0]), samples: S });
  });
}
const rel = (d, r) => r * 64 / (MAX_PER_SITE * Math.max(1, d.sites.length)); // wall height: 64 = the most these sites can give

/* ---- world: route and map in shared 3D units ---- */
function frame(list, span = 700) {
  const P = list.flatMap(d => d.a.pts.length ? d.a.pts.map(p => [p.lat, p.lon]) : d.a.place ? [d.a.place] : []); if (!P.length) return null;
  const lo = [0, 1].map(i => Math.min(...P.map(p => p[i]))), hi = [0, 1].map(i => Math.max(...P.map(p => p[i]))), origin = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  const w = metres([origin[0], lo[1]], [origin[0], hi[1]]), h = metres([lo[0], origin[1]], [hi[0], origin[1]]), extent = Math.max(w, h, 260), k = span / extent, pad = Math.max(extent * 1.2, 400), dy = (pad) / 110574, dx = dy / Math.cos(origin[0] * Math.PI / 180);
  return { origin, k, box: [origin[0] - dy, origin[1] - dx, origin[0] + dy, origin[1] + dx], at: (lat, lon) => toLocal(lat, lon, origin).map(v => v * k) };
}
const wallOf = (d, f, most = 130) => { const p = d.a.pts.map(q => [...f.at(q.lat, q.lon), q.score, rel(d, q.rate)]); if (p.length <= most) return p; return Array.from({ length: most }, (_, i) => p[Math.round(i * (p.length - 1) / (most - 1))]); };
function exampleWorld(f) {
  const U = example.unit, m = example.map, s = U * f.k, g = p => { const q = toLocal(-p[1] * U / 110574, p[0] * U / 111320, f.origin); return [q[0] * f.k, q[1] * f.k]; };
  const roads = m.roads.map(r => ({ w: 11 * s, p: r.map(g) })), names = m.names.map(n => [...g(n), n[2]]);
  return { roads, minor: m.st.map(a => [g(a), g([a[2], a[3]])]), water: [m.river.map(g)].map(r => [ribbonShape(r, 23 * s)]), park: [[m.park.map(g)]], city: m.city.map(b => [...g(b), b[2] * s, b[3] * s, b[4], b[5] * s]), names, named: m.roads.map((r, i) => ({ n: m.roadNames[i], p: r.map(g) })) };
}
function ribbonShape(p, w) { const L = [], R = []; p.forEach((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = -(b[1] - a[1]) / l * w, y = (b[0] - a[0]) / l * w; L.push([q[0] + x, q[1] + y]); R.push([q[0] - x, q[1] - y]); }); return L.concat(R.reverse()); }
async function worldFor(list, f, route) {
  if (list[0].example) return exampleWorld(f);
  const base = await fetchBox(f.box), along = base[0].z < 13 ? await fetchAlong(list.flatMap(d => d.a.pts.filter((_, i, p) => i % 3 === 0 || i === p.length - 1).map(p => [p.lat, p.lon]))) : [];
  return world(base, f.origin, f.k, route, along);
}
function autoName(d, W, f) { // "Canal St to Main St" from the real map, until the person renames it
  if (d.name || d.example || d.named || !d.a.pts.length) return; const P = d.a.pts, at = p => roadAt(W, ...f.at(p.lat, p.lon), Math.max(6, 90 * f.k)), a = at(P[0]) || at(P[1]), b = at(P[P.length - 1]) || at(P[P.length - 2]);
  if (!a && !b) return; d.name = a && b && a !== b ? a + " to " + b : "Along " + (a || b); d.named = true; save(d);
}

/* ---- screen plumbing ---- */
let screen = null, scale = 1, wide = false;
function fit() {
  const w = innerWidth, h = innerHeight, was = wide; wide = w > h * 0.95; scale = wide ? Math.min(w / 1200, h / 860) : Math.min(w / 390, h / 660);
  stage.style.width = w / scale + "px"; stage.style.height = h / scale + "px"; stage.style.transform = `scale(${scale})`;
  if (screen && screen.root) { screen.root.classList.toggle("wide", wide); if (was !== wide && screen.relayout) screen.relayout(); if (screen.scene) { screen.scene.size(scale); draw(0); } }
}
addEventListener("resize", fit);
let last = 0, time = 0;
function draw(dt) { if (screen && screen.paint) { screen.scene.begin(); screen.paint(screen.scene, dt, time); } }
function tick(now) { requestAnimationFrame(tick); const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now; if (still.matches || document.hidden || !screen || !screen.paint) return; time += dt; draw(dt); }
requestAnimationFrame(tick);

const ICON = { in: "M11 4v14M4 11h14", out: "M4 11h14", home: "M5 8a7 7 0 1 1-1 5M5 3v5h5" };
const pads = `<div class="pads">${[["in", "Zoom in"], ["out", "Zoom out"], ["home", "Reset view"]].map(([k, l]) => `<button data-do="${k}" aria-label="${l}"><svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[k]}"/></svg></button>`).join("")}</div>`;
const osm = ex => ex ? `<span class="osm">Example map</span>` : `<span class="osm"><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span>`;
const stat = (l, v, id = "", c = "") => `<div class="stat"><span>${l}</span><b${id ? ` id="${id}"` : ""}${c ? ` style="color:${c}"` : ""}>${v}</b></div>`;
const $ = s => screen.root.querySelector(s);
const text = (s, v) => { const e = $(s); if (e && e.textContent !== String(v)) e.textContent = v; };

function show(cls, html, opt = {}) {
  if (screen && screen.leave) screen.leave();
  const root = document.createElement("section"); root.className = "view " + cls + (wide ? " wide" : ""); root.innerHTML = html; stage.replaceChildren(root); stage.scrollTop = 0;
  screen = { root, do: {}, ...opt }; const cv = root.querySelector("canvas");
  if (cv) { screen.scene = new Scene(cv); screen.scene.size(scale); screen.rig = new Rig(cv, () => { if (still.matches) draw(0); }, !opt.sideways || wide); Object.assign(screen.do, { in: () => screen.rig.zoomBy(1.4), out: () => screen.rig.zoomBy(1 / 1.4), home: () => screen.rig.home() }); }
  root.addEventListener("click", e => { const b = e.target.closest("[data-do]"); if (b && screen.root === root) { const f = screen.do[b.dataset.do]; if (f) { f(b); if (still.matches) draw(0); } } });
  return screen;
}
const mapNote = (s, msg) => { const n = s.root.querySelector(".hint"); if (n) n.textContent = msg; };
const HINT = "Drag to turn, pinch to zoom";

/* ---- start ---- */
async function viewStart() {
  if (!drives.length) await loadExamples().catch(() => { });
  const s = show("start", `<div class="scene"><canvas aria-hidden="true"></canvas><div class="shade"></div><div class="head"><h1>Blipscope Drive</h1><p>Drive with this page open. It tests your internet the whole way, scores it from 1 to 100 and builds your route in 3D.</p></div></div>
  <div class="panel"><p>Testing ${sites().map(x => esc(x[0])).join(", ") || "nothing yet"}</p><button class="go" data-do="drive">Start drive</button><div class="row"><button class="ghost grow" data-do="look">See an example</button><button class="grow" data-do="settings">Settings</button></div></div>`);
  s.do.drive = startDrive; s.do.look = () => viewSummary(drives[0]); s.do.settings = viewSettings;
  if (drives[0]) trip(s, drives[0], { calm: true });
}

/* ---- one trip in 3D: shared by start, summary and rewind ---- */
function trip(s, d, o = {}) {
  const f = frame([d]); if (!f) { s.paint = sc => sc.ground(); mapNote(s, "No location was recorded for this drive"); return s; }
  const base = wallOf(d, f), W = base.length > 1 ? fine(base, Math.max(1, Math.min(3, Math.floor(150 / base.length)))) : [], per = base.length > 1 ? (W.length - 1) / (base.length - 1) : 1, home = d.a.place && f.at(...d.a.place);
  Object.assign(s, { f, W, fly: false, spot: null, at: null, z: 0, q: 0, spin: o.spin || 0, path: W.length > 6 ? lap(W, 0) : null, pos: o.pos });
  const mapIn = () => worldFor([d], f, W.length ? W : [home]).then(w => { if (screen !== s) return; s.scene.world = w; s.scene.tint(W); autoName(d, w, f); if (s.onMap) s.onMap(w); if (o.hint !== false) mapNote(s, HINT); if (still.matches) draw(0); }).catch(() => { if (screen === s) { mapNote(s, "Map not loaded. It will retry when you're online."); addEventListener("online", mapIn, { once: true }); } });
  mapIn(); let age = 0;
  s.paint = (sc, dt, t) => {
    age += dt; const w = sc.w > sc.h * 1.2, e = still.matches ? 1 : Math.min(1, dt * 1.8), sm = v => v * v * (3 - 2 * v);
    if (s.path) { const p = s.rig.advance(s.path, p => W[p[2]], dt, s.fly ? 120 : 150, 1); if (s.fly && s.onFly) s.onFly(p[2] / per); }
    s.z += ((s.fly ? 1 : 0) - s.z) * e; s.q += ((s.spot ? 1 : 0) - s.q) * e; if (s.spot) s.at = s.at ? s.at.map((v, i) => mix(v, s.spot[i], Math.min(1, e * 2))) : [...s.spot];
    const z = sm(s.z), q = sm(s.q), a = s.at || [0, 0, 0, 0]; if (s.rig.idle) s.spin += dt * 0.2;
    let v = { x: mix(0, a[0], q), y: mix(0, a[1], q), yaw: -0.75 + Math.sin(s.spin) * 0.75, pitch: mix(0.58 + Math.sin(s.spin * 0.7) * 0.16, 0.52, q), dist: mix(w ? 1500 : 1760, w ? 800 : 900, q) * (1 - 0.1 * Math.sin(s.spin * 1.3)), f: w ? sc.h : 720, sx: sc.w * (w ? (o.mid || 0.5) : 0.5), sy: sc.h * (w ? 0.58 : 0.68), top: w ? 0 : o.calm ? 0.3 : 0.16 };
    s.rig.apply(sc, s.rig.chase(v, z, t, 1), dt); sc.begin(); sc.ground(); if (W.length) sc.ribbon(W, 1);
    const out = [], g = still.matches ? null : Math.min(1, age / 1.8); sc.wall(out, W, 1, 1, t, g); sc.city(out, 1); sc.solids(out); if (!o.calm) sc.names(); sc.sparks(W, g == null ? 1 : g, t, 16);
    if (s.pos != null && base.length > 1) { const i = Math.min(base.length - 2, Math.floor(s.pos)), k = s.pos - i, A = base[i], B = base[i + 1]; sc.marker(mix(A[0], B[0], k), mix(A[1], B[1], k), mix(A[3], B[3], k), A[2], t, 40); }
    else if (q > 0.05) sc.marker(a[0], a[1], a[3] * q, a[2], t, 40 * q); else if (!W.length && home) sc.marker(home[0], home[1], rel(d, d.a.avg), d.a.score, t, 30);
  };
  s.base = base; return s;
}

/* ---- summary ---- */
function headline(a) {
  const g = a.gone >= 2 ? `, gone for ${span(a.gone).join(" ")}` : a.pts.some(p => p.score < 0) ? ", with part not measured" : ", and never lost signal", of = a.dist > 300 ? "trip" : "time";
  return a.share[3] >= 10 ? `Great for ${a.share[3]}% of the ${of}${g}` : a.share[2] >= 10 ? `Good for ${a.share[2]}% of the ${of}${g}` : `A weak connection most of the way${a.gone >= 2 ? g : ""}`;
}
function viewSummary(d, fresh = false) {
  ready(d); const a = d.a, P = a.pts, prev = sameTrip(d, drives), hue = [8, 40, 66, 90], top = Math.max(0.1, ...a.per);
  const where = (r, w) => `${w ? esc(w) + "<br>" : ""}${unit()} ${far(P[r.from].at).toFixed(1)} to ${far(P[r.to].at).toFixed(1)}`;
  const tiles = a.best && a.dist > 300 ? `<div class="two"><button class="tile" data-do="best" aria-pressed="false" style="background:${rgba(Math.max(60, a.best.score))}"><span>Best stretch</span><b${a.best.score > 99 ? ' class="long"' : ""}>${a.best.score}<small> score</small></b><span id="bw">${where(a.best)}</span></button>
    <button class="tile" data-do="worst" aria-pressed="false" style="background:${a.worst.dead ? "#ff5a74" : rgba(Math.max(30, a.worst.score))}"><span>${a.worst.dead ? "Dead zone" : "Weakest stretch"}</span><b>${a.worst.dead ? (a.worst.secs < 90 ? a.worst.secs + "<small> sec</small>" : Math.round(a.worst.secs / 60) + "<small> min</small>") : a.worst.score + "<small> score</small>"}</b><span id="ww">${where(a.worst)}</span></button></div>` : "";
  const compare = prev ? (n => `<div class="vs"><b style="color:${rgba(n >= 0 ? 84 : 30)}">${n > 0 ? "+" : ""}${n}</b><span>${n > 0 ? "Better than" : n < 0 ? "Worse than" : "The same as"} ${weekday(prev.start)}, ${day(prev.start).replace(/^\w+,? /, "")}, when the same trip scored ${prev.a.score}</span></div>`)(a.score - prev.a.score) : "";
  const buttons = `<button class="go" data-do="rewind"${P.length ? "" : " hidden"}>Rewind</button><button class="ghost" data-do="all">All drives</button><button data-do="drive">New drive</button>`;
  const s = show("sum scroll", `<div class="scene"><canvas role="img" aria-label="Your route in 3D, taller and bluer where the internet was better"></canvas><div class="shade"></div>
    <div class="head"><div class="big" style="color:${rgba(a.score)}">${a.score}</div><div class="who"><button data-do="name" title="Rename">${esc(title(d))}</button><div class="soft">${d.example ? "Example drive" : day(d.start)}, ${clock(d.start)}</div><div class="soft">${length(a.dist)}, ${Math.max(1, Math.round(a.secs / 60))} min</div></div></div>
    ${pads}${osm(d.example)}<div class="fly"><button class="small" data-do="fly" aria-pressed="false"${a.dist > 300 ? "" : " hidden"}>Fly route</button>${wide ? buttons : ""}</div></div>
    <div class="body${wide ? " scroll" : ""}"><h1>${headline(a)}</h1>
    <div><div class="bars" aria-hidden="true">${a.share.map((v, i) => v ? `<i style="flex:${v} 1 0;background:linear-gradient(180deg,${rgba(hue[i])},${rgba(hue[i], 0.45)})"></i>` : "").join("")}</div><div class="four legend">${a.share.map((v, i) => `<div><b style="color:${rgba(hue[i])}">${v}%</b><span>${["Dead", "Weak", "Good", "Great"][i]}</span></div>`).join("")}</div></div>
    ${tiles}<div><h2>Packets a second, by site</h2><div class="sites" style="grid-template-columns:repeat(${Math.max(1, d.sites.length)},minmax(0,1fr))">${d.sites.map((n, i) => { const v = a.per[i], c = Math.min(98, v / MAX_PER_SITE * 100); return `<div><b>${v < 9.5 ? v.toFixed(1) : Math.round(v)}</b><i style="height:${Math.max(2, (wide ? 62 : 130) * v / top)}px;background:linear-gradient(180deg,${rgba(c)},${rgba(c, 0.2)});animation-delay:${-i * 0.8}s"></i><span>${esc(n)}</span></div>`; }).join("")}</div></div>
    <div class="three">${stat("Packets", a.packets.toLocaleString())}${stat("Average", Math.round(a.avg) + "/s")}${stat("Best", Math.round(a.top) + "/s")}${stat("Reply", a.rtt ? Math.round(a.rtt) + " ms" : "none")}${stat("No signal", a.gone < 90 ? a.gone + " s" : Math.round(a.gone / 60) + " min")}${stat("Data, about", size(a.bytes))}</div>
    ${compare}${wide ? (d.example ? "" : `<button class="quiet" data-do="del">Delete drive</button>`) : `<div class="two">${buttons}${d.example ? "" : `<button class="quiet" data-do="del">Delete drive</button>`}</div>`}</div>`, { sideways: true });
  s.relayout = () => viewSummary(d); trip(s, d, { mid: 0.52 });
  const pick = k => b => { const r = a[k], on = s.picked === k ? null : k; s.picked = on; s.fly = false; s.rig.home(); s.spot = on ? s.base[Math.round(r.mid * (s.base.length - 1) / Math.max(1, P.length - 1))] : null; s.root.querySelectorAll(".tile").forEach(t => t.setAttribute("aria-pressed", t === b && !!on)); flyText(); if (on && !wide) s.root.scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" }); };
  const flyText = () => { const b = s.root.querySelector("[data-do=fly]"); b.textContent = s.fly ? "Stop" : "Fly route"; b.classList.toggle("on", s.fly); b.setAttribute("aria-pressed", s.fly); };
  s.onMap = w => { const n = r => r && roadAt(w, ...s.f.at(P[r.mid].lat, P[r.mid].lon), Math.max(6, 80 * s.f.k)); if (tiles) { $("#bw").innerHTML = where(a.best, n(a.best)); $("#ww").innerHTML = where(a.worst, n(a.worst)); } text("[data-do=name]", title(d)); };
  Object.assign(s.do, { best: pick("best"), worst: pick("worst"), fly: () => { s.fly = !s.fly; s.spot = null; s.picked = null; s.rig.home(); s.root.querySelectorAll(".tile").forEach(t => t.setAttribute("aria-pressed", false)); flyText(); }, rewind: () => viewRewind(d), all: () => viewAll(), drive: startDrive,
    name: () => { if (d.example) return; const n = prompt("Name this drive", title(d)); if (n && n.trim()) { d.name = n.trim().slice(0, 60); d.named = true; save(d); text("[data-do=name]", d.name); } },
    del: b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "Tap again to delete"; return; } store.remove(d.id).catch(() => { }); drives = drives.filter(x => x !== d); home(); } });
}

/* ---- rewind ---- */
const bars = (P, d, w, h, n) => { const N = Math.min(n, P.length), b = w / N; return Array.from({ length: N }, (_, i) => { const p = P[Math.round(i * (P.length - 1) / Math.max(1, N - 1))], y = Math.max(2, Math.min(1, rel(d, p.rate) / 64) * h); return `<rect x="${(i * b).toFixed(1)}" y="${(h - y).toFixed(1)}" width="${(b * 0.8).toFixed(1)}" height="${y.toFixed(1)}" fill="${rgba(p.score)}"/>`; }).join(""); };
function viewRewind(d, pos = 0) {
  const a = d.a, P = a.pts, s = show("rew", `<div class="scene"><canvas role="img" aria-label="The whole route in 3D"></canvas><div class="shade"></div><div class="head"><div class="big" style="color:${rgba(a.score)}">${a.score}</div><div class="who"><h1>${esc(title(d))}</h1><div class="soft">${length(a.dist)}, ${Math.max(1, Math.round(a.secs / 60))} min</div><div class="soft">Best ${Math.round(a.top)} packets/s</div></div></div>${pads}<span class="hint">Loading map</span>${osm(d.example)}</div>
    <div class="panel"><div class="trackbox"><div class="spot"><b id="band"></b><span class="soft" id="where"></span></div><div class="track"><svg viewBox="0 0 350 48" preserveAspectRatio="none" aria-hidden="true">${bars(P, d, 350, 48, 70)}</svg><input type="range" min="0" max="${P.length - 1}" step="1" value="${pos}" aria-label="Move along the drive"></div></div>
    <div class="four">${stat("Packets/s", "", "r")}${stat("Score", "", "s")}${stat("Reply", "", "m")}${stat("Lost", "", "l")}</div><div class="row"><button class="go grow" data-do="fly">Fly route</button><button class="ghost grow" data-do="sum">Summary</button></div></div>`);
  s.relayout = () => viewRewind(d, Math.round(s.pos)); trip(s, d, { pos, mid: 0.58 }); let W = null, shown = -1; const input = $("input");
  const tell = i => { i = Math.max(0, Math.min(P.length - 1, i)); if (i === shown) return; shown = i; const p = P[i], road = W ? roadAt(W, ...s.f.at(p.lat, p.lon), Math.max(6, 80 * s.f.k)) : ""; input.value = i; text("#band", band(p.score)); $("#band").style.color = rgba(p.score); const w = [clock(d.start + p.t), road, unit() + " " + far(p.at).toFixed(1)].filter(Boolean).join(", "); text("#where", w); input.setAttribute("aria-valuetext", w + ", score " + p.score); text("#r", Math.round(p.rate)); text("#s", p.score < 0 ? "none" : p.score); text("#m", p.rtt ? Math.round(p.rtt) + " ms" : "none"); text("#l", p.score < 0 ? "none" : Math.round(p.loss * 100) + "%"); };
  s.onMap = w => { W = w; const i = shown; shown = -1; tell(i); }; s.onFly = i => { s.pos = Math.min(P.length - 1.02, i); tell(Math.round(i)); };
  const fly = on => { s.fly = on; const b = $("[data-do=fly]"); b.textContent = on ? "Stop" : "Fly route"; };
  input.addEventListener("input", () => { fly(false); s.pos = Math.min(P.length - 1.01, +input.value); tell(+input.value); if (still.matches) draw(0); });
  s.do.fly = () => { if (!s.fly) { const i = s.path ? s.path.findIndex(p => p[2] >= s.pos / (P.length - 1) * (s.W.length - 1)) : 0; s.rig.fly.path = s.path; s.rig.fly.l = Math.max(0, i); s.rig.home(); } fly(!s.fly && !!s.path); }; s.do.sum = () => viewSummary(d); tell(pos);
}

/* ---- all drives ---- */
function viewAll(pick = null) {
  if (!drives.length) return viewStart();
  const avg = Math.round(drives.reduce((n, d) => n + d.a.score, 0) / drives.length);
  const s = show("every", `<div class="scene"><canvas role="img" aria-label="Every drive on one 3D map"></canvas><div class="shade"></div><div class="head"><div class="big" id="big"></div><div class="who"><h1 id="nm"></h1><div class="soft" id="sub"></div></div></div>${pads}<span class="hint">Loading map</span>${osm(examples)}</div>
    <div class="modes"><button class="small" data-do="all">All drives</button><button class="small" data-do="fly">Fly route</button><div class="seg"><button class="small" data-do="d3">3D</button><button class="small" data-do="d2">Flat</button></div></div>
    <div class="list scroll">${drives.map((d, i) => `<button class="item" data-do="pick" data-i="${i}" aria-pressed="false"><span><em>${esc(title(d))}</em><small>${day(d.start)}, ${length(d.a.dist)}</small></span><svg viewBox="0 0 96 30" aria-hidden="true">${bars(d.a.pts, d, 96, 30, 28)}</svg><b style="color:${rgba(d.a.score)}">${d.a.score}</b></button>`).join("")}</div>
    <div class="foot row"><button class="go" data-do="drive">Start drive</button><button data-do="open" hidden>Open</button><button data-do="settings">Settings</button></div>`);
  Object.assign(s, { pick, flat: false, fly: false, k: 0, z: 0, spin: 0, under: null }); let L = [], f = null, paths = new Map(), cam = null;
  const build = anchor => { // drives near each other share one map; a far-away drive gets its own
    const mid = d => d.a.pts.length ? d.a.pts[d.a.pts.length >> 1] : d.a.place && { lat: d.a.place[0], lon: d.a.place[1] }, m = mid(anchor), group = m ? drives.filter(d => d.a.pts.length > 1 && (d === anchor || (x => x && metres([x.lat, x.lon], [m.lat, m.lon]) < 60000)(mid(d)))).slice(0, 40) : []; if (group.length && !group.includes(anchor) && anchor.a.pts.length > 1) group.push(anchor);
    f = frame(group.length ? group : [anchor]); L = []; paths = new Map(); cam = null; s.scene.world = null; if (!f) { mapNote(s, "No location was recorded for this drive"); return; } const ends = d => [d.a.pts[0], d.a.pts[d.a.pts.length - 1]].map(p => [p.lat, p.lon]), seen = [];
    for (const d of group) { const w = wallOf(d, f, 60), xs = w.map(p => p[0]), ys = w.map(p => p[1]), e = ends(d), box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], twin = seen.some(q => [[0, 1], [1, 0]].some(([i, j]) => metres(q[0], e[i]) < 600 && metres(q[1], e[j]) < 600) && q[2] < d.a.dist * 1.3 && q[2] > d.a.dist / 1.3); if (!twin) seen.push([...e, d.a.dist]); L.push({ d, w, twin, h: 0, o: twin ? 0 : 1, c: [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2], e: Math.max(box[1] - box[0], box[3] - box[2], 20) }); }
    const main = L.filter(l => !l.twin); s.tour = tour(main.map(l => [l.w, L.indexOf(l)]));
    const route = L.flatMap(l => l.w), mapIn = () => worldFor(group.length ? group : [anchor], f, route.length ? route : [[0, 0]]).then(w => { if (screen !== s) return; s.scene.world = w; s.scene.tint(route); mapNote(s, HINT); if (still.matches) draw(0); }).catch(() => { if (screen === s) { mapNote(s, "Map not loaded. It will retry when you're online."); addEventListener("online", mapIn, { once: true }); } }); mapIn();
  };
  const tell = () => { const d = s.pick || (s.fly ? s.under : null); text("#big", d ? d.a.score : avg); $("#big").style.color = rgba(d ? d.a.score : avg); text("#nm", d ? title(d) : "All drives"); text("#sub", d ? day(d.start) : examples ? `average of ${drives.length} example drives` : drives.length === 1 ? "1 drive so far" : `average of ${drives.length}`); s.root.querySelectorAll(".item").forEach((b, i) => b.setAttribute("aria-pressed", drives[i] === d)); const on = (k, v) => { const b = $(`[data-do=${k}]`); b.classList.toggle("on", v); b.setAttribute("aria-pressed", v); }; on("all", !s.pick); on("fly", s.fly); on("d3", !s.flat); on("d2", s.flat); text("[data-do=fly]", s.fly ? "Stop" : "Fly route"); $("[data-do=open]").hidden = !s.pick; $("[data-do=settings]").hidden = !!s.pick; };
  Object.assign(s.do, { all: () => { s.pick = null; s.rig.home(); tell(); }, fly: () => { s.fly = !s.fly; s.flat = false; s.rig.home(); tell(); }, d3: () => { s.flat = false; tell(); }, d2: () => { s.flat = true; s.fly = false; s.rig.home(); tell(); }, pick: b => { const d = drives[+b.dataset.i]; s.pick = s.pick === d ? null : d; if (s.pick && !L.some(l => l.d === d)) build(d); s.rig.home(); tell(); }, open: () => viewSummary(s.pick), drive: startDrive, settings: viewSettings });
  build(pick || drives.find(d => d.a.pts.length) || drives[0]); tell();
  s.paint = (sc, dt, t) => {
    const w = sc.w > sc.h * 1.2, e = still.matches ? 1 : Math.min(1, dt * 3.2), P = L.find(l => l.d === s.pick), want = P ? [P.c[0], P.c[1], P.e * (w ? 2 : 2.5), Math.max(0.03, Math.min(1, P.e / 700))] : [0, 0, w ? 1500 : 1650, 1]; cam = cam ? cam.map((v, i) => mix(v, want[i], e)) : want; const u = sc.u = cam[3];
    s.k = mix(s.k, s.flat ? 1 : 0, e); for (const l of L) { const on = P ? l === P : !l.twin; l.h = mix(l.h, on ? (P ? 1 : 0.62) : 0, still.matches ? 1 : Math.min(1, dt * 2.6)); l.o = mix(l.o, on ? 1 : P ? (l.twin ? 0 : 0.22) : 0, e); }
    if (s.rig.idle) s.spin += dt * 0.2; let path = s.tour; if (P && P.w.length > 6) { const key = P.d; if (!paths.has(key)) paths.set(key, lap(P.w, L.indexOf(P), want[3])); path = paths.get(key); }
    if (path && path.length > 6) { const at = s.rig.advance(path, p => L[p[3]].w[p[2]], dt, s.fly ? 130 : 170, u, P ? 1 : 0.62), d = L[at[3]].d; if (d !== s.under) { s.under = d; if (s.fly) tell(); } }
    s.z += ((s.fly ? 1 : 0) - s.z) * (still.matches ? 1 : Math.min(1, dt * 1.6)); const z = s.z * s.z * (3 - 2 * s.z), k = s.k;
    s.rig.apply(sc, s.rig.chase({ x: cam[0], y: cam[1], yaw: mix(-0.6 + Math.sin(s.spin) * 0.75, 0, k), pitch: mix(0.64 + Math.sin(s.spin * 0.7) * 0.14, 1.565, k), dist: cam[2] * mix(1, 1.15, k), f: w ? sc.h : Math.min(720, sc.h * 1.7), sx: sc.w * (w ? 0.55 : 0.5), sy: sc.h * mix(w ? 0.56 : 0.62, 0.55, k), top: w ? 0 : 0.12 }, z, t, u), dt);
    sc.begin(); sc.ground(); const out = []; for (const l of L) if (l.o > 0.02) { sc.ribbon(l.w, l.o); if (l.h * (1 - k) > 0.02) sc.wall(out, l.w, l.h * (1 - k), Math.min(1, l.o), t); } sc.city(out, (1 - k * 0.9) * Math.max(0.15, u)); sc.solids(out); sc.names(); for (const l of L) if (l.h > 0.3) sc.sparks(l.w, l.h * (1 - k), t, P ? 12 : 5);
  };
}

/* ---- settings ---- */
function viewSettings() {
  const row = ([n, u], i, mine) => `<label><input type="checkbox" value="${esc(u)}"${chosen.includes(u) ? " checked" : ""}>${esc(n)}${mine ? `<button class="small" data-do="drop" data-i="${i}">Remove</button>` : ""}</label>`;
  const s = show("set scroll", `<h1>Settings</h1><div><h2>Sites to test</h2>${SITES.map((x, i) => row(x, i)).join("")}${own.map((x, i) => row(x, i, true)).join("")}<div class="row" style="margin-top:12px"><input type="url" placeholder="https://your-site.com" aria-label="Your own site"><button class="small" data-do="add">Add</button></div></div>
    <div><h2>Distance</h2><div class="seg" style="width:max-content"><button class="small${miles ? " on" : ""}" data-do="mi">Miles</button><button class="small${miles ? "" : " on"}" data-do="km">Kilometres</button></div></div>
    <div><h2>Your drives</h2><p>Drives are saved only in this browser. Save a copy to keep them or move them to another device.</p><div class="row" style="margin-top:12px"><button class="small grow" data-do="out">Save a copy</button><button class="small grow" data-do="into">Load a copy</button></div><input type="file" accept=".json,application/json" hidden></div>
    <div><h2>How it works</h2><p>A packet is one small request to a site and its reply, at most ${MAX_PER_SITE} a second per site. The score is 60% packets per second, 25% reply time and 15% loss. City blocks show how built-up an area is in OpenStreetMap, not exact buildings. Map pictures come from <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, so it can tell which areas you view.</p></div>
    <button class="go" data-do="done">Done</button>`);
  const keep = () => prefs.set("sites", chosen); s.relayout = null;
  s.root.addEventListener("change", e => { if (e.target.type === "checkbox") { const u = e.target.value; chosen = chosen.filter(x => x !== u); if (e.target.checked) chosen.push(u); if (!chosen.length) { chosen = [u]; e.target.checked = true; } keep(); } });
  s.root.querySelector("input[type=file]").addEventListener("change", async e => { try { const list = JSON.parse(await e.target.files[0].text()).drives; let n = 0; for (const d of list) if (Number.isFinite(d.id) && Number.isFinite(d.start) && Array.isArray(d.samples) && Array.isArray(d.sites) && d.samples.every(Array.isArray)) { await store.put({ id: d.id, start: d.start, name: d.name ? String(d.name).slice(0, 60) : undefined, named: !!d.named, sites: d.sites.map(String), samples: d.samples, total: +d.total || 0, mapBytes: +d.mapBytes || 0 }); n++; } await loadDrives(); text("[data-do=into]", `Loaded ${n}`); } catch (x) { text("[data-do=into]", "Can't read that file"); } });
  Object.assign(s.do, { done: home, mi: () => { miles = true; prefs.set("miles", true); viewSettings(); }, km: () => { miles = false; prefs.set("miles", false); viewSettings(); }, into: () => s.root.querySelector("input[type=file]").click(),
    add: () => { const i = s.root.querySelector("input[type=url]"); let u; try { u = new URL(/^https?:\/\//i.test(i.value) ? i.value : "https://" + i.value); } catch (x) { i.focus(); return; } if (u.protocol !== "https:" || !u.hostname.includes(".")) { i.focus(); return; } own.push([u.hostname.replace(/^www\./, ""), u.href]); chosen.push(u.href); prefs.set("own", own); keep(); viewSettings(); },
    drop: b => { const [x] = own.splice(+b.dataset.i, 1); chosen = chosen.filter(u => u !== x[1]); if (!chosen.length) chosen = [SITES[0][1]]; prefs.set("own", own); keep(); viewSettings(); },
    out: () => { const list = examples ? [] : drives.map(({ a, ...d }) => d), url = URL.createObjectURL(new Blob([JSON.stringify({ app: "blipscope-drive", drives: list })], { type: "application/json" })), l = document.createElement("a"); l.href = url; l.download = "blipscope-drives.json"; l.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); } });
}

/* ---- driving ---- */
// For trying the app at a desk: open the page with #simulate and it drives itself across lower Manhattan.
const SIM = [[40.7046, -74.0137], [40.7075, -74.0113], [40.7105, -74.0086], [40.7127, -74.0059], [40.7118, -74.0041], [40.7086, -73.9991], [40.7061, -73.9969], [40.7033, -73.9935], [40.7003, -73.9901], [40.6957, -73.987], [40.6932, -73.9868]];
function watch(ok, no) {
  if (!simulate) { if (!navigator.geolocation) { no({ code: 2 }); return () => { }; } const id = navigator.geolocation.watchPosition(p => ok(p.coords), no, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 }); return () => navigator.geolocation.clearWatch(id); }
  let m = 0; const id = setInterval(() => { m += 22; let r = m; for (let i = 0; i < SIM.length - 1; i++) { const l = metres(SIM[i], SIM[i + 1]); if (r <= l) { const t = r / l; ok({ latitude: mix(SIM[i][0], SIM[i + 1][0], t), longitude: mix(SIM[i][1], SIM[i + 1][1], t), accuracy: 5, speed: 22 }); return; } r -= l; } }, 1000); return () => clearInterval(id);
}
let driving = null;
function startDrive() {
  if (driving) return; const list = sites(), n = list.length, d = { id: Date.now(), start: Date.now(), sites: list.map(s => s[0]), samples: [], total: 0, live: true }; if (simulate) { d.name = "Simulated drive"; d.named = true; }
  const bytes0 = usage.bytes, K = 1 / 3.5; let now = { rate: 0, rtt: 0, loss: 0, per: list.map(() => 0), live: n }, warm = 0, fix = null, fixAt = 0, origin = null, pos = null, aim = null, W = [], yaw = null, loadedAt = null, loading = false, lock = null, sum = 0, road = "", gps = "Finding your location";
  const s = show("live", `<div class="scene"><canvas role="img" aria-label="A wall of colour growing behind you, taller where the internet is faster"></canvas><div class="shade" style="${wide ? "" : "height:300px"}"></div><div class="head"><div class="top"><span id="road"></span><span id="far"></span></div><div class="rate"><div class="big" id="rate">0</div><span>packets<br>a second</span></div></div>${osm(false)}<div class="note" id="note" role="status"></div></div>
    <div class="panel"><div class="three">${stat("Score here", "", "here")}${stat("Drive score", "", "sofar")}${stat("Reply", "", "reply")}</div><button class="go" data-do="end">End drive</button></div>`); driving = d;
  const worker = new Worker("probe.js"); worker.postMessage({ sites: list.map(x => x[1]) });
  const here = () => score(now.rate, now.rtt, now.loss, Math.max(1, now.live)), tall = r => r * 64 / (MAX_PER_SITE * n);
  worker.onmessage = e => { now = e.data; warm++; d.total = now.total; if (warm < 6) return; const c = here(); text("#rate", Math.round(now.rate)); $("#rate").style.color = rgba(c); text("#here", c); $("#here").style.color = rgba(c); text("#reply", now.rtt ? Math.round(now.rtt) + " ms" : "none"); };
  const awake = async () => { try { if (navigator.wakeLock && !document.hidden) lock = await navigator.wakeLock.request("screen"); } catch (x) { lock = null; } }; awake(); const back = () => { if (!document.hidden && screen === s) awake(); }; document.addEventListener("visibilitychange", back);
  let dist = 0, prev = null;
  const stop = watch(c => {
    if (c.accuracy > 150) { gps = "Waiting for a better GPS signal"; return; } const p = [c.latitude, c.longitude]; fix = { p, speed: c.speed }; fixAt = performance.now(); gps = "";
    if (!origin) { origin = p; pos = [0, 0]; prev = p; }
    aim = toLocal(p[0], p[1], origin).map(v => v * K); const m = metres(prev, p); if (m >= 12 || (!W.length && warm >= 6)) { if (m >= 12) { dist += m; prev = p; } if (warm >= 6) W.push([aim[0], aim[1], here(), tall(now.rate)]); if (W.length > 700) W.shift(); }
    if (!loading && (!loadedAt || metres(loadedAt, p) > 900)) { loading = true; const dy = 1500 / 110574, dx = dy / Math.cos(p[0] * Math.PI / 180), at = p; fetchBox([p[0] - dy, p[1] - dx, p[0] + dy, p[1] + dx], 6).then(t => { if (screen !== s) return; s.scene.world = world(t, origin, K, W.length ? W.slice(-60) : [aim], [], { clear: 30, blocks: 260 }); s.scene.tint(W.slice(-200)); loadedAt = at; loading = false; }).catch(() => { setTimeout(() => { loading = false; }, 8000); }); }
  }, e => { if (!fix) gps = e.code === 1 ? "Location is off for this page. Allow it in your browser to see the map. Your internet is still being tested." : "Finding your location"; });
  const t0 = performance.now(); let saved = 0;
  const every = setInterval(() => {
    if (document.hidden || warm < 6) return; const t = performance.now() - t0, fresh = fix && performance.now() - fixAt < 2500, c = here();
    d.samples.push([Math.round(t), fresh ? +fix.p[0].toFixed(6) : null, fresh ? +fix.p[1].toFixed(6) : null, now.rate, Math.round(now.rtt), +now.loss.toFixed(2), c, fix && fix.speed ? +fix.speed.toFixed(1) : 0, now.per]);
    sum += c; text("#sofar", Math.round(sum / d.samples.length)); if (s.scene.world && aim) road = roadAt(s.scene.world, aim[0], aim[1], 14); text("#road", road || (fix ? "Driving" : "")); text("#far", length(dist)); $("#note").textContent = gps || (lock || simulate || d.samples.length > 12 ? "" : "Keep this screen on while you drive"); $("#note").hidden = !$("#note").textContent;
    if (d.samples.length % 4 === 0) s.scene.tint(W.slice(-200));
    if (d.samples.length - saved >= 15) { saved = d.samples.length; save({ ...d }); }
  }, 1000);
  $("#note").textContent = gps;
  s.leave = () => { clearInterval(every); stop(); worker.terminate(); document.removeEventListener("visibilitychange", back); if (lock) lock.release().catch(() => { }); driving = null; };
  s.do.end = async () => { d.mapBytes = usage.bytes - bytes0; delete d.live; s.leave(); s.leave = null; if (d.samples.length < 5) { store.remove(d.id).catch(() => { }); return home(); } await save(d); if (examples) { drives = []; examples = false; } ready(d); drives.unshift(d); viewSummary(d); };
  s.paint = (sc, dt, t) => {
    const w = sc.w > sc.h * 1.2; if (pos && aim) { const g = still.matches ? 1 : Math.min(1, dt * 1.6); pos = [mix(pos[0], aim[0], g), mix(pos[1], aim[1], g)]; }
    const a = pos || [0, 0], old = W[Math.max(0, W.length - 6)], new_ = W[W.length - 1]; if (W.length > 2) { const want = -0.72 - Math.atan2(new_[1] - old[1], new_[0] - old[0]); if (yaw == null) yaw = want; const q = want - yaw; yaw += Math.atan2(Math.sin(q), Math.cos(q)) * (still.matches ? 1 : Math.min(1, dt * 1.2)); }
    s.rig.apply(sc, { x: a[0], y: a[1], yaw: (yaw ?? -0.6) + Math.sin(t * 0.4) * 0.06, pitch: 0.5, dist: w ? 760 : 830, f: w ? sc.h : 640, sx: sc.w * (w ? 0.7 : 0.67), sy: sc.h * (w ? 0.68 : 0.77), top: w ? 0.04 : 0.34 }, dt); sc.begin(); sc.ground(); if (!pos) return;
    const c = here(), r = tall(now.rate), cut = W.filter(p => (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2 < 1.4e6), p = [...cut.slice(0, -1), [a[0], a[1], c, r]]; if (p.length > 1) { sc.ribbon(p, 1); } const out = []; sc.wall(out, p, 0.8, 1, t); sc.city(out, 0.5); sc.solids(out); sc.names(); sc.sparks(p, 0.8, t, 14); sc.beam(a[0], a[1], r, c, t); sc.marker(a[0], a[1], r * 0.8, c, t, 14);
  };
}

const home = () => drives.length && !examples ? viewAll() : viewStart();
addEventListener("beforeunload", e => { if (driving && driving.samples.length > 10) e.preventDefault(); });
fit(); loadDrives().then(home);
