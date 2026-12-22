import * as G from './poly';
import { Region } from './poly';
import { Mesh, Frame, V3 } from './mesh';
import { CaseDesign, HoleItem, TextItem, ContentItem, PartDef, getPart, makeHole, Pt } from './model';
import { textRegion } from './text';

export interface BuiltPart { Name: string; Group: 'body' | 'lid'; Color: number; Mesh: Mesh; IsText: boolean }
export interface BoardFootprint { Name: string; Color: string; Region: Region; Z0: number; Z1: number; TopHeight: number }
export interface BuildResult {
  Parts: BuiltPart[]; Warnings: string[]; OuterW: number; OuterD: number; BodyH: number; LidH: number; TotalH: number;
  Holes: HoleItem[]; Boards: BoardFootprint[];
}

export const Faces = ['front', 'back', 'left', 'right', 'bottom', 'lid'];
export const faceName = (f: string) => ({ front: '前', back: '後ろ', left: '左', right: '右', bottom: '底', lid: 'フタ' } as any)[f] || f;

export class Geometry {
  Outer: Region = []; Inner: Region = [];
  Wo = 0; Do = 0; Wi = 0; Di = 0; Ro = 0; Ri = 0; F = 0; Hs = 0; Hwall = 0; Gd = 0; Gh = 0; Rect = true; Lid = 'screw';
  constructor(public D: CaseDesign) {}
  faceSize(face: string): [number, number] {
    if (face === 'front' || face === 'back') return [this.Wo, this.Hwall];
    if (face === 'left' || face === 'right') return [this.Do, this.Hwall];
    return [this.Wo, this.Do];
  }
  faceFrame(face: string): Frame {
    const { Wo, Do } = this;
    switch (face) {
      case 'front': return new Frame([-Wo / 2, -Do / 2, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]);
      case 'back': return new Frame([Wo / 2, Do / 2, 0], [-1, 0, 0], [0, 0, 1], [0, -1, 0]);
      case 'right': return new Frame([Wo / 2, -Do / 2, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0]);
      case 'left': return new Frame([-Wo / 2, Do / 2, 0], [0, -1, 0], [0, 0, 1], [1, 0, 0]);
      default: return Frame.xy();
    }
  }
  worldToU(face: string, x: number, y: number) {
    switch (face) { case 'front': return x + this.Wo / 2; case 'back': return this.Wo / 2 - x; case 'right': return y + this.Do / 2; case 'left': return this.Do / 2 - y; default: return x + this.Wo / 2; }
  }
}

export function measure(d: CaseDesign): Geometry {
  const g = new Geometry(d);
  g.F = Math.max(0.6, d.Floor); g.Lid = d.LidType || 'screw';
  const wall = Math.max(0.8, d.Wall);
  g.Rect = d.Shape === 'rect' || !d.Shape;
  if (d.Shape === 'round') { g.Inner = G.ellipse(0, 0, d.InnerW, d.InnerD); g.Outer = G.ellipse(0, 0, d.InnerW + 2 * wall, d.InnerD + 2 * wall); }
  else if (d.Shape === 'hex') { g.Inner = G.clean(G.polygon(0, 0, d.InnerW / 2, 6, 0)); g.Outer = G.offset(g.Inner, wall); }
  else if (d.Shape === 'outline' && d.Outline.length >= 3) {
    g.Inner = G.fromPoints(d.Outline.map(p => [p.X, p.Y]));
    const b = G.bounds(g.Inner); g.Inner = G.translate(g.Inner, -(b.left + b.right) / 2, -(b.top + b.bottom) / 2);
    g.Outer = G.offset(g.Inner, wall);
  } else {
    g.Rect = true;
    const wo = d.InnerW + 2 * wall, dO = d.InnerD + 2 * wall;
    g.Ro = Math.max(0, Math.min(d.Corner, Math.min(wo, dO) / 2 - 0.5)); g.Ri = Math.max(0, g.Ro - wall);
    g.Outer = G.roundRect(0, 0, wo, dO, g.Ro); g.Inner = G.roundRect(0, 0, d.InnerW, d.InnerD, g.Ri);
  }
  const ob = G.bounds(g.Outer), ib = G.bounds(g.Inner);
  g.Wo = ob.right - ob.left; g.Do = ob.bottom - ob.top; g.Wi = ib.right - ib.left; g.Di = ib.bottom - ib.top;
  g.Hs = g.F + Math.max(1, d.InnerH);
  if (!g.Rect && (g.Lid === 'screw' || g.Lid === 'slide')) g.Lid = 'snap';
  g.Gd = Math.min(1.0, wall - 0.8); g.Gh = d.LidThick + 2 * d.Clearance;
  g.Hwall = g.Lid === 'slide' ? g.Hs + g.Gh + 1.2 : g.Hs;
  return g;
}

const screwSpec = (s: string) => s === 'M2' ? { od: 4.5, tap: 1.6, insert: 3.2, clear: 2.4, head: 4.2 } : s === 'M2.5' ? { od: 5.5, tap: 2.0, insert: 3.6, clear: 2.9, head: 5.0 } : { od: 6.5, tap: 2.5, insert: 4.0, clear: 3.4, head: 6.0 };

const partLocalToWorld = (r: Region, p: PartDef, c: ContentItem) => G.translate(G.rotate(G.translate(r, -p.W / 2, -p.D / 2), c.Rot), c.X, c.Y);
function ptLocalToWorld(x: number, y: number, p: PartDef, c: ContentItem): [number, number] {
  const a = (c.Rot * Math.PI) / 180, lx = x - p.W / 2, ly = y - p.D / 2;
  return [c.X + lx * Math.cos(a) - ly * Math.sin(a), c.Y + lx * Math.sin(a) + ly * Math.cos(a)];
}
export const partShape = (p: PartDef): Region => p.Outline.length >= 3 ? G.fromPoints(p.Outline.map(t => [t.X, t.Y])) : G.roundRect(p.W / 2, p.D / 2, p.W, p.D, p.CornerR);
function edgeToFace(edge: string, rot: number) {
  const [dx, dy] = edge === 'front' ? [0, -1] : edge === 'back' ? [0, 1] : edge === 'left' ? [-1, 0] : [1, 0];
  const a = (rot * Math.PI) / 180;
  const wx = Math.round(dx * Math.cos(a) - dy * Math.sin(a)), wy = Math.round(dx * Math.sin(a) + dy * Math.cos(a));
  return wx === 0 && wy === -1 ? 'front' : wx === 0 && wy === 1 ? 'back' : wx === -1 ? 'left' : 'right';
}

export function autoHoles(d: CaseDesign, g = measure(d)): HoleItem[] {
  const res: HoleItem[] = [];
  if (!g.Rect) return res;
  d.Contents.forEach((c, ci) => {
    const p = getPart(c.PartId); if (!p) return;
    p.Connectors.forEach((con, k) => {
      if (c.DisabledConnectors.includes(String(k))) return;
      const [lx, ly] = con.Edge === 'front' ? [con.Pos, 0] : con.Edge === 'back' ? [con.Pos, p.D] : con.Edge === 'left' ? [0, con.Pos] : [p.W, con.Pos];
      const [wx, wy] = ptLocalToWorld(lx, ly, p, c);
      const face = edgeToFace(con.Edge, c.Rot);
      const h = makeHole(con.Kind, face, g.worldToU(face, wx, wy), g.F + c.Standoff + p.Thick + con.Z);
      if (con.W > 0) h.W = con.W; if (con.H > 0) h.H = con.H;
      h.Label = `${con.Name}（${p.Name}）`; h.Auto = true; h.AutoKey = `${ci}:${k}`;
      res.push(h);
    });
  });
  // かんたん設定: 通気スリット（左右の壁）と配線用の穴（後ろ）
  const wallMid = g.F + (g.Hs - g.F) / 2;
  if (d.QuickVent) {
    for (const face of ['left', 'right']) {
      const h = makeHole('vent', face, g.Do / 2, wallMid);
      h.H = Math.max(4, Math.min(14, (g.Hs - g.F) * 0.55)); h.Count = Math.max(2, Math.min(12, Math.floor((g.Do - 2 * g.Ro - 8) / h.Pitch)));
      h.Label = '通気スリット（かんたん設定）'; h.Auto = true; h.AutoKey = 'q:vent'; res.push(h);
    }
  }
  if (d.QuickCable) {
    const h = makeHole('cable', 'back', g.Wo / 2, Math.min(g.Hs - 3.5, g.F + 4));
    h.W = h.H = 6; h.Label = '配線用の穴（かんたん設定）'; h.Auto = true; h.AutoKey = 'q:cable'; res.push(h);
  }
  return res;
}

export function fitToContents(d: CaseDesign, sideGap = 2, topGap = 2) {
  if (!d.Contents.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, hmax = 0;
  for (const c of d.Contents) {
    const p = getPart(c.PartId); if (!p) continue;
    let gl = sideGap, gr = sideGap, gf = sideGap, gb = sideGap;
    p.Connectors.forEach((con, i) => {
      if (c.DisabledConnectors.includes(String(i))) return;
      const v = Math.max(0.3, con.Overhang - 0.5);
      if (con.Edge === 'front') gf = Math.min(gf, v); else if (con.Edge === 'back') gb = Math.min(gb, v); else if (con.Edge === 'left') gl = Math.min(gl, v); else gr = Math.min(gr, v);
    });
    const b = G.bounds(partLocalToWorld(G.rect(-gl, -gf, p.W + gr, p.D + gb), p, c));
    x0 = Math.min(x0, b.left); x1 = Math.max(x1, b.right); y0 = Math.min(y0, b.top); y1 = Math.max(y1, b.bottom);
    hmax = Math.max(hmax, c.Standoff + p.Thick + p.TopHeight);
  }
  if (x0 === Infinity) return;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (const c of d.Contents) { c.X = +(c.X - cx).toFixed(2); c.Y = +(c.Y - cy).toFixed(2); }
  d.InnerW = +(x1 - x0).toFixed(1); d.InnerD = +(y1 - y0).toFixed(1); d.InnerH = +(hmax + topGap).toFixed(1);
  d.Shape = 'rect';
}
export const defaultStandoff = (p: PartDef) => p.Thick <= 0 ? 0 : Math.max(3, Math.ceil(p.BottomHeight + 1));

export function holeRegion(h: HoleItem, u: number, v: number): Region {
  let w = h.W, hh = h.H;
  const alongV = Math.abs((h.Rotation % 180) - 90) < 1;
  if (alongV) [w, hh] = [hh, w];
  const n = Math.max(1, h.Count | 0), list: Region[] = [];
  for (let i = 0; i < n; i++) { const off = (i - (n - 1) / 2) * h.Pitch; list.push(G.shape(h.Shape, alongV ? u : u + off, alongV ? v + off : v, w, hh)); }
  return G.union(...list);
}
export function textRegionAt(t: TextItem, u: number, v: number, mirror: boolean): Region {
  let r = textRegion(t.Text, t.Size, t.Font, t.Bold);
  if (Math.abs(t.Rotation) > 0.01) r = G.rotate(r, t.Rotation);
  if (mirror) r = G.mirrorX(r);
  return G.translate(r, u, v);
}

type Cut = { r: Region; n0: number; n1: number };
const cutPrism = (m: Mesh, base: Region, f: Frame, thick: number, cuts: Cut[]) => m.cutPrism(base, f, thick, cuts, G.diff, G.union);

export function build(d: CaseDesign): BuildResult {
  const res: BuildResult = { Parts: [], Warnings: [], OuterW: 0, OuterD: 0, BodyH: 0, LidH: 0, TotalH: 0, Holes: [], Boards: [] };
  const g = measure(d);
  res.OuterW = g.Wo; res.OuterD = g.Do; res.BodyH = g.Hwall;
  const c = Math.max(0, d.Clearance), wall = Math.max(0.8, d.Wall), F = g.F;
  const holes = [...d.Holes, ...autoHoles(d, g)];
  res.Holes = holes;
  if (!g.Rect && holes.some(h => ['front', 'back', 'left', 'right'].includes(h.Face))) res.Warnings.push('四角以外の形では側面の穴は作れません（底・フタの穴は使えます）');
  const body = new Mesh();
  const bodyTexts: [TextItem, Mesh][] = [];
  const cx = (t: TextItem, len: number) => t.U ?? len / 2, cy = (t: TextItem, h: number) => t.V ?? h / 2;

  // 床
  {
    const cuts: Cut[] = [];
    for (const h of holes.filter(h => h.Face === 'bottom')) cuts.push({ r: holeRegion(h, h.U - g.Wo / 2, h.V - g.Do / 2), n0: 0, n1: F });
    if (d.FeetRecess && F >= 1.4) for (const sx of [-1, 1]) for (const sy of [-1, 1]) cuts.push({ r: G.circle(sx * (g.Wo / 2 - 9), sy * (g.Do / 2 - 9), 5.2), n0: 0, n1: 0.8 });
    for (const t of d.Texts.filter(t => t.Face === 'bottom')) {
      const r = textRegionAt(t, cx(t, g.Wo) - g.Wo / 2, cy(t, g.Do) - g.Do / 2, true);
      const dep = Math.min(t.Depth, F - 0.4); const tm = new Mesh();
      if (t.Mode === 'emboss') tm.prism(r, Frame.xy(), -t.Depth, 0);
      else { cuts.push({ r, n0: 0, n1: dep }); if (t.Mode === 'inlay') tm.prism(G.intersect(r, g.Outer), Frame.xy(), 0, dep); }
      if (tm.triCount) bodyTexts.push([t, tm]);
    }
    if (d.MountTabs) {
      const tabs = [-1, 1].map(sx => G.diff(G.roundRect(sx * (g.Wo / 2 + 5), 0, 18, 16, 3), G.circle(sx * (g.Wo / 2 + 8.5), 0, 2.3)));
      const tm = new Mesh(); tm.prism(G.diff(G.union(...tabs), g.Inner), Frame.xy(), 0, Math.max(F, 3)); body.append(tm);
    }
    cutPrism(body, g.Outer, Frame.xy(), F, cuts);
  }

  // 壁
  const snapZ0 = g.Hs - d.LipHeight + 0.8, snapZ1 = snapZ0 + 1.4;
  const snap = g.Lid === 'snap' && d.LipHeight >= 2.5 && wall >= 1.2;
  if (g.Rect) {
    for (const face of ['front', 'back', 'left', 'right']) {
      const [len] = g.faceSize(face);
      const top = g.Lid === 'slide' && face === 'front' ? g.Hs : g.Hwall;
      const baseR = g.Ro > 1e-3 ? G.rect(g.Ro, 0, len - g.Ro, top) : G.rect(0, 0, len, top);
      const fr = g.faceFrame(face);
      const cuts: Cut[] = [];
      for (const h of holes.filter(h => h.Face === face)) cuts.push({ r: holeRegion(h, h.U, h.V), n0: 0, n1: wall });
      if (g.Lid === 'slide' && face !== 'front') cuts.push({ r: G.rect(-1, g.Hs, len + 1, g.Hs + g.Gh), n0: wall - g.Gd, n1: wall });
      if (snap) cuts.push({ r: G.rect(-1, snapZ0 - 0.2, len + 1, snapZ1), n0: wall - 0.5, n1: wall });
      for (const t of d.Texts.filter(t => t.Face === face)) {
        const r = textRegionAt(t, cx(t, len), cy(t, top), false);
        const dep = Math.min(t.Depth, wall - 0.6); const tm = new Mesh();
        if (t.Mode === 'emboss') tm.prism(r, fr, -t.Depth, 0);
        else { cuts.push({ r, n0: 0, n1: dep }); if (t.Mode === 'inlay') tm.prism(G.intersect(r, baseR), fr, 0, dep); }
        if (tm.triCount) bodyTexts.push([t, tm]);
      }
      cutPrism(body, baseR, fr, wall, cuts);
    }
    if (g.Ro > 1e-3) {
      const ring = G.diff(g.Outer, g.Inner);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const box = G.rect(sx * g.Wo / 2 * 1.01, sy * g.Do / 2 * 1.01, sx * (g.Wo / 2 - g.Ro), sy * (g.Do / 2 - g.Ro));
        const reg = G.intersect(ring, box);
        const cuts: Cut[] = [];
        if (g.Lid === 'slide') {
          if (sy < 0) cuts.push({ r: G.offset(reg, 0.5), n0: g.Hs, n1: g.Hwall + 1 });
          else cuts.push({ r: G.intersect(G.diff(G.offset(g.Inner, g.Gd), g.Inner), box), n0: g.Hs, n1: g.Hs + g.Gh });
        }
        if (snap) cuts.push({ r: G.intersect(G.diff(G.offset(g.Inner, 0.5), g.Inner), box), n0: snapZ0 - 0.2, n1: snapZ1 });
        cutPrism(body, reg, Frame.xy(), g.Hwall, cuts);
      }
    }
  } else {
    const cuts: Cut[] = [];
    if (snap) cuts.push({ r: G.diff(G.offset(g.Inner, 0.5), g.Inner), n0: snapZ0 - 0.2, n1: snapZ1 });
    cutPrism(body, G.diff(g.Outer, g.Inner), Frame.xy(), g.Hwall, cuts);
  }
  const innerClip = G.offset(g.Inner, Math.min(0.4, wall / 2));

  // フタ用のネジ柱
  const spec = screwSpec(d.LidScrew);
  let bosses: Region = [];
  const bossCenters: [number, number][] = [];
  if (g.Lid === 'screw' && g.Rect) {
    const db = spec.od + (d.LidFastener === 'insert' ? 1.2 : 0);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const inset = db / 2 + Math.max(0, g.Ri - db / 2) * 0.3;
      const x = sx * (g.Wi / 2 - inset), y = sy * (g.Di / 2 - inset);
      bossCenters.push([x, y]);
      bosses = G.union(bosses, G.intersect(G.union(G.circle(x, y, db / 2), G.rect(x, y, sx * (g.Wi / 2 + 1), sy * (g.Di / 2 + 1))), innerClip));
    }
    const hole = d.LidFastener === 'insert' ? spec.insert : spec.tap;
    const bm = new Mesh(); bm.prism(G.diff(bosses, G.union(...bossCenters.map(([x, y]) => G.circle(x, y, hole / 2)))), Frame.xy(), F - 0.01, g.Hs); body.append(bm);
    if (g.Hs - F < 8) res.Warnings.push('内側の高さが低いので、フタのネジは短いもの（6mm 以下）を使ってください');
  }

  // 中身の支柱・ガイド
  for (const ci of d.Contents) {
    const p = getPart(ci.PartId);
    if (!p) { res.Warnings.push(`部品が見つかりません: ${ci.PartId}`); continue; }
    const bz0 = F + ci.Standoff;
    res.Boards.push({ Name: p.Name, Color: p.Color, Region: partLocalToWorld(partShape(p), p, ci), Z0: bz0, Z1: bz0 + Math.max(p.Thick, 0.01), TopHeight: p.TopHeight });
    const ss = screwSpec(p.Screw); const sm = new Mesh();
    if (p.Holes.length && ci.Fastener !== 'none' && ci.Standoff > 0.2) {
      for (const h of p.Holes) {
        const [wx, wy] = ptLocalToWorld(h.X, h.Y, p, ci);
        let hd = ci.Fastener === 'insert' ? ss.insert : ss.tap;
        const od = ci.Fastener === 'insert' ? Math.max(ss.od, ss.insert + 2.8) : Math.max(ss.od, h.D + 2.6);
        if (ci.Fastener === 'pin') {
          sm.prism(G.intersect(G.circle(wx, wy, od / 2), innerClip), Frame.xy(), F - 0.01, bz0);
          sm.prism(G.circle(wx, wy, Math.max(0.6, h.D / 2 - 0.18)), Frame.xy(), bz0 - 0.01, bz0 + p.Thick + 1);
        } else {
          hd = Math.min(hd, od - 1.2);
          sm.prism(G.diff(G.intersect(G.circle(wx, wy, od / 2), innerClip), G.circle(wx, wy, hd / 2)), Frame.xy(), F - 0.01, bz0);
        }
      }
    } else if (ci.Guides) {
      const cl = 0.3, postH = p.Thick <= 0 ? Math.min(6, p.TopHeight) : ci.Standoff + p.Thick + 1.5;
      const board = G.rect(-cl, -cl, p.W + cl, p.D + cl);
      const posts: Region[] = [], pads: Region[] = [];
      for (const [x, y, sx, sy] of [[0, 0, -1, -1], [p.W, 0, 1, -1], [0, p.D, -1, 1], [p.W, p.D, 1, 1]]) {
        posts.push(G.diff(G.rect(x + sx * (cl + 1.6), y + sy * (cl + 1.6), x - sx * 5, y - sy * 5), board));
        if (ci.Standoff > 0.2) pads.push(G.rect(x, y, x - sx * 4, y - sy * 4));
      }
      sm.prism(G.intersect(partLocalToWorld(G.union(...posts), p, ci), innerClip), Frame.xy(), F - 0.01, F + postH);
      if (pads.length) sm.prism(G.intersect(partLocalToWorld(G.union(...pads), p, ci), innerClip), Frame.xy(), F - 0.01, bz0);
    }
    body.append(sm);
    if (bz0 + p.Thick + p.TopHeight > g.Hs + 0.01) res.Warnings.push(`${p.Name} が内側の高さ（${d.InnerH}mm）に収まりません`);
    const pb = G.bounds(partLocalToWorld(G.rect(0, 0, p.W, p.D), p, ci));
    if (pb.left < -g.Wi / 2 - 0.01 || pb.right > g.Wi / 2 + 0.01 || pb.top < -g.Di / 2 - 0.01 || pb.bottom > g.Di / 2 + 0.01)
      res.Warnings.push(`${p.Name} が箱の内側からはみ出しています（「中身に合わせる」で直せます）`);
  }

  // 仕切り
  const divTop = g.Lid === 'screw' || g.Lid === 'snap' ? g.Hs - d.LipHeight - 0.4 : g.Hs;
  if ((d.DividersX > 0 || d.DividersY > 0) && divTop > F + 1) {
    const divs: Region[] = [];
    for (let i = 1; i <= d.DividersX; i++) { const x = -g.Wi / 2 + (i * g.Wi) / (d.DividersX + 1); divs.push(G.rect(x - 0.6, -g.Do, x + 0.6, g.Do)); }
    for (let i = 1; i <= d.DividersY; i++) { const y = -g.Di / 2 + (i * g.Di) / (d.DividersY + 1); divs.push(G.rect(-g.Wo, y - 0.6, g.Wo, y + 0.6)); }
    const dm = new Mesh(); dm.prism(G.diff(G.intersect(G.union(...divs), innerClip), bosses), Frame.xy(), F - 0.01, divTop); body.append(dm);
  }

  // くぼみ
  const pockets = d.Pockets.filter(p => p.Outline.length >= 3 && p.Depth > 0.2);
  if (pockets.length) {
    const depth = Math.min(Math.max(...pockets.map(p => p.Depth)), g.Hs - F);
    const hs: Region[] = [];
    for (const p of pockets) {
      let r = G.offset(G.fromPoints(p.Outline.map(t => [t.X, t.Y])), p.Clearance);
      if (p.FingerNotch) { const b = G.bounds(r); r = G.union(r, G.circle(b.right, (b.top + b.bottom) / 2, Math.min(10, (b.bottom - b.top) / 3 + 4))); }
      if (Math.abs(p.Rot) > 0.01) r = G.rotate(r, p.Rot);
      hs.push(G.translate(r, p.X, p.Y));
    }
    const pm = new Mesh(); pm.prism(G.diff(G.diff(innerClip, G.union(...hs)), bosses), Frame.xy(), F - 0.01, F + depth); body.append(pm);
  }

  res.Parts.push({ Name: '本体', Group: 'body', Color: d.BodyColor, Mesh: body, IsText: false });
  for (const [t, m] of bodyTexts) res.Parts.push({ Name: `文字「${t.Text.replace(/\n/g, ' ')}」`, Group: 'body', Color: t.Mode === 'engrave' ? d.BodyColor : t.Color, Mesh: m, IsText: true });

  // フタ
  if (g.Lid !== 'none') {
    const lid = new Mesh(); const lidTexts: [TextItem, Mesh][] = [];
    const lt = Math.max(1, d.LidThick);
    let lidRegion: Region, lidZ: number;
    if (g.Lid === 'slide') { const e = g.Gd - c; lidRegion = G.union(G.offset(g.Inner, e), G.rect(-(g.Wi / 2 + e), -g.Do / 2, g.Wi / 2 + e, 0)); lidZ = g.Hs + c; }
    else { lidRegion = g.Outer; lidZ = g.Hs; }
    const lf = Frame.xy(lidZ);
    const cuts: Cut[] = [];
    for (const h of holes.filter(h => h.Face === 'lid')) cuts.push({ r: holeRegion(h, h.U - g.Wo / 2, h.V - g.Do / 2), n0: 0, n1: lt });
    if (g.Lid === 'screw') {
      const cb = Math.min(1.6, lt - 0.8);
      for (const [x, y] of bossCenters) { cuts.push({ r: G.circle(x, y, spec.clear / 2), n0: 0, n1: lt }); if (cb > 0.3) cuts.push({ r: G.circle(x, y, spec.head / 2 + 0.3), n0: lt - cb, n1: lt }); }
    }
    if (g.Lid === 'slide') for (let i = -1; i <= 1; i++) cuts.push({ r: G.roundRect(0, -g.Do / 2 + 5 + (i + 1) * 2.2, 14 - Math.abs(i) * 3, 1.0, 0.5), n0: lt - 0.7, n1: lt });
    for (const t of d.Texts.filter(t => t.Face === 'lid')) {
      const r = textRegionAt(t, cx(t, g.Wo) - g.Wo / 2, cy(t, g.Do) - g.Do / 2, false);
      const dep = Math.min(t.Depth, lt - 0.6); const tm = new Mesh();
      if (t.Mode === 'emboss') tm.prism(r, lf, lt, lt + t.Depth);
      else { cuts.push({ r, n0: lt - dep, n1: lt }); if (t.Mode === 'inlay') tm.prism(G.intersect(r, lidRegion), lf, lt - dep, lt); }
      if (tm.triCount) lidTexts.push([t, tm]);
      if (t.Mode === 'emboss') res.Warnings.push('フタの浮き出し文字は、フタを裏返して印刷できないのでサポートが必要になります（2色なら「埋め込み」がおすすめ）');
    }
    cutPrism(lid, lidRegion, lf, lt, cuts);
    if (g.Lid === 'screw' || g.Lid === 'snap') {
      const lipH = Math.min(d.LipHeight, g.Hs - F - 1);
      if (lipH > 0.5) {
        let lip = G.diff(G.offset(g.Inner, -c), G.offset(g.Inner, -c - Math.max(0.8, d.LipThick)));
        if (bosses.length) lip = G.diff(lip, G.offset(bosses, c + 0.2));
        const lm = new Mesh(); lm.prism(lip, Frame.xy(), g.Hs - lipH, g.Hs + 0.01);
        if (snap) lm.prism(G.diff(G.offset(g.Inner, 0.3), G.offset(g.Inner, -c - Math.max(0.8, d.LipThick) / 2)), Frame.xy(), snapZ0, snapZ1 - 0.3);
        lid.append(lm);
      }
    }
    res.Parts.push({ Name: 'フタ', Group: 'lid', Color: d.LidColor, Mesh: lid, IsText: false });
    for (const [t, m] of lidTexts) res.Parts.push({ Name: `文字「${t.Text.replace(/\n/g, ' ')}」`, Group: 'lid', Color: t.Mode === 'engrave' ? d.LidColor : t.Color, Mesh: m, IsText: true });
    const lb = Mesh.bounds(res.Parts.filter(p => p.Group === 'lid').map(p => p.Mesh));
    res.LidH = lb.max[2] - lb.min[2]; res.TotalH = Math.max(g.Hwall, lb.max[2]);
  } else res.TotalH = g.Hwall;
  if (!g.Rect && d.Texts.some(t => ['front', 'back', 'left', 'right'].includes(t.Face))) res.Warnings.push('四角以外の形では側面の文字は使えません');
  return res;
}

export function centeredOutline(p: PartDef): Pt[] {
  return p.Outline.length >= 3 ? p.Outline.map(q => ({ X: q.X - p.W / 2, Y: q.Y - p.D / 2 }))
    : [{ X: -p.W / 2, Y: -p.D / 2 }, { X: p.W / 2, Y: -p.D / 2 }, { X: p.W / 2, Y: p.D / 2 }, { X: -p.W / 2, Y: p.D / 2 }];
}
export type { V3 };
