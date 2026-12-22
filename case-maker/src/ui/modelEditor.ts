// 一般の形の配置エディタ: 上から見た図（XY）と前から見た図（XZ）。ドラッグで動かす
import * as G from '../core/poly';
import { Region } from '../core/poly';
import { ModelDesign, ShapeItem, placed } from '../core/shapes';

type View = { x: number; y: number; w: number; h: number; s: number; cx: number; cy: number };

export class ModelEditor {
  ctx: CanvasRenderingContext2D; model: ModelDesign | null = null; selected: ShapeItem | null = null; slotColors: string[] = [];
  onSelect = () => {}; onChange = () => {}; onMove = () => {};
  private top: View | null = null; private front: View | null = null;
  private drag: { item: ShapeItem; view: 'top' | 'front'; x0: number; y0: number; z0: number; px: number; py: number } | null = null;
  private outlines = new Map<string, Region>();

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!; canvas.tabIndex = 0;
    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e));
    canvas.addEventListener('keydown', e => this.key(e));
  }
  set(m: ModelDesign) { this.model = m; this.outlines.clear(); this.draw(); }
  private outline(s: ShapeItem): Region {
    const k = JSON.stringify([s.Type, s.W, s.D, s.H, s.R, s.Sides, s.Rot, s.X, s.Y, s.Text, s.Font, s.Bold, s.Points?.length]);
    let r = this.outlines.get(s.Id + k);
    if (!r) { r = placed(s, s.Type === 'sphere' ? s.H / 2 : 0); this.outlines.set(s.Id + k, r); }
    return r;
  }
  private bounds() {
    let x0 = -30, x1 = 30, y0 = -30, y1 = 30, z1 = 20;
    for (const s of this.model?.Items || []) {
      const b = G.bounds(this.outline(s)); if (!isFinite(b.left)) continue;
      x0 = Math.min(x0, b.left); x1 = Math.max(x1, b.right); y0 = Math.min(y0, b.top); y1 = Math.max(y1, b.bottom); z1 = Math.max(z1, s.Z + s.H);
    }
    return { x0: x0 - 8, x1: x1 + 8, y0: y0 - 8, y1: y1 + 8, z0: -4, z1: z1 + 6 };
  }
  draw() {
    const cv = this.canvas, dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = this.ctx; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#F4F6F9'; c.fillRect(0, 0, W, H);
    if (!this.model) return;
    const b = this.bounds(), m = 16, lab = 18, gap = 26;
    const s = Math.max(0.3, Math.min((W - 2 * m) / (b.x1 - b.x0), (H - 2 * m - 2 * lab - gap - 18) / (b.y1 - b.y0 + b.z1 - b.z0)));
    const vw = (b.x1 - b.x0) * s, ox = (W - vw) / 2;
    this.top = { x: ox, y: m + lab, w: vw, h: (b.y1 - b.y0) * s, s, cx: b.x0, cy: b.y1 };
    this.front = { x: ox, y: this.top.y + this.top.h + gap + lab, w: vw, h: (b.z1 - b.z0) * s, s, cx: b.x0, cy: b.z1 };
    c.font = '12.5px sans-serif'; c.fillStyle = '#4B5563';
    c.fillText('上から見た図（ドラッグで前後左右に移動）', this.top.x, this.top.y - 6);
    c.fillText('前から見た図（上下にドラッグで高さを変える）', this.front.x, this.front.y - 6);
    for (const v of [this.top, this.front]) { c.fillStyle = '#fff'; c.fillRect(v.x, v.y, v.w, v.h); }
    // 方眼 10mm
    c.strokeStyle = '#E5E7EB'; c.lineWidth = 1;
    for (const v of [this.top, this.front]) {
      for (let x = Math.ceil(v.cx / 10) * 10; x <= v.cx + v.w / s; x += 10) { const px = v.x + (x - v.cx) * s; c.beginPath(); c.moveTo(px, v.y); c.lineTo(px, v.y + v.h); c.stroke(); }
      for (let y = Math.floor(v.cy / 10) * 10; y >= v.cy - v.h / s; y -= 10) { const py = v.y + (v.cy - y) * s; c.beginPath(); c.moveTo(v.x, py); c.lineTo(v.x + v.w, py); c.stroke(); }
    }
    // 床（z=0）と原点
    const fz = this.front.y + this.front.cy * s; c.strokeStyle = '#9CA3AF'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(this.front.x, fz); c.lineTo(this.front.x + this.front.w, fz); c.stroke();
    c.fillStyle = '#9CA3AF'; c.font = '10.5px sans-serif'; c.fillText('床', this.front.x + 3, fz - 3);
    const items = this.model.Items;
    for (const it of items) {
      const sel = it === this.selected, col = it.Op === 'cut' ? '#EF4444' : this.slotColors[Math.min(4, Math.max(1, it.Color)) - 1] || '#888';
      // 上から
      const reg = this.outline(it), v = this.top;
      c.beginPath();
      for (const ring of reg) { ring.forEach(([x, y], i) => { const px = v.x + (x - v.cx) * s, py = v.y + (v.cy - y) * s; i ? c.lineTo(px, py) : c.moveTo(px, py); }); c.closePath(); }
      c.save(); c.globalAlpha = it.Op === 'cut' ? 0.18 : 0.55; c.fillStyle = col; c.fill('evenodd'); c.restore();
      c.setLineDash(it.Op === 'cut' ? [4, 3] : []); c.lineWidth = sel ? 2.5 : 1; c.strokeStyle = sel ? '#2563EB' : it.Op === 'cut' ? '#DC2626' : '#374151'; c.stroke(); c.setLineDash([]);
      // 前から（X 範囲 × Z 範囲の四角）
      const bb = G.bounds(reg); if (!isFinite(bb.left)) continue;
      const f = this.front, x0 = f.x + (bb.left - f.cx) * s, x1 = f.x + (bb.right - f.cx) * s, y0 = f.y + (f.cy - it.Z - it.H) * s, y1 = f.y + (f.cy - it.Z) * s;
      c.save(); c.globalAlpha = it.Op === 'cut' ? 0.18 : 0.5; c.fillStyle = col;
      if (it.Type === 'sphere') { c.beginPath(); c.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, 7); c.fill(); }
      else if (it.Type === 'cone') { const tw = (x1 - x0) * Math.max(0, it.R) / Math.max(0.1, it.W); c.beginPath(); c.moveTo(x0, y1); c.lineTo(x1, y1); c.lineTo((x0 + x1) / 2 + tw / 2, y0); c.lineTo((x0 + x1) / 2 - tw / 2, y0); c.closePath(); c.fill(); }
      else c.fillRect(x0, y0, x1 - x0, y1 - y0);
      c.restore();
      c.setLineDash(it.Op === 'cut' ? [4, 3] : []); c.lineWidth = sel ? 2.5 : 1; c.strokeStyle = sel ? '#2563EB' : it.Op === 'cut' ? '#DC2626' : '#374151'; c.strokeRect(x0, y0, x1 - x0, y1 - y0); c.setLineDash([]);
    }
    c.fillStyle = '#6B7280'; c.font = '11px sans-serif';
    c.fillText('色つき: 足す形　赤の点線: 削る形　矢印キーで 0.5mm（Shift で 5mm）、PageUp/PageDown で上下、Delete で削除', 12, H - 8);
  }
  private hit(view: View, mx: number, my: number, which: 'top' | 'front'): ShapeItem | null {
    const items = [...(this.model?.Items || [])].reverse();
    const x = view.cx + (mx - view.x) / view.s, y = view.cy - (my - view.y) / view.s;
    for (const it of items) {
      const b = G.bounds(this.outline(it)); if (!isFinite(b.left)) continue;
      if (which === 'top') { if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1) return it; }
      else if (x >= b.left - 1 && x <= b.right + 1 && y >= it.Z - 1 && y <= it.Z + it.H + 1) return it;
    }
    return null;
  }
  private pos(e: PointerEvent) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private down(e: PointerEvent) {
    this.canvas.focus(); if (!this.top || !this.front) return;
    const p = this.pos(e);
    const inV = (v: View) => p.x >= v.x && p.x <= v.x + v.w && p.y >= v.y && p.y <= v.y + v.h;
    const which = inV(this.top) ? 'top' : inV(this.front) ? 'front' : null;
    if (!which) return;
    const it = this.hit(which === 'top' ? this.top : this.front, p.x, p.y, which);
    this.selected = it; this.onSelect();
    if (it) { this.drag = { item: it, view: which, x0: it.X, y0: it.Y, z0: it.Z, px: p.x, py: p.y }; this.canvas.setPointerCapture(e.pointerId); }
    this.draw();
  }
  private move(e: PointerEvent) {
    if (!this.drag || !this.top) return;
    const p = this.pos(e), s = this.top.s, d = this.drag, snap = (v: number) => Math.round(v * 2) / 2;
    d.item.X = snap(d.x0 + (p.x - d.px) / s);
    if (d.view === 'top') d.item.Y = snap(d.y0 - (p.y - d.py) / s); else d.item.Z = snap(d.z0 - (p.y - d.py) / s);
    this.outlines.clear(); this.draw(); this.onMove();
  }
  private up(e: PointerEvent) { if (this.drag) { this.drag = null; this.canvas.releasePointerCapture(e.pointerId); this.onChange(); } }
  private key(e: KeyboardEvent) {
    const it = this.selected, m = this.model; if (!it || !m) return;
    const st = e.shiftKey ? 5 : 0.5; let done = true;
    switch (e.key) {
      case 'ArrowLeft': it.X -= st; break; case 'ArrowRight': it.X += st; break;
      case 'ArrowUp': it.Y += st; break; case 'ArrowDown': it.Y -= st; break;
      case 'PageUp': it.Z += st; break; case 'PageDown': it.Z -= st; break;
      case 'Delete': case 'Backspace': m.Items.splice(m.Items.indexOf(it), 1); this.selected = null; break;
      default: done = false;
    }
    if (done) { e.preventDefault(); this.outlines.clear(); this.draw(); this.onChange(); this.onSelect(); }
  }
}
