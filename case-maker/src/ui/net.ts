// 展開図エディタ: 6 面を外から見た図に、穴と文字を置いてドラッグで動かす
import * as G from '../core/poly';
import { Region } from '../core/poly';
import { CaseDesign, HoleItem, TextItem } from '../core/model';
import { Geometry, BuildResult, Faces, faceName, holeRegion, textRegionAt } from '../core/builder';

type R = { x: number; y: number; w: number; h: number };
export type Sel = HoleItem | TextItem | null;

export class NetEditor {
  ctx: CanvasRenderingContext2D;
  geo: Geometry | null = null; design: CaseDesign | null = null; result: BuildResult | null = null;
  activeFace = 'lid'; selected: Sel = null; slotColors: string[] = [];
  onSelect = () => {}; onChange = () => {}; onMove = () => {};
  private faces = new Map<string, R>(); private s = 1;
  private drag: HoleItem | TextItem | null = null; private u0 = 0; private v0 = 0; private start = { x: 0, y: 0 };

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    canvas.tabIndex = 0;
    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e));
    canvas.addEventListener('keydown', e => this.key(e));
  }
  set(geo: Geometry, d: CaseDesign, r: BuildResult | null) { this.geo = geo; this.design = d; this.result = r; this.draw(); }
  visibleFaces() { return this.geo && this.geo.Rect ? Faces : ['bottom', 'lid']; }

  private layout(W: number, H: number) {
    const g = this.geo!; this.faces.clear();
    const m = 18, gap = 34, lab = 20;
    if (g.Rect) {
      const colW = Math.max(g.Wo, g.Do), needW = 2 * colW, needH = 2 * g.Hwall + g.Do;
      this.s = Math.max(0.5, Math.min((W - 2 * m - gap) / needW, (H - 2 * m - 3 * lab - 2 * gap - 20) / needH));
      const cw = colW * this.s, x0 = (W - (2 * cw + gap)) / 2; let y = m + lab;
      const put = (f: string, x: number, yy: number, len: number, h: number) => this.faces.set(f, { x: x + (cw - len * this.s) / 2, y: yy, w: len * this.s, h: h * this.s });
      put('front', x0, y, g.Wo, g.Hwall); put('back', x0 + cw + gap, y, g.Wo, g.Hwall);
      y += g.Hwall * this.s + gap + lab;
      put('left', x0, y, g.Do, g.Hwall); put('right', x0 + cw + gap, y, g.Do, g.Hwall);
      y += g.Hwall * this.s + gap + lab;
      put('bottom', x0, y, g.Wo, g.Do); put('lid', x0 + cw + gap, y, g.Wo, g.Do);
    } else {
      this.s = Math.max(0.5, Math.min((W - 2 * m - gap) / (2 * g.Wo), (H - 2 * m - lab - 20) / g.Do));
      const x0 = (W - (2 * g.Wo * this.s + gap)) / 2;
      this.faces.set('bottom', { x: x0, y: m + lab, w: g.Wo * this.s, h: g.Do * this.s });
      this.faces.set('lid', { x: x0 + g.Wo * this.s + gap, y: m + lab, w: g.Wo * this.s, h: g.Do * this.s });
    }
  }
  private toScreen(face: string, u: number, v: number) { const r = this.faces.get(face)!; return { x: r.x + u * this.s, y: r.y + r.h - v * this.s }; }
  private toFace(face: string, x: number, y: number) { const r = this.faces.get(face)!; return { u: (x - r.x) / this.s, v: (r.y + r.h - y) / this.s }; }
  private path(face: string, reg: Region) {
    const c = this.ctx; c.beginPath();
    for (const ring of reg) { ring.forEach(([u, v], i) => { const p = this.toScreen(face, u, v); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }); c.closePath(); }
  }
  private flat = (r: Region) => G.translate(r, this.geo!.Wo / 2, this.geo!.Do / 2);

  textPos(t: TextItem): [number, number] {
    const [len, h] = this.geo!.faceSize(t.Face);
    return [t.U ?? len / 2, t.V ?? h / 2];
  }

  draw() {
    const cv = this.canvas, dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = this.ctx; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#F4F6F9'; c.fillRect(0, 0, W, H);
    if (!this.geo || !this.design) return;
    const g = this.geo, d = this.design;
    this.layout(W, H);
    c.font = '12.5px ' + getComputedStyle(document.body).fontFamily;
    for (const face of this.visibleFaces()) {
      const r = this.faces.get(face); if (!r) continue;
      const act = face === this.activeFace;
      c.fillStyle = act ? '#2F6AA8' : '#4B5563';
      c.fillText(`${faceName(face)}${face === 'bottom' || face === 'lid' ? '（上から）' : '（外から）'}  ${(r.w / this.s).toFixed(1)}×${(r.h / this.s).toFixed(1)}`, r.x, r.y - 6);
      c.lineWidth = act ? 2.2 : 1.2; c.strokeStyle = act ? '#2F6AA8' : '#9CA3AF';
      if (face === 'bottom' || face === 'lid') {
        this.path(face, this.flat(g.Outer)); c.fillStyle = '#FFFFFF'; c.fill('nonzero'); c.stroke();
        c.save(); c.setLineDash([2, 2]); c.lineWidth = 1; c.strokeStyle = '#C3CAD4'; this.path(face, this.flat(g.Inner)); c.stroke(); c.restore();
        if (face === 'bottom' && this.result)
          for (const b of this.result.Boards) {
            this.path(face, this.flat(b.Region)); c.fillStyle = '#2C8A4A2E'; c.fill(); c.strokeStyle = '#2C8A4A'; c.lineWidth = 1; c.stroke();
            const bb = G.bounds(b.Region), p = this.toScreen(face, bb.left + g.Wo / 2 + 1, bb.bottom + g.Do / 2 - 1);
            c.fillStyle = '#1F6B3A'; c.font = '10.5px sans-serif'; c.fillText(b.Name.slice(0, Math.max(4, Math.floor((bb.right - bb.left) * this.s / 7))), p.x + 2, p.y + 12);
            c.font = '12.5px sans-serif';
          }
      } else {
        c.fillStyle = '#FFFFFF'; c.fillRect(r.x, r.y, r.w, r.h);
        c.fillStyle = '#E5E7EB';
        if (g.Ro > 0.01) { c.fillRect(r.x, r.y, g.Ro * this.s, r.h); c.fillRect(r.x + r.w - g.Ro * this.s, r.y, g.Ro * this.s, r.h); }
        c.fillRect(r.x, r.y + r.h - g.F * this.s, r.w, g.F * this.s);
        if (d.LidType === 'slide' && face === 'front') { c.fillStyle = '#FDF3E1'; c.fillRect(r.x, r.y, r.w, (g.Hwall - g.Hs) * this.s); }
        c.strokeRect(r.x, r.y, r.w, r.h);
        if (this.result)
          for (const b of this.result.Boards) {
            const bb = G.bounds(b.Region);
            let u0 = g.worldToU(face, face === 'front' || face === 'back' ? bb.left : 0, face === 'left' || face === 'right' ? bb.top : 0);
            let u1 = g.worldToU(face, face === 'front' || face === 'back' ? bb.right : 0, face === 'left' || face === 'right' ? bb.bottom : 0);
            if (u1 < u0) [u0, u1] = [u1, u0];
            const a = this.toScreen(face, u0, b.Z1), e = this.toScreen(face, u1, b.Z0);
            c.fillStyle = '#2C8A4A2E'; c.fillRect(a.x, a.y, e.x - a.x, e.y - a.y); c.strokeStyle = '#2C8A4A'; c.lineWidth = 1; c.strokeRect(a.x, a.y, e.x - a.x, e.y - a.y);
            if (b.TopHeight > 0) { const t = this.toScreen(face, u0, b.Z1 + b.TopHeight); c.save(); c.setLineDash([2, 3]); c.strokeStyle = '#2C8A4A66'; c.strokeRect(t.x, t.y, e.x - t.x, a.y - t.y); c.restore(); }
          }
      }
      // 穴
      if (this.result)
        for (const hole of this.result.Holes.filter(x => x.Face === face)) {
          if (!g.Rect && face !== 'bottom' && face !== 'lid') continue;
          const reg = holeRegion(hole, hole.U, hole.V);
          const sel = this.isSel(hole);
          this.path(face, reg); c.fillStyle = '#374151'; c.fill('nonzero');
          c.save(); c.lineWidth = sel ? 2.5 : 1.4; c.setLineDash(sel ? [] : [3, 2]); c.strokeStyle = sel ? '#2563EB' : hole.Auto ? '#0F9F8E' : '#E8902A';
          const bb = G.bounds(reg), a = this.toScreen(face, bb.left - 0.8, bb.bottom + 0.8), e = this.toScreen(face, bb.right + 0.8, bb.top - 0.8);
          c.strokeRect(a.x, a.y, e.x - a.x, e.y - a.y); c.restore();
          if (this.s > 2.2 && hole.Label) { c.fillStyle = hole.Auto ? '#0F766E' : '#B45309'; c.font = '10px sans-serif'; c.fillText(hole.Label.split('（')[0], a.x, a.y - 2); c.font = '12.5px sans-serif'; }
        }
      // 文字
      for (const t of d.Texts.filter(t => t.Face === face)) {
        const [u, v] = this.textPos(t);
        const reg = textRegionAt(t, u, v, false);
        this.path(face, reg); c.fillStyle = t.Mode === 'engrave' ? '#9CA3AF' : this.slotColors[Math.min(4, Math.max(1, t.Color)) - 1] || '#888'; c.fill('nonzero');
        c.lineWidth = 0.6; c.strokeStyle = '#374151'; c.stroke();
        if (this.selected === t) {
          const bb = G.bounds(reg), a = this.toScreen(face, bb.left - 1, bb.bottom + 1), e = this.toScreen(face, bb.right + 1, bb.top - 1);
          c.lineWidth = 2; c.strokeStyle = '#2563EB'; c.strokeRect(a.x, a.y, e.x - a.x, e.y - a.y);
        }
      }
    }
    c.fillStyle = '#6B7280'; c.font = '11px sans-serif';
    c.fillText('オレンジ点線: 自分で置いた穴（ドラッグで移動）　緑点線: 部品のコネクタから自動　灰色: 穴をあけられない所', 12, H - 10);
  }
  private isSel(h: HoleItem) {
    const s = this.selected as HoleItem | null;
    return !!s && (s === h || (!!h.Auto && !!s.Auto && s.AutoKey === h.AutoKey));
  }
  private faceAt(x: number, y: number) {
    for (const [f, r] of this.faces) if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 4 && y <= r.y + r.h + 4) return f;
    return null;
  }
  private pos(e: PointerEvent) { const b = this.canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
  private down(e: PointerEvent) {
    this.canvas.focus();
    if (!this.design || !this.geo) return;
    const p = this.pos(e), face = this.faceAt(p.x, p.y); if (!face) return;
    this.activeFace = face;
    const { u, v } = this.toFace(face, p.x, p.y);
    let hit: Sel = null;
    for (const t of [...this.design.Texts].reverse().filter(t => t.Face === face)) {
      const [tu, tv] = this.textPos(t); const bb = G.bounds(textRegionAt(t, tu, tv, false));
      if (u >= bb.left - 1 && u <= bb.right + 1 && v >= bb.top - 1 && v <= bb.bottom + 1) { hit = t; break; }
    }
    if (!hit && this.result)
      for (const h of [...this.result.Holes].reverse().filter(h => h.Face === face)) {
        const bb = G.bounds(holeRegion(h, h.U, h.V));
        if (u >= bb.left - 1 && u <= bb.right + 1 && v >= bb.top - 1 && v <= bb.bottom + 1) { hit = h; break; }
      }
    this.selected = hit;
    if (hit && 'Kind' in hit && !hit.Auto) { this.drag = hit; this.u0 = hit.U; this.v0 = hit.V; }
    else if (hit && 'Text' in hit) { this.drag = hit; [this.u0, this.v0] = this.textPos(hit); }
    else this.drag = null;
    this.start = p;
    if (this.drag) this.canvas.setPointerCapture(e.pointerId);
    this.onSelect(); this.draw();
  }
  private move(e: PointerEvent) {
    if (!this.drag) return;
    const p = this.pos(e);
    const nu = Math.round((this.u0 + (p.x - this.start.x) / this.s) * 2) / 2, nv = Math.round((this.v0 - (p.y - this.start.y) / this.s) * 2) / 2;
    this.drag.U = nu; this.drag.V = nv;
    this.draw(); this.onMove();
  }
  private up(e: PointerEvent) {
    if (this.drag) { this.drag = null; this.canvas.releasePointerCapture(e.pointerId); this.onChange(); }
  }
  private key(e: KeyboardEvent) {
    const d = this.design, sel = this.selected; if (!d || !sel) return;
    const step = e.shiftKey ? 5 : 0.5;
    const mv = (du: number, dv: number) => {
      if ('Kind' in sel) { if (sel.Auto) return; sel.U += du; sel.V += dv; }
      else { const [u, v] = this.textPos(sel); sel.U = u + du; sel.V = v + dv; }
      e.preventDefault(); this.draw(); this.onChange(); this.onSelect();
    };
    switch (e.key) {
      case 'ArrowLeft': mv(-step, 0); break; case 'ArrowRight': mv(step, 0); break;
      case 'ArrowUp': mv(0, step); break; case 'ArrowDown': mv(0, -step); break;
      case 'Delete': case 'Backspace':
        if ('Kind' in sel) { if (sel.Auto) return; d.Holes.splice(d.Holes.indexOf(sel), 1); } else d.Texts.splice(d.Texts.indexOf(sel), 1);
        this.selected = null; e.preventDefault(); this.onChange(); this.onSelect(); this.draw();
    }
  }
}
