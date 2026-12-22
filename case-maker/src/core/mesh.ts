import earcut from 'earcut';
import { Region, groups, ringArea } from './poly';

export type V3 = [number, number, number];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** 点(u,v,n) = O + uU + vV + nN */
export class Frame {
  constructor(public O: V3, public U: V3, public V: V3, public N: V3) {}
  at(u: number, v: number, n: number): V3 {
    return [this.O[0] + this.U[0] * u + this.V[0] * v + this.N[0] * n, this.O[1] + this.U[1] * u + this.V[1] * v + this.N[1] * n, this.O[2] + this.U[2] * u + this.V[2] * v + this.N[2] * n];
  }
  static xy(z = 0) { return new Frame([0, 0, z], [1, 0, 0], [0, 1, 0], [0, 0, 1]); }
}

export class Mesh {
  v: number[] = [];  // x,y,z...
  t: number[] = [];  // i,j,k...
  private idx = new Map<string, number>();
  get triCount() { return this.t.length / 3; }
  get vertCount() { return this.v.length / 3; }
  vert(i: number): V3 { return [this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2]]; }

  private addV(p: V3): number {
    const k = Math.round(p[0] * 1e5) + ',' + Math.round(p[1] * 1e5) + ',' + Math.round(p[2] * 1e5);
    let i = this.idx.get(k);
    if (i === undefined) { i = this.v.length / 3; this.v.push(p[0], p[1], p[2]); this.idx.set(k, i); }
    return i;
  }
  tri(a: V3, b: V3, c: V3, dir: V3) {
    const n = cross(sub(b, a), sub(c, a));
    if (len(n) < 1e-12) return;
    if (dot(n, dir) < 0) [b, c] = [c, b];
    const ia = this.addV(a), ib = this.addV(b), ic = this.addV(c);
    if (ia === ib || ib === ic || ia === ic) return;
    this.t.push(ia, ib, ic);
  }
  quad(a: V3, b: V3, c: V3, d: V3, dir: V3) { this.tri(a, b, c, dir); this.tri(a, c, d, dir); }
  append(m: Mesh) {
    const map: number[] = [];
    for (let i = 0; i < m.vertCount; i++) map[i] = this.addV(m.vert(i));
    for (let i = 0; i < m.t.length; i += 3) {
      const a = map[m.t[i]], b = map[m.t[i + 1]], c = map[m.t[i + 2]];
      if (a === b || b === c || a === c) continue;
      this.t.push(a, b, c);
    }
  }
  transformed(f: (p: V3) => V3, flip = false): Mesh {
    const r = new Mesh();
    for (let i = 0; i < this.t.length; i += 3) {
      const a = f(this.vert(this.t[i])); let b = f(this.vert(this.t[i + 1])); let c = f(this.vert(this.t[i + 2]));
      if (flip) [b, c] = [c, b];
      r.tri(a, b, c, cross(sub(b, a), sub(c, a)));
    }
    return r;
  }
  translated(dx: number, dy: number, dz: number) { return this.transformed(p => [p[0] + dx, p[1] + dy, p[2] + dz]); }
  bounds(): { min: V3; max: V3 } {
    const mn: V3 = [Infinity, Infinity, Infinity], mx: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.v.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], this.v[i + k]); mx[k] = Math.max(mx[k], this.v[i + k]); }
    if (mn[0] === Infinity) return { min: [0, 0, 0], max: [0, 0, 0] };
    return { min: mn, max: mx };
  }
  static bounds(ms: Mesh[]) {
    const l = ms.filter(m => m.vertCount > 0).map(m => m.bounds());
    if (!l.length) return { min: [0, 0, 0] as V3, max: [0, 0, 0] as V3 };
    return { min: [0, 1, 2].map(k => Math.min(...l.map(b => b.min[k]))) as V3, max: [0, 1, 2].map(k => Math.max(...l.map(b => b.max[k]))) as V3 };
  }

  /** 2D 領域を frame の N 方向に n0〜n1 押し出した閉じた立体 */
  prism(region: Region, f: Frame, n0: number, n1: number) {
    if (!region.length || n1 - n0 < 1e-6) return;
    const top = f.N, bot = mul(f.N, -1);
    const gs = groups(region).map(g => ({ outer: dropCollinear(g.outer), holes: g.holes.map(dropCollinear).filter(h => h.length >= 3) })).filter(g => g.outer.length >= 3);
    for (const g of gs) {
      const pts: number[] = []; const holes: number[] = [];
      const xy: [number, number][] = [];
      for (const p of g.outer) { pts.push(p[0] * CA - p[1] * SA, p[0] * SA + p[1] * CA); xy.push(p); }
      for (const h of g.holes) { holes.push(xy.length); for (const p of h) { pts.push(p[0] * CA - p[1] * SA, p[0] * SA + p[1] * CA); xy.push(p); } }
      const tris = earcut(pts, holes.length ? holes : undefined, 2);
      const list: number[][] = [];
      for (let i = 0; i < tris.length; i += 3) list.push([tris[i], tris[i + 1], tris[i + 2]]);
      insertUnused(xy, list);
      fixDegenerate(xy, list);
      fixTJunctions(xy, list, [g.outer.length, ...g.holes.map(h => h.length)]);
      for (const [a, b, c] of list) {
        this.tri(f.at(xy[a][0], xy[a][1], n1), f.at(xy[b][0], xy[b][1], n1), f.at(xy[c][0], xy[c][1], n1), top);
        this.tri(f.at(xy[a][0], xy[a][1], n0), f.at(xy[b][0], xy[b][1], n0), f.at(xy[c][0], xy[c][1], n0), bot);
      }
      // 側面: 外周は反時計回り、穴は時計回りにそろえて「進行方向の右」が外
      const rings = [ringArea(g.outer) > 0 ? g.outer : [...g.outer].reverse(), ...g.holes.map(h => (ringArea(h) < 0 ? h : [...h].reverse()))];
      for (const r of rings)
        for (let i = 0; i < r.length; i++) {
          const q0 = r[i], q1 = r[(i + 1) % r.length];
          const ex = q1[0] - q0[0], ey = q1[1] - q0[1];
          const out = add(mul(f.U, ey), mul(f.V, -ex));
          this.quad(f.at(q0[0], q0[1], n0), f.at(q1[0], q1[1], n0), f.at(q1[0], q1[1], n1), f.at(q0[0], q0[1], n1), out);
        }
    }
  }

  /** 板（0〜thick）から、指定の厚み範囲だけ領域を削った立体（層ごと） */
  cutPrism(base: Region, f: Frame, thick: number, cuts: { r: Region; n0: number; n1: number }[], diffFn: (a: Region, b: Region) => Region, unionFn: (...a: Region[]) => Region) {
    const cl = cuts.filter(c => c.r.length && c.n1 > c.n0);
    const br = new Set<number>([0, thick]);
    for (const c of cl) { br.add(Math.min(thick, Math.max(0, c.n0))); br.add(Math.min(thick, Math.max(0, c.n1))); }
    const ns = [...br].sort((a, b) => a - b);
    for (let i = 0; i + 1 < ns.length; i++) {
      const a = ns[i], b = ns[i + 1];
      if (b - a < 1e-5) continue;
      const mid = (a + b) / 2;
      const act = cl.filter(c => c.n0 <= mid && c.n1 >= mid).map(c => c.r);
      const reg = act.length ? diffFn(base, unionFn(...act)) : base;
      this.prism(reg, f, a, b);
    }
  }
}

// earcut は穴を横方向の線でつなぐので、水平な辺と一直線に並ばないよう少し回した座標で分割する
const CA = Math.cos(0.3719), SA = Math.sin(0.3719);

/** 三角形の外周の辺が輪の辺と一致しないとき（途中に頂点が乗っている）、その頂点で三角形を分ける */
function fixTJunctions(v: [number, number][], tris: number[][], ringLens: number[]) {
  const ringEdge = new Set<string>();
  let base = 0;
  for (const n of ringLens) { for (let i = 0; i < n; i++) { const a = base + i, b = base + ((i + 1) % n); ringEdge.add(a < b ? a + ',' + b : b + ',' + a); } base += n; }
  for (let guard = 0; guard < 2000; guard++) {
    const dir = new Map<string, number>();
    tris.forEach((t, ti) => { for (let e = 0; e < 3; e++) dir.set(t[e] + '>' + t[(e + 1) % 3], ti); });
    let fixed = false;
    outer: for (let ti = 0; ti < tris.length; ti++) {
      const t = tris[ti];
      for (let e = 0; e < 3; e++) {
        const a = t[e], b = t[(e + 1) % 3], c = t[(e + 2) % 3];
        if (dir.has(b + '>' + a) || ringEdge.has(a < b ? a + ',' + b : b + ',' + a)) continue;
        const [ax, ay] = v[a], [bx, by] = v[b]; const L2 = (bx - ax) ** 2 + (by - ay) ** 2; if (!L2) continue;
        let best = -1, bu = 2;
        for (let i = 0; i < v.length; i++) {
          if (i === a || i === b) continue;
          const u = ((v[i][0] - ax) * (bx - ax) + (v[i][1] - ay) * (by - ay)) / L2;
          if (u <= 1e-6 || u >= 1 - 1e-6) continue;
          const d = Math.abs((bx - ax) * (v[i][1] - ay) - (by - ay) * (v[i][0] - ax)) / Math.sqrt(L2);
          if (d < 2e-3 && u < bu) { bu = u; best = i; }
        }
        if (best < 0) continue;
        tris[ti] = [a, best, c]; tris.push([best, b, c]); fixed = true; break outer;
      }
    }
    if (!fixed) return;
  }
}

/** earcut が飛ばした（一直線上の）頂点を、その頂点が乗っている辺を分割して戻す。側面と継ぎ目を合わせるため */
function insertUnused(v: [number, number][], tris: number[][]) {
  const used = new Uint8Array(v.length);
  for (const t of tris) for (const i of t) used[i] = 1;
  for (let i = 0; i < v.length; i++) {
    if (used[i]) continue;
    const [px, py] = v[i];
    for (let ti = 0; ti < tris.length; ti++) {
      const t = tris[ti]; let done = false;
      for (let e = 0; e < 3; e++) {
        const a = t[e], b = t[(e + 1) % 3], c = t[(e + 2) % 3];
        const [ax, ay] = v[a], [bx, by] = v[b];
        const L2 = (bx - ax) ** 2 + (by - ay) ** 2; if (L2 === 0) continue;
        const u = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L2;
        if (u <= 1e-6 || u >= 1 - 1e-6) continue;
        const d = Math.abs((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / Math.sqrt(L2);
        if (d > 2e-3) continue;
        tris[ti] = [a, i, c]; tris.push([i, b, c]); done = true; break;
      }
      if (done) { ti = -1; /* 同じ頂点が別の三角形の辺にも乗っている（隣）ので続けて探す */ }
      if (done) break;
    }
  }
}

/** ほぼ一直線上の頂点を取り除く（細い三角形と T 字の継ぎ目を防ぐ） */
function dropCollinear(r: [number, number][]): [number, number][] {
  let pts = r.slice();
  for (let changed = true; changed && pts.length > 3; ) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const dist = L > 0 ? Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / L : 0;
      const dup = Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4;
      if (dup || dist < 2e-3) { pts.splice(i, 1); i--; changed = true; }
    }
  }
  return pts;
}

/** 面積ゼロの三角形を、隣の三角形を分割して取り除く */
function fixDegenerate(v: [number, number][], tris: number[][]) {
  const ar = (t: number[]) => (v[t[1]][0] - v[t[0]][0]) * (v[t[2]][1] - v[t[0]][1]) - (v[t[2]][0] - v[t[0]][0]) * (v[t[1]][1] - v[t[0]][1]);
  const d2 = (a: number, b: number) => (v[a][0] - v[b][0]) ** 2 + (v[a][1] - v[b][1]) ** 2;
  for (let guard = 0; guard < 10000; guard++) {
    let di = -1;
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i]; const l = Math.max(d2(t[0], t[1]), d2(t[1], t[2]), d2(t[2], t[0]));
      if (l === 0 || Math.abs(ar(t)) <= 1e-9 * l) { di = i; break; }
    }
    if (di < 0) return;
    const d = tris[di];
    let k = 0, best = -1;
    for (let e = 0; e < 3; e++) { const l = d2(d[e], d[(e + 1) % 3]); if (l > best) { best = l; k = e; } }
    const A = d[k], B = d[(k + 1) % 3], C = d[(k + 2) % 3];
    tris.splice(di, 1);
    if (best === 0 || A === C || B === C) continue;
    outer: for (let i = 0; i < tris.length; i++) {
      const t = tris[i];
      for (let e = 0; e < 3; e++)
        if (t[e] === B && t[(e + 1) % 3] === A) { const D = t[(e + 2) % 3]; tris[i] = [B, C, D]; tris.push([C, A, D]); break outer; }
    }
  }
}
