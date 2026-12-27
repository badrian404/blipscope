// Real streets, water, parks and building density from OpenStreetMap, as OpenFreeMap vector tiles.
import { toLocal } from "./route.js";
const JSON_URL = "https://tiles.openfreemap.org/planet", WANT = new Set(["transportation", "transportation_name", "water", "park", "landcover", "building"]);
const cache = new Map(); let template = null; export const usage = { bytes: 0 };

/* ---- Mapbox Vector Tile decoding ---- */
export function decode(buf) {
  const b = new Uint8Array(buf), view = new DataView(b.buffer, b.byteOffset, b.byteLength), text = new TextDecoder(), out = {};
  const varint = s => { let r = 0, m = 1, c; do { c = b[s.p++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; };
  const each = (p, end, fn) => { const s = { p }; while (s.p < end) { const tag = varint(s), f = tag >> 3, w = tag & 7; if (w === 2) { const n = varint(s), a = s.p; s.p += n; fn(f, a, s.p, 0); } else if (w === 0) fn(f, 0, 0, varint(s)); else { const at = s.p; s.p += w === 5 ? 4 : 8; fn(f, at, s.p, w); } } };
  each(0, b.length, (f, a, e) => {
    if (f !== 3) return;
    let name = "", extent = 4096; const keys = [], vals = [], feats = [];
    each(a, e, (g, x, y, v) => {
      if (g === 1) name = text.decode(b.subarray(x, y)); else if (g === 2) feats.push([x, y]); else if (g === 3) keys.push(text.decode(b.subarray(x, y))); else if (g === 5) extent = v;
      else if (g === 4) { let q = null; each(x, y, (h, i, j, n) => { q = h === 1 ? text.decode(b.subarray(i, j)) : h === 2 ? view.getFloat32(i, true) : h === 3 ? view.getFloat64(i, true) : h === 6 ? (n % 2 ? -(n + 1) / 2 : n / 2) : h === 7 ? !!n : n; }); vals.push(q); }
    });
    if (!WANT.has(name)) return;
    out[name] = feats.map(([x, y]) => {
      const props = {}, lines = []; let type = 0;
      each(x, y, (g, i, j, v) => {
        if (g === 3) type = v;
        else if (g === 2) { const s = { p: i }; while (s.p < j) { const k = varint(s), q = varint(s); props[keys[k]] = vals[q]; } }
        else if (g === 4) { const s = { p: i }; let cx = 0, cy = 0, line = null; const zz = n => n % 2 ? -(n + 1) / 2 : n / 2; while (s.p < j) { const c = varint(s), id = c & 7, n = c >> 3; if (id === 7) { if (line) line.push(line[0]); continue; } for (let k = 0; k < n; k++) { cx += zz(varint(s)); cy += zz(varint(s)); if (id === 1) lines.push(line = []); line.push([cx / extent, cy / extent]); } } }
      });
      return { type, props, lines };
    });
  });
  return out;
}

const X = (lon, z) => (lon + 180) / 360 * 2 ** z, Y = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
const lonOf = (x, z) => x / 2 ** z * 360 - 180, latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;

async function tile(z, x, y) {
  const k = z + "/" + x + "/" + y; if (cache.has(k)) return cache.get(k);
  const job = (async () => {
    if (!template) { const r = await fetch(JSON_URL); if (!r.ok) throw Error("map " + r.status); template = (await r.json()).tiles[0]; }
    const r = await fetch(template.replace("{z}", z).replace("{x}", x).replace("{y}", y)); if (r.status === 404 || r.status === 204) return { z, x, y, l: {} };
    if (!r.ok) throw Error("map " + r.status); const buf = await r.arrayBuffer(); usage.bytes += buf.byteLength; return { z, x, y, l: decode(buf) };
  })();
  cache.set(k, job); job.catch(() => cache.delete(k)); if (cache.size > 80) cache.delete(cache.keys().next().value);
  return job;
}

// box: [south, west, north, east]. Picks the closest zoom that needs at most `max` tiles.
export async function fetchBox(box, max = 16) {
  let z = 13, r; for (; z > 3; z--) { r = [X(box[1], z), X(box[3], z), Y(box[2], z), Y(box[0], z)].map(Math.floor); if ((r[1] - r[0] + 1) * (r[3] - r[2] + 1) <= max) break; }
  const want = []; for (let x = r[0]; x <= r[1]; x++) for (let y = r[2]; y <= r[3]; y++) want.push([z, x, y]);
  const got = []; let bad = 0; await Promise.all([0, 1, 2, 3].map(async () => { for (let w; (w = want.shift());) try { got.push(await tile(...w)); } catch (e) { bad++; } }));
  if (!got.length) throw Error("map unavailable"); got.bad = bad; return got;
}

// The closest-zoom tiles the route passes through, for city blocks and small streets on longer trips.
export async function fetchAlong(points, max = 24) {
  const z = 13, seen = new Map(), m = 0.12; for (const [lat, lon] of points) for (const [a, b] of [[-m, -m], [m, -m], [m, m], [-m, m]]) { const x = Math.floor(X(lon, z) + a), y = Math.floor(Y(lat, z) + b); seen.set(x + "/" + y, [z, x, y]); }
  if (seen.size > max) return []; const want = [...seen.values()], got = [];
  await Promise.all([0, 1, 2, 3].map(async () => { for (let w; (w = want.shift());) try { got.push(await tile(...w)); } catch (e) { /* fewer blocks, nothing worse */ } })); return got;
}

const MAJOR = { motorway: 13, trunk: 12, primary: 10, secondary: 8, tertiary: 6 }, MINOR = new Set(["minor", "busway"]);
// Builds the 3D world: origin [lat, lon], k = world units per metre, route = [[x, y], ...] in world units.
export function world(tiles, origin, k, route, detail = [], opt = {}) {
  const W = { roads: [], minor: [], water: [], park: [], city: [], names: [], named: [] }, cell = 27, grid = new Map(), seen = new Map();
  const near = (x, y) => { let m = 1e9; for (const p of route) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < m) m = d; } return Math.sqrt(m); };
  for (const t of [...tiles, ...detail]) {
    const extra = detail.includes(t);
    const at = p => { const l = toLocal(latOf(t.y + p[1], t.z), lonOf(t.x + p[0], t.z), origin); return [l[0] * k, l[1] * k]; };
    const path = (l, gap) => { const o = []; l.forEach((p, i) => { const q = at(p), z = o[o.length - 1]; if (!z || i === l.length - 1 || Math.hypot(q[0] - z[0], q[1] - z[1]) > gap) o.push(q); }); return o; };
    for (const f of t.l.transportation || []) { if (f.type !== 2 || f.props.ramp) continue; const w = MAJOR[f.props.class]; if (w) for (const l of extra ? [] : f.lines) W.roads.push({ w, p: path(l, 4) }); else if (MINOR.has(f.props.class)) for (const l of f.lines) W.minor.push(path(l, 6)); }
    if (!extra) for (const f of t.l.water || []) if (f.type === 3) W.water.push(f.lines.map(l => path(l, 4)).filter(l => l.length > 3));
    if (!extra) for (const f of t.l.park || []) if (f.type === 3) W.park.push(f.lines.map(l => path(l, 6)).filter(l => l.length > 3));
    if (!extra) for (const f of t.l.landcover || []) if (f.type === 3 && f.props.class === "wood") W.park.push(f.lines.map(l => path(l, 8)).filter(l => l.length > 3));
    for (const f of t.l.transportation_name || []) { const n = f.props["name:latin"] || f.props.name || f.props.ref; if (n && f.type === 2) for (const l of f.lines) W.named.push({ n, p: path(l, 8) }); }
    for (const f of t.l.building || []) for (const l of f.type === 3 ? f.lines : []) {
      let a = 0, x = 0, y = 0; const q = l.map(at); for (let i = 0; i < q.length - 1; i++) { a += q[i][0] * q[i + 1][1] - q[i + 1][0] * q[i][1]; x += q[i][0]; y += q[i][1]; } if (q.length < 4) continue;
      x /= q.length - 1; y /= q.length - 1; const key = Math.floor(x / cell) + "," + Math.floor(y / cell), g = grid.get(key) || { a: 0, x: 0, y: 0, h: 0 }, m = Math.abs(a) / 2; g.a += m; g.x += x * m; g.y += y * m; g.h = Math.max(g.h, f.props.render_height || 0); grid.set(key, g);
    }
  }
  // One block per grid cell: wider and taller where OpenStreetMap has more and taller buildings.
  for (const g of grid.values()) { if (!g.a) continue; const x = g.x / g.a, y = g.y / g.a, c = Math.min(1, g.a / cell / cell * 2.2), d = near(x, y); if (d < (opt.clear || 15) || c < 0.03) continue; W.city.push([x, y, 4 + 7 * c, 4 + 6 * c, 0, 8 + 34 * c + Math.min(70, g.h * 0.7), d]); }
  W.city.sort((a, b) => a[6] - b[6]); W.city.length = Math.min(W.city.length, opt.blocks || 420);
  for (const l of W.named) for (const p of l.p) { const d = near(p[0], p[1]), o = seen.get(l.n); if (!o || Math.abs(d - 26) < o[3]) seen.set(l.n, [p[0], p[1], l.n, Math.abs(d - 26)]); }
  W.names = [...seen.values()].sort((a, b) => a[3] - b[3]).slice(0, 16);
  return W;
}

// Name of the closest named road within `max` world units.
export function roadAt(W, x, y, max) {
  let best = "", m = max; for (const l of W.named) for (let i = 0; i < l.p.length - 1; i++) { const a = l.p[i], b = l.p[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y); if (d < m) { m = d; best = l.n; } }
  return best;
}
