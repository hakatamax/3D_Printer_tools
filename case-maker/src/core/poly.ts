// 2D 図形（mm）。内部では Clipper2 の整数座標（1µm 単位）で計算する。
import { Clipper, Clipper64, ClipType, FillRule, JoinType, EndType, Paths64, Path64 } from 'clipper2-js';

export type P2 = [number, number];
export type Ring = P2[];
export type Region = Ring[];

const S = 1000;

function toC(r: Region): Paths64 {
  const ps = new Paths64();
  for (const ring of r) {
    if (ring.length < 3) continue;
    const p = new Path64();
    for (const [x, y] of ring) p.push({ x: Math.round(x * S), y: Math.round(y * S) });
    ps.push(p);
  }
  return ps;
}
function fromC(ps: Paths64): Region {
  const r: Region = [];
  for (const p of ps) if (p.length >= 3) r.push(p.map(q => [q.x / S, q.y / S] as P2));
  return r;
}

export const segs = (r: number) => Math.max(16, Math.min(96, Math.ceil((2 * Math.PI * r) / 0.6)));

export function circle(cx: number, cy: number, r: number, n = 0): Region {
  if (n <= 0) n = segs(r);
  const p: Ring = [];
  for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return [p];
}
export function rect(x0: number, y0: number, x1: number, y1: number): Region {
  if (x1 < x0) [x0, x1] = [x1, x0];
  if (y1 < y0) [y0, y1] = [y1, y0];
  return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
}
export function roundRect(cx: number, cy: number, w: number, h: number, r: number): Region {
  r = Math.max(0, Math.min(r, Math.min(w, h) / 2 - 1e-4));
  if (r < 0.05) return rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
  const q = Math.max(4, Math.floor(segs(r) / 4));
  const p: Ring = [];
  const arc = (ox: number, oy: number, a0: number) => { for (let i = 0; i <= q; i++) { const a = a0 + (Math.PI / 2) * i / q; p.push([ox + r * Math.cos(a), oy + r * Math.sin(a)]); } };
  const hx = w / 2 - r, hy = h / 2 - r;
  arc(cx + hx, cy - hy, -Math.PI / 2); arc(cx + hx, cy + hy, 0); arc(cx - hx, cy + hy, Math.PI / 2); arc(cx - hx, cy - hy, Math.PI);
  return clean([p]);
}
export function ellipse(cx: number, cy: number, w: number, h: number): Region {
  const n = segs(Math.max(w, h) / 2); const p: Ring = [];
  for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; p.push([cx + (w / 2) * Math.cos(a), cy + (h / 2) * Math.sin(a)]); }
  return [p];
}
export function polygon(cx: number, cy: number, r: number, n: number, rotDeg = 0): Region {
  const p: Ring = [];
  for (let i = 0; i < n; i++) { const a = (rotDeg * Math.PI) / 180 + (2 * Math.PI * i) / n; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return [p];
}
export function shape(kind: string, cx: number, cy: number, w: number, h: number, r = 0): Region {
  switch (kind) {
    case 'round': return Math.abs(w - h) < 1e-6 ? circle(cx, cy, w / 2) : ellipse(cx, cy, w, h);
    case 'pill': return roundRect(cx, cy, w, h, Math.min(w, h) / 2);
    case 'roundrect': return roundRect(cx, cy, w, h, r > 0 ? r : Math.min(1, Math.min(w, h) / 2));
    default: return rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
  }
}

export function union(...a: (Region | null | undefined)[]): Region {
  const all: Region = [];
  for (const r of a) if (r) all.push(...r);
  if (!all.length) return [];
  return fromC(Clipper.Union(toC(all), undefined, FillRule.NonZero));
}
export function diff(a: Region, b: Region): Region {
  if (!a.length) return [];
  if (!b.length) return union(a);
  return fromC(Clipper.Difference(toC(a), toC(b), FillRule.NonZero));
}
export function intersect(a: Region, b: Region): Region {
  if (!a.length || !b.length) return [];
  return fromC(Clipper.Intersect(toC(a), toC(b), FillRule.NonZero));
}
export function offset(a: Region, d: number): Region {
  if (!a.length) return [];
  if (Math.abs(d) < 1e-9) return clean(a);
  return clean(fromC(Clipper.InflatePaths(toC(a), d * S, JoinType.Round, EndType.Polygon, 2)));
}
export function clean(a: Region): Region {
  const u = Clipper.Union(toC(a), undefined, FillRule.NonZero);
  const s = Clipper.simplifyPaths(u, 2, true);
  return fromC(s).filter(r => Math.abs(ringArea(r)) > 1e-4);
}
export function simplify(a: Region, tol: number): Region { return fromC(Clipper.simplifyPaths(toC(a), tol * S, true)); }

export const translate = (a: Region, dx: number, dy: number): Region => a.map(r => r.map(([x, y]) => [x + dx, y + dy] as P2));
export function rotate(a: Region, deg: number, cx = 0, cy = 0): Region {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return a.map(r => r.map(([x0, y0]) => { const x = x0 - cx, y = y0 - cy; return [cx + x * c - y * s, cy + x * s + y * c] as P2; }));
}
export const mirrorX = (a: Region, cx = 0): Region => clean(a.map(r => r.map(([x, y]) => [2 * cx - x, y] as P2).reverse()));
export const scale = (a: Region, s: number): Region => a.map(r => r.map(([x, y]) => [x * s, y * s] as P2));

export interface Bounds { left: number; top: number; right: number; bottom: number } // top = minY, bottom = maxY
export function bounds(a: Region): Bounds {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const ring of a) for (const [x, y] of ring) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  if (l === Infinity) return { left: 0, top: 0, right: 0, bottom: 0 };
  return { left: l, top: t, right: r, bottom: b };
}
export function ringArea(r: Ring): number {
  let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2;
}
export const area = (a: Region) => a.reduce((s, r) => s + ringArea(r), 0);
export const fromPoints = (pts: P2[]): Region => (pts.length < 3 ? [] : clean([pts]));

/** 外周と穴の組（三角形分割用）。clipper2-js の PolyTree は不安定なので自前で組む */
export function groups(a: Region): { outer: Ring; holes: Ring[] }[] {
  const rings = union(a).filter(r => Math.abs(ringArea(r)) > 1e-9);
  if (!rings.length) return [];
  const big = rings.reduce((m, r) => (Math.abs(ringArea(r)) > Math.abs(ringArea(m)) ? r : m));
  const sgn = Math.sign(ringArea(big));
  const outers = rings.filter(r => Math.sign(ringArea(r)) === sgn).map(r => ({ outer: r, holes: [] as Ring[], a: Math.abs(ringArea(r)) }));
  for (const h of rings.filter(r => Math.sign(ringArea(r)) !== sgn)) {
    let best: (typeof outers)[0] | null = null;
    for (const o of outers) if (o.a > Math.abs(ringArea(h)) && ringInside(h, o.outer) && (!best || o.a < best.a)) best = o;
    if (best) best.holes.push(h);
  }
  return outers.map(o => ({ outer: o.outer, holes: o.holes }));
}
function pointIn(x: number, y: number, r: Ring): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function ringInside(h: Ring, o: Ring): boolean {
  // 穴の辺の中点を何点か試す（頂点は外周上に乗ることがある）
  let inn = 0, out = 0;
  for (let i = 0; i < h.length && inn + out < 5; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    if (pointIn((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, o)) inn++; else out++;
  }
  return inn > out;
}
