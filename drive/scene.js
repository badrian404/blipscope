// A small 3D renderer on a 2D canvas: the map, the city blocks and the glowing wall.
const STOPS = [[0, 255, 36, 72], [28, 255, 107, 26], [48, 255, 200, 26], [66, 168, 236, 46], [82, 31, 224, 138], [92, 18, 211, 232], [100, 151, 128, 255]];
const LUT = Array.from({ length: 101 }, (_, s) => { let k = 0; while (k < 5 && s > STOPS[k + 1][0]) k++; const a = STOPS[k], b = STOPS[k + 1], t = (s - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(j => Math.round(a[j] + (b[j] - a[j]) * t)); });
const GREY = [110, 104, 130];
export const rgba = (s, a = 1) => { const c = s < 0 ? GREY : LUT[Math.max(0, Math.min(100, Math.round(s)))]; return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
export const mix = (a, b, t) => a + (b - a) * t;
const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - (1 - t) ** 3; };
const BG = "#0d0b14", TALL = 4; // world units of wall height per packet a second (at 64/s)

// Wall points are [x, y, score, packets/s scaled to 64].
export const fine = (p, n) => { const o = []; for (let i = 0; i < p.length - 1; i++) for (let k = 0; k < n; k++) { const t = k / n, a = p[i], b = p[i + 1]; o.push([mix(a[0], b[0], t), mix(a[1], b[1], t), a[2] < 0 || b[2] < 0 ? -1 : mix(a[2], b[2], t), mix(a[3], b[3], t)]); } if (p.length) o.push(p[p.length - 1]); return o; };

export class Scene {
  constructor(el) { this.el = el; this.c = el.getContext("2d"); this.u = 1; this.world = null; this.cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0.6, dist: 1700, f: 700, sx: 0, sy: 0, top: 0 }; this.size(1); }
  size(scale) { const w = this.w = this.el.offsetWidth || 390, h = this.h = this.el.offsetHeight || 400, r = Math.min((window.devicePixelRatio || 1) * scale, 2, Math.sqrt(3e6 / (w * h))); this.el.width = Math.round(w * r); this.el.height = Math.round(h * r); this.c.setTransform(r, 0, 0, r, 0, 0); }
  P(x, y, z) { const m = this.cam, dx = x - m.x, dy = y - m.y, u = dx * this.cy - dy * this.sy, v = dx * this.sy + dy * this.cy; z -= m.z; const d = m.dist - v * this.cp - z * this.sp, k = m.f / Math.max(d, 1); return [m.sx + u * k, m.sy + (v * this.sp - z * this.cp) * k, d, k]; }
  begin() { const m = this.cam, c = this.c; this.cy = Math.cos(m.yaw); this.sy = Math.sin(m.yaw); this.cp = Math.cos(m.pitch); this.sp = Math.sin(m.pitch); this.near = 60 * this.u; c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.fillStyle = BG; c.fillRect(0, 0, this.w, this.h); }
  // Adds ground lines to the current path, cut off at the near plane.
  trace(p, close) {
    const c = this.c, q = p.map(a => this.P(a[0], a[1], 0)), n = this.near; let pen = false;
    const cut = (i, j) => { const t = (n - q[i][2]) / (q[j][2] - q[i][2]), r = this.P(mix(p[i][0], p[j][0], t), mix(p[i][1], p[j][1], t), 0); return r; };
    const to = r => { pen ? c.lineTo(r[0], r[1]) : c.moveTo(r[0], r[1]); pen = true; };
    for (let i = 0; i < q.length; i++) { const vis = q[i][2] >= n; if (i && vis !== q[i - 1][2] >= n) { to(vis ? cut(i - 1, i) : cut(i, i - 1)); if (!vis && !close) pen = false; } if (vis) to(q[i]); }
    if (close && pen) c.closePath();
  }
  offscreen(p) { let l = 1, r = 1, b = 1; for (const a of [p[0], p[p.length >> 1], p[p.length - 1]]) { const q = this.P(a[0], a[1], 0); if (q[2] < this.near) return false; if (q[0] > -80) l = 0; if (q[0] < this.w + 80) r = 0; if (q[1] < this.h + 80) b = 0; } return l || r || b; }
  fill(list, col) { const c = this.c; c.fillStyle = col; for (const rings of list) { c.beginPath(); for (const r of rings) this.trace(r, true); c.fill("evenodd"); } }
  ground() {
    const W = this.world, c = this.c, m = this.cam; c.lineJoin = "round"; c.lineCap = "round";
    if (W) {
      this.fill(W.park, "#13201f"); this.fill(W.water, "#15203f");
      c.strokeStyle = "#2a2440"; c.lineWidth = 1; c.beginPath(); for (const p of W.minor) if (!this.offscreen(p)) this.trace(p); c.stroke();
      const by = new Map(); for (const r of W.roads) { if (this.offscreen(r.p)) continue; const a = r.p[r.p.length >> 1], w = Math.max(3, Math.min(60, Math.round(r.w * this.u * this.P(a[0], a[1], 0)[3] * 2))); (by.get(w) || by.set(w, []).get(w)).push(r.p); }
      c.strokeStyle = "#3a3354"; for (const [w, ps] of by) { c.lineWidth = w / 2; c.beginPath(); ps.forEach(p => this.trace(p)); c.stroke(); }
    }
    const hz = m.sy - m.f * Math.tan(Math.min(1.5, m.pitch)), top = Math.max(hz, m.top * this.h); // fade into the night at the horizon
    if (m.pitch < 1.2 && top < this.h) { const e = top + this.h * 0.2, g = c.createLinearGradient(0, top, 0, e); g.addColorStop(0, BG); g.addColorStop(1, "rgba(13,11,20,0)"); c.globalAlpha = Math.min(1, (1.2 - m.pitch) * 3); c.fillStyle = g; c.fillRect(0, 0, this.w, e); c.globalAlpha = 1; }
  }
  names() {
    const W = this.world; if (!W) return; const c = this.c, size = this.w > 600 ? 17 : 13, used = []; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `600 ${size}px Barlow, sans-serif`; c.lineJoin = "round"; c.lineWidth = 4; c.strokeStyle = BG; c.fillStyle = "#b3abd0";
    for (const [x, y, n] of W.names) { const q = this.P(x, y, 0); if (q[2] < this.near * 2 || q[0] < 0 || q[0] > this.w || q[1] < this.h * 0.2 || q[1] > this.h) continue; const hw = n.length * size * 0.28 + 6; if (used.some(b => Math.abs(b[0] - q[0]) < b[2] + hw && Math.abs(b[1] - q[1]) < size * 1.4)) continue; used.push([q[0], q[1], hw]); c.strokeText(n, q[0], q[1]); c.fillText(n, q[0], q[1]); if (used.length > 9) break; }
  }
  ribbon(p, a, n = p.length - 1) {
    const c = this.c; c.lineCap = "butt"; c.globalCompositeOperation = "lighter";
    for (const [w, o] of [[70, 0.05], [38, 0.09]]) for (let i = 0; i < n; i += 2) { const j = Math.min(i + 2, n), q = this.P(p[i][0], p[i][1], 0), r = this.P(p[j][0], p[j][1], 0); if (q[2] < this.near || r[2] < this.near) continue; c.strokeStyle = rgba(p[i][2], o * a); c.lineWidth = w * this.u * q[3]; c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo(r[0], r[1]); c.stroke(); }
    c.globalCompositeOperation = "source-over"; c.lineCap = "round";
    for (let i = 0; i < n; i++) { const q = this.P(p[i][0], p[i][1], 0), r = this.P(p[i + 1][0], p[i + 1][1], 0); if (q[2] < this.near || r[2] < this.near) continue; c.strokeStyle = rgba(p[i][2], a); c.lineWidth = Math.max(2.5, 9 * this.u * q[3]); c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo(r[0], r[1]); c.stroke(); }
  }
  wall(out, p, h, a, t, grow) {
    for (let i = 0; i < p.length - 1; i++) { const g = k => grow == null ? 1 : ease(grow * 2.2 - k / p.length * 1.2), u = p[i], v = p[i + 1], z0 = u[3] * TALL * this.u * h * g(i), z1 = v[3] * TALL * this.u * h * g(i + 1); if (z0 < 2 * this.u && z1 < 2 * this.u) continue; const b0 = this.P(u[0], u[1], 0), b1 = this.P(v[0], v[1], 0); if (b0[2] < this.near || b1[2] < this.near) continue; out.push([b0[2] + b1[2], b0, b1, this.P(u[0], u[1], z0), this.P(v[0], v[1], z1), u[2], a * (0.84 + 0.16 * Math.sin(i * 0.8 + t * 2.1) * Math.sin(i * 0.31 - t * 1.4))]); }
  }
  // Blocks take a little colour from the closest part of the route.
  tint(route) { const W = this.world; if (!W) return; W.tint = W.city.map(b => { let m = 1e9, s = 0; for (const p of route) { const d = Math.hypot(p[0] - b[0], p[1] - b[1]); if (d < m) { m = d; s = p[2]; } } return m < 130 && s >= 0 ? [s, 1 - m / 130] : [0, 0]; }); }
  city(out, up) {
    const W = this.world; if (!W || up < 0.02) return;
    W.city.forEach((b, i) => { const c = Math.cos(b[4]), n = Math.sin(b[4]), f = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [b[0] + u * b[2] * c - v * b[3] * n, b[1] + u * b[2] * n + v * b[3] * c]), q = f.map(p => this.P(p[0], p[1], 0)); if (q.some(p => p[2] < this.near * 1.2) || q[0][0] < -80 || q[0][0] > this.w + 80 || q[0][1] > this.h + 300) return; out.push([q[0][2] + q[2][2], "b", q, f.map(p => this.P(p[0], p[1], b[5] * up)), W.tint ? W.tint[i] : [0, 0]]); });
  }
  box([, , q, t, [s, k]]) {
    const c = this.c, L = LUT[Math.round(s)], col = (r, g, b, m) => "rgb(" + [r, g, b].map((v, j) => Math.round(mix(v, L[j], k * m))).join(",") + ")";
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; if ((q[j][0] - q[i][0]) * (t[i][1] - q[i][1]) - (q[j][1] - q[i][1]) * (t[i][0] - q[i][0]) > 0) continue; c.fillStyle = i % 2 ? col(30, 25, 50, 0.22) : col(38, 32, 62, 0.28); c.beginPath(); c.moveTo(q[i][0], q[i][1]); c.lineTo(q[j][0], q[j][1]); c.lineTo(t[j][0], t[j][1]); c.lineTo(t[i][0], t[i][1]); c.fill(); }
    c.fillStyle = col(58, 50, 90, 0.5); c.beginPath(); t.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.fill();
  }
  solids(q) {
    const c = this.c; q.sort((a, b) => b[0] - a[0]);
    for (const e of q) {
      if (e[1] === "b") { this.box(e); continue; }
      const [, b0, b1, t0, t1, s, a] = e, g = c.createLinearGradient(0, Math.min(t0[1], t1[1]), 0, Math.max(b0[1], b1[1]) + 0.1); g.addColorStop(0, rgba(s, 0.95 * a)); g.addColorStop(0.5, rgba(s, 0.72 * a)); g.addColorStop(1, rgba(s, 0.3 * a)); c.fillStyle = g; c.beginPath(); c.moveTo(b0[0], b0[1]); c.lineTo(t0[0], t0[1]); c.lineTo(t1[0], t1[1]); c.lineTo(b1[0], b1[1]); c.fill();
      c.lineCap = "round"; c.strokeStyle = `rgba(255,255,255,${0.85 * a})`; c.lineWidth = Math.max(1.4, Math.min(3.6, 3.2 * this.u * t0[3])); c.beginPath(); c.moveTo(t0[0], t0[1]); c.lineTo(t1[0], t1[1]); c.stroke();
    }
  }
  sparks(p, h, t, count) {
    const c = this.c, n = p.length - 1; if (n < 2) return; c.globalCompositeOperation = "lighter";
    for (let k = 0; k < count; k++) { const f = ((k * 0.618 + t * (0.035 + 0.02 * (k % 3))) % 1) * n, i = Math.min(Math.floor(f), n - 1), z = mix(p[i][3], p[i + 1][3], f - i) * TALL * this.u * h; if (z < 8 * this.u) continue; const q = this.P(mix(p[i][0], p[i + 1][0], f - i), mix(p[i][1], p[i + 1][1], f - i), z); if (q[2] < this.near) continue; c.fillStyle = rgba(p[i][2], 0.35); c.beginPath(); c.arc(q[0], q[1], 7, 0, 7); c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(q[0], q[1], 2.4, 0, 7); c.fill(); }
    c.globalCompositeOperation = "source-over";
  }
  marker(x, y, rate, s, t, up) {
    const c = this.c, g = this.P(x, y, 0), q = this.P(x, y, rate * TALL * this.u + up * this.u); if (g[2] < this.near || q[2] < this.near) return;
    for (let k = 0; k < 2; k++) { const r = (t * 0.7 + k / 2) % 1; c.strokeStyle = rgba(s, 1 - r); c.lineWidth = 2.5; c.beginPath(); c.ellipse(g[0], g[1], 8 + r * 34, (8 + r * 34) * this.sp, 0, 0, 7); c.stroke(); }
    c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.beginPath(); c.moveTo(g[0], g[1]); c.lineTo(q[0], q[1]); c.stroke(); c.fillStyle = "#fff"; c.beginPath(); c.arc(q[0], q[1], 10, 0, 7); c.fill(); c.fillStyle = rgba(s); c.beginPath(); c.arc(q[0], q[1], 6, 0, 7); c.fill();
  }
  beam(x, y, rate, s, t) { const c = this.c, n = Math.round(rate / 3); c.globalCompositeOperation = "lighter"; for (let k = 0; k < n; k++) { const f = (k * 0.618 + t * (0.5 + (k % 4) * 0.12)) % 1, a = k * 2.4, w = 26 * f, q = this.P(x + Math.cos(a) * w, y + Math.sin(a) * w, 30 + f * 420); if (q[2] < this.near) continue; c.fillStyle = k % 3 ? rgba(s, (1 - f) * 0.95) : `rgba(255,255,255,${1 - f})`; c.beginPath(); c.arc(q[0], q[1], 1.6 + 1.8 * (1 - f), 0, 7); c.fill(); } c.globalCompositeOperation = "source-over"; }
}

/* ---- The camera's flight path: out along one side of the wall, around the end, back along the other ---- */
const resample = (p, step) => { const o = []; let left = 0; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); let t = left; for (; t < l; t += step) o.push([mix(a[0], b[0], t / l), mix(a[1], b[1], t / l), a[2], a[3]]); left = t - l; } return o; };
const side = (p, off, k) => p.map((q, i) => { const a = p[Math.max(0, i - 2)], b = p[Math.min(p.length - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [q[0] - (b[1] - a[1]) / l * off, q[1] + (b[0] - a[0]) / l * off, i, k]; });
export function lap(p, k, u = 1) {
  const off = 120 * u, n = p.length - 1, m = Math.min(3, n), ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]), turn = (q, a, i) => Array.from({ length: 9 }, (_, j) => [q[0] + Math.cos(a - j * Math.PI / 8) * off, q[1] + Math.sin(a - j * Math.PI / 8) * off, i, k]);
  const o = side(p, off, k).concat(turn(p[n], ang(p[n - m], p[n]) + Math.PI / 2, n), side(p, -off, k).reverse(), turn(p[0], ang(p[0], p[m]) - Math.PI / 2, 0)); o.push(o[0]); return resample(o, 12 * u);
}
export function tour(walls, u = 1) { const o = []; walls.forEach(([p, k], i) => o.push(...side(p, (i % 2 ? -110 : 110) * u, k))); if (o.length) o.push(o[0]); return resample(o, 12 * u); }

// Touch, mouse and wheel control, plus smooth movement along a flight path.
export class Rig {
  constructor(el, redraw, vertical = true) {
    Object.assign(this, { yaw: 0, tilt: 0, zoom: 1, goal: 1, px: 0, py: 0, back: false, pts: new Map(), fly: {}, redraw });
    const z = k => { this.back = false; this.goal = Math.max(0.5, Math.min(6, this.goal * k)); redraw(); }; this.zoomBy = z;
    el.addEventListener("wheel", e => { e.preventDefault(); z(Math.exp(-e.deltaY * 0.0014)); }, { passive: false });
    el.addEventListener("pointerdown", e => { this.back = false; this.pts.set(e.pointerId, [e.clientX, e.clientY]); try { el.setPointerCapture(e.pointerId); } catch (_) { /* already released */ } });
    el.addEventListener("pointermove", e => {
      const o = this.pts.get(e.pointerId); if (!o) return; const dx = e.clientX - o[0], dy = e.clientY - o[1];
      if (this.pts.size === 1) { this.yaw -= dx * 0.008; if (vertical) this.tilt += dy * 0.006; }
      else { const q = [...this.pts].find(([k]) => k !== e.pointerId)[1], a = Math.hypot(o[0] - q[0], o[1] - q[1]), b = Math.hypot(e.clientX - q[0], e.clientY - q[1]); if (a > 10) this.zoom = this.goal = Math.max(0.5, Math.min(6, this.zoom * b / a)); const m = this.cam, k = m.dist / m.f / 2, c = Math.cos(m.yaw), n = Math.sin(m.yaw); this.px -= (dx * c + dy * n) * k; this.py -= (dy * c - dx * n) * k; }
      this.pts.set(e.pointerId, [e.clientX, e.clientY]); redraw();
    });
    for (const n of ["pointerup", "pointercancel"]) el.addEventListener(n, e => this.pts.delete(e.pointerId));
  }
  get idle() { return !this.pts.size && this.zoom < 1.3; }
  home() { this.back = true; this.goal = 1; this.redraw(); }
  apply(scene, v, dt) {
    if (this.back) { const e = dt ? Math.min(1, dt * 5) : 1; this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)); for (const k of ["yaw", "tilt", "px", "py"]) this[k] -= this[k] * e; if (Math.abs(this.yaw) < 0.01 && Math.abs(this.zoom - 1) < 0.01) this.back = false; }
    this.zoom += (this.goal - this.zoom) * (dt ? Math.min(1, dt * 8) : 1); const p = Math.max(0.1, Math.min(1.565, v.pitch + this.tilt)); this.tilt = p - v.pitch; this.cam = scene.cam;
    Object.assign(scene.cam, { z: 0 }, v, { pitch: p, yaw: v.yaw + this.yaw, dist: v.dist / this.zoom, x: v.x + this.px, y: v.y + this.py });
  }
  advance(path, wallAt, dt, speed, u, h = 1) {
    const o = this.fly, n = path.length; if (o.path !== path) { let b = 0, m = 1e18; if (o.x != null) path.forEach((p, i) => { const d = (p[0] - o.x) ** 2 + (p[1] - o.y) ** 2; if (d < m) { m = d; b = i; } }); o.path = path; o.l = b; }
    o.l = (o.l + dt * speed / 12) % n; const p = path[Math.floor(o.l)], q = path[(Math.floor(o.l) + 5) % n], w = wallAt(p), z = Math.max(60, w[3] * TALL * h) * u;
    if (o.x == null) Object.assign(o, { x: p[0], y: p[1], th: Math.atan2(q[1] - p[1], q[0] - p[0]), rx: w[0], ry: w[1], rz: z });
    const e = Math.min(1, dt * 2.6), g = Math.min(1, dt * 1.8), d = Math.atan2(q[1] - o.y, q[0] - o.x) - o.th; o.x += (q[0] - o.x) * e; o.y += (q[1] - o.y) * e; o.th += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 2.4); o.rx += (w[0] - o.rx) * g; o.ry += (w[1] - o.ry) * g; o.rz += (z - o.rz) * g; return p;
  }
  chase(v, z, t, u) {
    const o = this.fly; if (o.x == null || z < 0.001) return v; const want = -Math.PI / 2 - o.th; if (this.cy == null) this.cy = want; const d = want - this.cy; this.cy += Math.atan2(Math.sin(d), Math.cos(d)) * 0.06; const a = this.cy - v.yaw;
    return { ...v, x: mix(v.x, mix(o.x, o.rx, 0.55), z), y: mix(v.y, mix(o.y, o.ry, 0.55), z), z: o.rz * 0.5 * z, yaw: v.yaw + Math.atan2(Math.sin(a), Math.cos(a)) * z, pitch: mix(v.pitch, 0.34 + Math.sin(t * 0.5) * 0.08, z), dist: mix(v.dist, (430 + Math.sin(t * 0.37) * 60) * u, z), top: mix(v.top, 0, z) };
  }
}
