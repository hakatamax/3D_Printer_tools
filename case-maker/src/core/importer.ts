import { unzipSync, strFromU8 } from 'fflate';
import { Mesh, cross, sub, V3 } from './mesh';
import * as G from './poly';
import { PartDef } from './model';
import { maskToRegion } from './mask';

export function loadMesh(name: string, data: Uint8Array): Mesh {
  return name.toLowerCase().endsWith('.3mf') ? load3mf(data) : loadStl(data);
}

export function loadStl(data: Uint8Array): Mesh {
  const m = new Mesh();
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let ascii = data.length > 5 && strFromU8(data.subarray(0, 5)).toLowerCase() === 'solid';
  if (ascii && data.length >= 84 && 84 + 50 * dv.getUint32(80, true) === data.length) ascii = false;
  const add = (a: V3, b: V3, c: V3) => m.tri(a, b, c, cross(sub(b, a), sub(c, a)));
  if (ascii) {
    const vs: V3[] = [];
    for (const line of strFromU8(data).split('\n')) {
      const t = line.trim(); if (!/^vertex/i.test(t)) continue;
      const p = t.split(/\s+/); vs.push([+p[1], +p[2], +p[3]]);
      if (vs.length === 3) { add(vs[0], vs[1], vs[2]); vs.length = 0; }
    }
  } else {
    const n = dv.getUint32(80, true);
    for (let i = 0; i < n && 84 + i * 50 + 50 <= data.length; i++) {
      const o = 84 + i * 50 + 12;
      const P = (k: number): V3 => [dv.getFloat32(o + k * 12, true), dv.getFloat32(o + k * 12 + 4, true), dv.getFloat32(o + k * 12 + 8, true)];
      add(P(0), P(1), P(2));
    }
  }
  return m;
}

const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseT = (s: string | null) => { const p = (s || '').trim().split(/\s+/).map(Number); return p.length === 12 && p.every(isFinite) ? p : ID; };
const apply = (t: number[], p: V3): V3 => [p[0] * t[0] + p[1] * t[3] + p[2] * t[6] + t[9], p[0] * t[1] + p[1] * t[4] + p[2] * t[7] + t[10], p[0] * t[2] + p[1] * t[5] + p[2] * t[8] + t[11]];
function mulT(parent: number[], child: number[]) {
  const r = new Array(12).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = child[i * 3] * parent[j] + child[i * 3 + 1] * parent[3 + j] + child[i * 3 + 2] * parent[6 + j];
  for (let j = 0; j < 3; j++) r[9 + j] = child[9] * parent[j] + child[10] * parent[3 + j] + child[11] * parent[6 + j] + parent[9 + j];
  return r;
}

export function load3mf(data: Uint8Array): Mesh {
  const m = new Mesh();
  const files = unzipSync(data);
  const docs = new Map<string, Document>();
  for (const [k, v] of Object.entries(files)) if (k.toLowerCase().endsWith('.model')) docs.set('/' + k.replace(/^\//, ''), new DOMParser().parseFromString(strFromU8(v), 'application/xml'));
  const main = [...docs.keys()].find(k => k.toLowerCase() === '/3d/3dmodel.model') || [...docs.keys()][0];
  if (!main) throw new Error('3MF の中にモデルがありません');
  const find = (file: string, id: string) => { const d = docs.get(file); if (!d) return null; return [...d.getElementsByTagNameNS('*', 'object')].find(o => o.getAttribute('id') === id) || null; };
  const addObj = (file: string, id: string, tf: number[], depth: number) => {
    if (depth > 8) return;
    const o = find(file, id); if (!o) return;
    const mesh = [...o.children].find(e => e.localName === 'mesh');
    if (mesh) {
      const verts = [...mesh.getElementsByTagNameNS('*', 'vertex')].map(v => apply(tf, [+v.getAttribute('x')!, +v.getAttribute('y')!, +v.getAttribute('z')!]));
      for (const t of mesh.getElementsByTagNameNS('*', 'triangle')) {
        const a = verts[+t.getAttribute('v1')!], b = verts[+t.getAttribute('v2')!], c = verts[+t.getAttribute('v3')!];
        m.tri(a, b, c, cross(sub(b, a), sub(c, a)));
      }
    }
    for (const c of o.getElementsByTagNameNS('*', 'component')) {
      const path = [...c.attributes].find(a => a.localName === 'path')?.value || file;
      addObj(path, c.getAttribute('objectid')!, mulT(tf, parseT(c.getAttribute('transform'))), depth + 1);
    }
  };
  for (const it of docs.get(main)!.getElementsByTagNameNS('*', 'item')) addObj(main, it.getAttribute('objectid')!, parseT(it.getAttribute('transform')), 0);
  return m;
}

/** 真上から見た外形（中心が原点）と高さ。三角形を上から塗りつぶした画像から輪郭を取る（大量の三角形の合成より確実） */
export function topOutline(m: Mesh): { outline: G.Region; w: number; d: number; h: number } {
  const b = m.bounds();
  const span = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], 1);
  const ppm = Math.max(2, Math.min(8, 1600 / span)); // 1mm あたりのピクセル
  const pad = 2, W = Math.ceil((b.max[0] - b.min[0]) * ppm) + pad * 2, H = Math.ceil((b.max[1] - b.min[1]) * ppm) + pad * 2;
  const mask = new Uint8Array(W * H);
  const X = (x: number) => (x - b.min[0]) * ppm + pad, Y = (y: number) => (y - b.min[1]) * ppm + pad;
  for (let i = 0; i < m.t.length; i += 3) {
    const a = m.vert(m.t[i]), c1 = m.vert(m.t[i + 1]), c2 = m.vert(m.t[i + 2]);
    const ax = X(a[0]), ay = Y(a[1]), bx = X(c1[0]), by = Y(c1[1]), cx = X(c2[0]), cy = Y(c2[1]);
    const ar = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(ar) < 1e-9) continue;
    const s = ar > 0 ? 1 : -1;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const e0 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * s, e1 = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * s, e2 = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * s;
      if (e0 >= -1e-9 && e1 >= -1e-9 && e2 >= -1e-9) mask[y * W + x] = 1;
    }
  }
  let o = maskToRegion(mask, W, H, ppm, false, 0.5 / ppm);
  o = G.clean(G.groups(o).map(g => g.outer));
  const ob = G.bounds(o);
  o = G.translate(o, -(ob.left + ob.right) / 2, -(ob.top + ob.bottom) / 2);
  return { outline: o, w: ob.right - ob.left, d: ob.bottom - ob.top, h: b.max[2] - b.min[2] };
}

export function toPart(name: string, data: Uint8Array): PartDef {
  const m = loadMesh(name, data);
  if (!m.triCount) throw new Error('三角形が見つかりませんでした');
  const { outline, w, d, h } = topOutline(m);
  const big = [...outline].sort((a, b) => Math.abs(G.ringArea(b)) - Math.abs(G.ringArea(a)))[0];
  return {
    Id: '', Name: name.replace(/\.[^.]+$/, ''), Category: '取り込み', W: +w.toFixed(2), D: +d.toFixed(2), Thick: 0, CornerR: 0, TopHeight: +h.toFixed(1), BottomHeight: 0,
    Screw: 'M2.5', Color: '#8A8F99', Note: 'STL/3MF から取り込んだ外形', Holes: [], Connectors: [],
    Outline: big ? big.map(([x, y]) => ({ X: +(x + w / 2).toFixed(3), Y: +(y + d / 2).toFixed(3) })) : [],
  };
}
