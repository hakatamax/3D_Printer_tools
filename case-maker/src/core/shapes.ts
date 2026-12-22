// 一般の形: 「足す／削る」形を重ねて作る。どの形も真上から見た輪郭を高さ方向に押し出したもの
// （球・円すいは薄い層を積み重ねる）なので、高さごとに 2D の図形演算をするだけで正確に合成できる。
import * as G from './poly';
import { Region } from './poly';
import { Mesh, Frame } from './mesh';
import { textRegion } from './text';
import type { BuildResult, BuiltPart } from './builder';

export type ShapeType = 'box' | 'cylinder' | 'sphere' | 'cone' | 'polygon' | 'star' | 'text' | 'outline' | 'gear' | 'tube';
export interface ShapeItem {
  Id: string; Name: string; Type: ShapeType; Op: 'add' | 'cut'; Color: number;
  X: number; Y: number; Z: number; W: number; D: number; H: number; Rot: number;
  R: number;          // 箱: 角の丸み / 円すい: 上の直径 / 筒: 内径
  Sides: number;      // 多角形・星の角の数 / 歯車の歯数
  Text?: string; Font?: string; Bold?: boolean;
  Points?: { X: number; Y: number }[]; // outline: 中心が原点の輪郭（mm）
  Template?: boolean; // テンプレートが作った形（パラメータを変えると作り直す）
}
export interface ModelDesign {
  Version: number; Kind: 'model'; Name: string; Items: ShapeItem[];
  Template?: { Key: string; Params: Record<string, any> } | null;
}

let seq = 1;
const nid = () => 's' + Date.now().toString(36) + (seq++).toString(36);
export function newShape(p: Partial<ShapeItem> & { Type: ShapeType }): ShapeItem {
  const def: Record<ShapeType, Partial<ShapeItem>> = {
    box: { Name: '箱', W: 30, D: 20, H: 10, R: 0 }, cylinder: { Name: '円柱', W: 20, D: 20, H: 10 }, sphere: { Name: '球', W: 20, D: 20, H: 20 },
    cone: { Name: '円すい', W: 20, D: 20, H: 15, R: 0 }, polygon: { Name: '多角形', W: 20, D: 20, H: 10, Sides: 6 }, star: { Name: '星', W: 30, D: 30, H: 5, Sides: 5 },
    text: { Name: '文字', W: 8, D: 8, H: 2, Text: 'ABC', Bold: true }, outline: { Name: '輪郭', W: 20, D: 20, H: 5 }, gear: { Name: '歯車', W: 1.5, D: 1.5, H: 6, Sides: 20, R: 5 },
    tube: { Name: '筒', W: 20, D: 20, H: 20, R: 16 },
  };
  return { Id: nid(), Name: '', Op: 'add', Color: 1, X: 0, Y: 0, Z: 0, W: 20, D: 20, H: 10, Rot: 0, R: 0, Sides: 6, ...def[p.Type], ...p } as ShapeItem;
}
export function newModel(name = '新しい形'): ModelDesign { return { Version: 1, Kind: 'model', Name: name, Items: [], Template: null }; }
export function modelFromJson(o: any): ModelDesign {
  const m = { ...newModel(), ...o, Kind: 'model' } as ModelDesign;
  m.Items = (m.Items || []).map((i: any) => newShape({ ...i, Id: i.Id || nid() }));
  return m;
}

const CURVED = (t: ShapeType) => t === 'sphere' || t === 'cone';
const LAYER = 0.3; // 球・円すいの層の厚さ（mm）

/** 形の真上から見た輪郭（形の中心が原点、回転前）。z は形の底からの高さ（球・円すい用） */
export function profile(s: ShapeItem, z = 0): Region {
  const w = Math.max(0.1, s.W), d = Math.max(0.1, s.D);
  switch (s.Type) {
    case 'box': return G.roundRect(0, 0, w, d, s.R);
    case 'cylinder': return G.ellipse(0, 0, w, d);
    case 'tube': { const k = Math.max(0, Math.min(0.98, s.R / w)); return G.diff(G.ellipse(0, 0, w, d), G.ellipse(0, 0, w * k, d * k)); }
    case 'sphere': {
      const t = Math.max(-1, Math.min(1, (z / Math.max(0.1, s.H)) * 2 - 1)), k = Math.sqrt(Math.max(0, 1 - t * t));
      return k * Math.min(w, d) < 0.2 ? [] : G.ellipse(0, 0, w * k, d * k);
    }
    case 'cone': {
      const f = Math.max(0, Math.min(1, z / Math.max(0.1, s.H))), top = Math.max(0, s.R), k = (1 - f) + f * (top / w);
      return k * Math.min(w, d) < 0.2 ? [] : G.ellipse(0, 0, w * k, d * k);
    }
    case 'polygon': return G.scale(G.polygon(0, 0, 0.5, Math.max(3, Math.round(s.Sides)), 90), 1).map(r => r.map(([x, y]) => [x * w, y * d] as G.P2));
    case 'star': {
      const n = Math.max(3, Math.round(s.Sides)), ring: G.Ring = [];
      for (let i = 0; i < n * 2; i++) { const a = Math.PI / 2 + (Math.PI * i) / n, r = i % 2 ? 0.5 * 0.45 : 0.5; ring.push([Math.cos(a) * r * w, Math.sin(a) * r * d]); }
      return G.clean([ring]);
    }
    case 'text': return textRegion(s.Text || '', Math.max(1, s.W), s.Font || '', s.Bold !== false);
    case 'outline': return s.Points && s.Points.length >= 3 ? G.fromPoints(s.Points.map(p => [p.X, p.Y])) : G.rect(-w / 2, -d / 2, w / 2, d / 2);
    case 'gear': return gearProfile(Math.max(0.3, s.W), Math.max(6, Math.round(s.Sides)));
  }
  return [];
}

/** 平歯車（インボリュート近似）。m: モジュール, n: 歯数。中心が原点 */
export function gearProfile(m: number, n: number): Region {
  const rp = (m * n) / 2, ra = rp + m, rf = Math.max(0.5, rp - 1.25 * m), rb = rp * Math.cos((20 * Math.PI) / 180);
  const inv = (a: number) => Math.tan(a) - a;
  const half = Math.PI / (2 * n) + inv(Math.acos(rb / rp)); // 基礎円での歯厚の半角
  const ring: G.Ring = [];
  const steps = 6;
  for (let i = 0; i < n; i++) {
    const c = (2 * Math.PI * i) / n;
    const side = (sgn: number) => {
      const pts: G.P2[] = [];
      for (let k = 0; k <= steps; k++) {
        const r = Math.max(rb, rf) + ((ra - Math.max(rb, rf)) * k) / steps;
        const a = r <= rb ? 0 : inv(Math.acos(rb / r));
        const th = c + sgn * (half - a);
        pts.push([r * Math.cos(th), r * Math.sin(th)]);
      }
      return pts;
    };
    const l = side(-1), r = side(1).reverse();
    if (rf < rb) ring.push([rf * Math.cos(c - half), rf * Math.sin(c - half)]);
    ring.push(...l, ...r);
    if (rf < rb) ring.push([rf * Math.cos(c + half), rf * Math.sin(c + half)]);
    const nextC = (2 * Math.PI * (i + 1)) / n;
    ring.push([rf * Math.cos((c + half + nextC - half) / 2 + 0), rf * Math.sin((c + half + nextC - half) / 2)]);
  }
  return G.clean([ring]);
}

/** 置いた位置での輪郭（回転・移動済み） */
export function placed(s: ShapeItem, z = 0): Region {
  let r = profile(s, z);
  if (Math.abs(s.Rot) > 1e-6) r = G.rotate(r, s.Rot);
  return G.translate(r, s.X, s.Y);
}

export interface ModelResult extends BuildResult { Model: true }

/** 形を合成して色ごとのメッシュにする */
export function buildModel(m: ModelDesign): ModelResult {
  const items = m.Items.filter(s => s.H > 0.01);
  const res: ModelResult = { Model: true, Parts: [], Warnings: [], OuterW: 0, OuterD: 0, BodyH: 0, LidH: 0, TotalH: 0, Holes: [], Boards: [] };
  if (!items.some(s => s.Op === 'add')) { res.Warnings.push('「足す」形がありません'); return res; }
  // 高さの区切り
  const br = new Set<number>();
  for (const s of items) {
    br.add(+s.Z.toFixed(4)); br.add(+(s.Z + s.H).toFixed(4));
    if (CURVED(s.Type)) { const n = Math.max(2, Math.ceil(s.H / LAYER)); for (let i = 1; i < n; i++) br.add(+(s.Z + (s.H * i) / n).toFixed(4)); }
  }
  const zs = [...br].sort((a, b) => a - b);
  const colors = [...new Set(items.filter(s => s.Op === 'add').map(s => s.Color))].sort();
  const meshes = new Map<number, Mesh>(colors.map(c => [c, new Mesh()]));
  const prev = new Map<number, { key: string; reg: Region; z0: number }>();
  const flush = (c: number, z1: number) => { const p = prev.get(c); if (p && p.reg.length) meshes.get(c)!.prism(p.reg, Frame.xy(), p.z0, z1); prev.delete(c); };
  const cache = new Map<string, Region>();
  const at = (s: ShapeItem, zLocal: number) => {
    if (!CURVED(s.Type)) { const k = s.Id; let r = cache.get(k); if (!r) { r = placed(s); cache.set(k, r); } return r; }
    return placed(s, zLocal);
  };
  for (let i = 0; i + 1 < zs.length; i++) {
    const a = zs[i], b = zs[i + 1]; if (b - a < 1e-4) continue;
    const mid = (a + b) / 2;
    const act = items.filter(s => s.Z <= mid && s.Z + s.H >= mid);
    // リストの順に: 足す形はその色に足して他の色からは除く（後の形が優先）、削る形はそれまでの全部から除く
    const regs = new Map<number, Region>();
    for (const s of act) {
      const r = at(s, mid - s.Z); if (!r.length) continue;
      if (s.Op === 'cut') { for (const [c, g] of regs) regs.set(c, g.length ? G.diff(g, r) : g); continue; }
      for (const [c, g] of regs) if (c !== s.Color && g.length) regs.set(c, G.diff(g, r));
      regs.set(s.Color, G.union(regs.get(s.Color) || [], r));
    }
    for (const c of colors) {
      const reg = regs.get(c) || [];
      const key = JSON.stringify(reg.map(r => r.map(p => [Math.round(p[0] * 1000), Math.round(p[1] * 1000)])));
      const p = prev.get(c);
      if (p && p.key === key) continue; // 同じ輪郭なら層をつなげる
      flush(c, a);
      prev.set(c, { key, reg, z0: a });
    }
  }
  for (const c of colors) flush(c, zs[zs.length - 1]);
  // 床（z=0）に置く・中心へ
  const all = [...meshes.values()].filter(x => x.triCount);
  if (!all.length) { res.Warnings.push('形が残りませんでした（削る形が大きすぎるかも）'); return res; }
  const bb = Mesh.bounds(all);
  if (bb.min[2] < -0.01) res.Warnings.push('床より下にはみ出した部分は、書き出すときに床に合わせて持ち上げます');
  for (const c of colors) {
    const mesh = meshes.get(c)!; if (!mesh.triCount) continue;
    const part: BuiltPart = { Name: colors.length > 1 ? `${m.Name}（色${c}）` : m.Name, Group: 'body', Color: c, Mesh: mesh, IsText: false };
    res.Parts.push(part);
  }
  res.OuterW = bb.max[0] - bb.min[0]; res.OuterD = bb.max[1] - bb.min[1]; res.BodyH = res.TotalH = bb.max[2] - bb.min[2];
  if (bb.min[2] > 0.01) res.Warnings.push('床から浮いています。書き出すときは床に合わせます');
  return res;
}
