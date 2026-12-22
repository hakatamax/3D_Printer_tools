// 写真から形を取る（複数枚: 1枚目=真上、2枚目以降=横からでコネクタ位置）
import { h, btn, small, label, bold, modal, labeledNum, labeledSelect, text, cols, select, pickFiles, alertBox } from './dom';
import { Img, Pt, loadImage, detectPaper, rectify, trace, TraceResult, PX_PER_MM } from '../core/photo';
import { PartDef, HoleKinds, holeKind } from '../core/model';
import { partThumb } from './dialogs';

type Role = 'top' | 'front' | 'back' | 'left' | 'right';
interface Entry {
  name: string; img: Img; view: HTMLCanvasElement; url: string; role: Role;
  corners: Pt[]; rect: Img | null; rectView: HTMLCanvasElement | null; trace: TraceResult | null; sens: number; off: Set<number>;
  A: Pt | null; B: Pt | null; cons: { r: { x: number; y: number; w: number; h: number }; kind: string }[]; rectified: boolean;
}
const PAPERS: Record<string, [number, number]> = { A4: [297, 210], B5: [257, 182], Letter: [279.4, 215.9], postcard: [148, 100] };

function toCanvas(img: Img) {
  const c = document.createElement('canvas'); c.width = img.w; c.height = img.h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  return c;
}
const defCorners = (img: Img): Pt[] => [{ x: img.w * 0.1, y: img.h * 0.1 }, { x: img.w * 0.9, y: img.h * 0.1 }, { x: img.w * 0.9, y: img.h * 0.9 }, { x: img.w * 0.1, y: img.h * 0.9 }];

export type PhotoResult = { choice: 'part' | 'case' | 'pocket'; part: PartDef };

export function photoDialog(onDone: (r: PhotoResult) => void, preload?: File[]) {
  const photos: Entry[] = []; let cur: Entry | null = null;
  let paper = 'A4', topHeight = 5, thick = 1.6, sideLen = 0, name = '写真の部品';
  const list = h('div', { class: 'list' }), side = h('div', { class: 'side' });
  const hint = small(''); const cv = h('canvas', {}); const wrap = h('div', { class: 'canvaswrap' }, cv);
  const ctx = cv.getContext('2d')!;
  let scale = 1, ox = 0, oy = 0, dragCorner = -1, rectStart: Pt | null = null, rectNow: Pt | null = null, retrace = 0;
  const top = () => photos.find(p => p.role === 'top' && p.trace && p.trace.outline.length) || null;

  async function add(files: File[]) {
    for (const f of files) {
      try {
        const img = await loadImage(f);
        const e: Entry = { name: f.name, img, view: toCanvas(img), url: URL.createObjectURL(f), role: photos.some(p => p.role === 'top') ? 'front' : 'top', corners: [], rect: null, rectView: null, trace: null, sens: 50, off: new Set(), A: null, B: null, cons: [], rectified: false };
        e.corners = detectPaper(img) || defCorners(img);
        photos.push(e); cur = e;
      } catch (err) { alertBox('読み込めませんでした', f.name + '\n' + (err as Error).message + '\nHEIC は JPEG に変換してから使ってください。'); }
    }
    refresh();
  }
  function doRectify() {
    if (!cur) return;
    try {
      const [L, S] = PAPERS[paper];
      cur.rect = rectify(cur.img, cur.corners, L, S); cur.rectView = toCanvas(cur.rect); cur.rectified = true; doTrace();
    } catch (err) { alertBox('まっすぐにできませんでした', (err as Error).message); }
  }
  function doTrace() { if (cur?.rect) { cur.trace = trace(cur.rect, cur.sens); cur.off.clear(); } refresh(); }

  function refreshList() {
    list.innerHTML = '';
    list.appendChild(btn('＋ 写真を追加（複数OK）', async () => add(await pickFiles('image/*', true)), 'accent block'));
    list.appendChild(small('撮り方: 白い A4 用紙の上に置き、真上から紙全体が入るように。コネクタのある「前」の辺を写真の下側に。横からの写真はコネクタの位置と高さ用です。'));
    for (const p of photos) {
      const roleSel = select<Role>([['top', '真上（形・ネジ穴）'], ['front', '横: 前'], ['back', '横: 後ろ'], ['left', '横: 左'], ['right', '横: 右']], p.role, v => { p.role = v; refresh(); });
      roleSel.addEventListener('click', e => e.stopPropagation());
      list.appendChild(h('div', { class: 'thumb' + (p === cur ? ' on' : ''), onclick: () => { cur = p; refresh(); } }, h('img', { src: p.url }), roleSel,
        btn('外す', () => { photos.splice(photos.indexOf(p), 1); if (cur === p) cur = photos[0] || null; refresh(); }, 'small')));
    }
  }

  function refreshSide() {
    side.innerHTML = '';
    side.appendChild(bold('写真の設定'));
    if (cur && cur.role === 'top') {
      side.appendChild(labeledSelect('下に敷いた紙', [['A4', 'A4（297×210）'], ['B5', 'B5（257×182）'], ['Letter', 'レター'], ['postcard', 'はがき（148×100）']], paper, v => { paper = v; if (cur?.rectified) doRectify(); }));
      if (!cur.rectified) {
        side.appendChild(btn('まっすぐにする →', doRectify, 'accent block'));
        side.appendChild(btn('四隅をもう一度自動で探す', () => { cur!.corners = detectPaper(cur!.img) || defCorners(cur!.img); refresh(); }, 'block'));
      } else {
        side.appendChild(label(`感度（${cur.sens}）: 形が欠けるなら上げる、影まで拾うなら下げる`));
        const sl = h('input', { type: 'range', min: 0, max: 100, value: cur.sens, style: { width: '100%' } });
        sl.addEventListener('input', () => { cur!.sens = +sl.value; clearTimeout(retrace); retrace = window.setTimeout(doTrace, 300); });
        side.appendChild(sl);
        side.appendChild(btn('← 四隅の調整に戻る', () => { cur!.rectified = false; refresh(); }, 'block'));
      }
    } else if (cur) {
      const len = topLen(cur.role);
      side.appendChild(small(len > 0 && top() ? `左端〜右端の長さ: ${len.toFixed(1)} mm（真上の写真から）` : '左端〜右端の長さを入れてください（mm）'));
      if (!top()) side.appendChild(labeledNum('長さ (mm)', sideLen, v => { sideLen = v; refreshSide(); }, 0, 300, 0.5));
      const kinds: [string, string][] = [['rect', 'そのままの大きさの角穴'], ...HoleKinds.filter(k => k.Category === 'コネクタ' || k.Category === '部品').map(k => [k.Key, k.Name] as [string, string])];
      cur.cons.forEach((c, k) => side.appendChild(h('div', {}, label(`コネクタ ${k + 1}`), select(kinds, c.kind, v => { c.kind = v; refreshSide(); }))));
      side.appendChild(btn('四角を全部消す', () => { cur!.cons = []; cur!.A = cur!.B = null; refresh(); }, 'block'));
    }
    side.appendChild(h('div', { class: 'sep' }));
    side.appendChild(bold('できあがり'));
    const part = makePart();
    if (!part) { side.appendChild(small('真上の写真で形が取れると、ここに大きさが出ます。')); return; }
    side.appendChild(h('div', { style: { background: '#fff', border: '1px solid #E3E6EB', borderRadius: '8px', padding: '6px', display: 'flex', justifyContent: 'center' } }, partThumb(part, 260, 140)));
    side.appendChild(small(`${part.W} × ${part.D} mm・ネジ穴 ${part.Holes.length}・コネクタ ${part.Connectors.length}`));
    side.appendChild(h('label', { class: 'field' }, label('名前'), text(name, v => (name = v))));
    side.appendChild(cols(labeledNum('上に出る高さ', topHeight, v => { topHeight = v; }, 0, 200, 0.5), labeledNum('基板の厚さ(0=かたまり)', thick, v => { thick = v; }, 0, 10, 0.1)));
    const go = (k: PhotoResult['choice'], t: string, acc = false) => btn(t, () => { const p = makePart(); if (!p) return; m.close(); onDone({ choice: k, part: p }); }, (acc ? 'accent ' : '') + 'block');
    side.append(go('part', '中身（部品）として箱に入れる', true), go('case', 'この形ぴったりのケースにする'), go('pocket', 'この形のくぼみを作る'));
  }

  function topLen(role: Role) {
    const t = top()?.trace; if (!t) return sideLen;
    return role === 'front' || role === 'back' ? t.maxX - t.minX : t.maxY - t.minY;
  }

  function makePart(): PartDef | null {
    const tp = top(); if (!tp) return null;
    const t = tp.trace!; const W = t.maxX - t.minX, D = t.maxY - t.minY;
    const r1 = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
    const p: PartDef = { Id: '', Name: name, Category: '写真', W: r1(W), D: r1(D), Thick: thick, CornerR: 0, TopHeight: topHeight, BottomHeight: 0, Color: thick > 0 ? '#2C8A4A' : '#8A8F99', Screw: 'M2.5', Note: '写真から作った部品', Holes: [], Connectors: [], Outline: [] };
    const outline = t.outline.map(([x, y]) => ({ X: r1(x - t.minX, 2), Y: r1(t.maxY - y, 2) }));
    let area = 0; for (let i = 0; i < outline.length; i++) { const a = outline[i], b = outline[(i + 1) % outline.length]; area += a.X * b.Y - b.X * a.Y; }
    if (Math.abs(area) / 2 < W * D * 0.96) p.Outline = outline;
    t.holes.forEach((ho, i) => { if (!tp.off.has(i)) p.Holes.push({ X: r1(ho.x - t.minX, 2), Y: r1(t.maxY - ho.y, 2), D: ho.d }); });
    if (p.Holes.length) { const d = p.Holes.reduce((s, x) => s + x.D, 0) / p.Holes.length; p.Screw = d < 2.4 ? 'M2' : d < 3.0 ? 'M2.5' : 'M3'; }
    let maxTop = 0;
    for (const s of photos.filter(x => x.role !== 'top' && x.A && x.B)) {
      const len = topLen(s.role); if (len <= 0) continue;
      const A = s.A!, B = s.B!, abx = B.x - A.x, aby = B.y - A.y, px = Math.hypot(abx, aby); if (px < 5) continue;
      const k = len / px, ux = { x: abx / px, y: aby / px }, vy = { x: ux.y, y: -ux.x };
      for (const { r, kind } of s.cons) {
        const cx = r.x + r.w / 2 - A.x, cy = r.y + r.h / 2 - A.y;
        const u = (cx * ux.x + cy * ux.y) * k, v = (cx * vy.x + cy * vy.y) * k, w = r.w * k, hh = r.h * k;
        const pos = s.role === 'front' ? u : s.role === 'back' ? W - u : s.role === 'left' ? D - u : u;
        const con = { Name: holeKind(kind).Name, Kind: kind, Edge: s.role, Pos: r1(pos), Z: r1(v), W: 0, H: 0, Overhang: 0 };
        if (kind === 'rect') { con.W = r1(w + 1); con.H = r1(hh + 1); }
        p.Connectors.push(con); maxTop = Math.max(maxTop, v + hh / 2);
      }
    }
    if (maxTop > p.TopHeight) p.TopHeight = r1(maxTop + 0.5);
    return p;
  }

  // ---- 写真キャンバス ----
  type Mode = 'none' | 'corners' | 'trace' | 'side';
  const mode = (): Mode => !cur ? 'none' : cur.role === 'top' ? (cur.rectified ? 'trace' : 'corners') : 'side';
  const shown = () => (mode() === 'trace' ? cur!.rectView! : cur?.view);
  function draw() {
    const dpr = window.devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight;
    if (!W || !H) return;
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const im = shown(); if (!im) return;
    scale = Math.min((W - 20) / im.width, (H - 20) / im.height); ox = (W - im.width * scale) / 2; oy = (H - im.height * scale) / 2;
    ctx.drawImage(im, ox, oy, im.width * scale, im.height * scale);
    const S = (p: Pt) => ({ x: ox + p.x * scale, y: oy + p.y * scale });
    const md = mode();
    if (md === 'corners') {
      ctx.beginPath(); cur!.corners.forEach((p, i) => { const s = S(p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.closePath();
      ctx.strokeStyle = '#3B82F6'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#3B82F622'; ctx.fill();
      for (const p of cur!.corners) { const s = S(p); ctx.beginPath(); ctx.arc(s.x, s.y, 9, 0, Math.PI * 2); ctx.fillStyle = '#3B82F6cc'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.stroke(); }
    } else if (md === 'trace' && cur!.trace) {
      const t = cur!.trace, k = PX_PER_MM;
      ctx.beginPath(); t.outline.forEach(([x, y], i) => { const s = S({ x: x * k, y: y * k }); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.closePath();
      ctx.strokeStyle = '#22C55E'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = '#22C55E22'; ctx.fill();
      t.holes.forEach((ho, i) => { const s = S({ x: ho.x * k, y: ho.y * k }); ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(5, (ho.d / 2) * k * scale), 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = cur!.off.has(i) ? '#EF4444' : '#fff'; ctx.stroke(); if (cur!.off.has(i)) { ctx.beginPath(); ctx.moveTo(s.x - 5, s.y - 5); ctx.lineTo(s.x + 5, s.y + 5); ctx.stroke(); } });
      if (t.outline.length) { ctx.font = 'bold 13px sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.fillStyle = '#15803D'; const s = S({ x: t.minX * k, y: t.maxY * k }); const lab = `${(t.maxX - t.minX).toFixed(1)} × ${(t.maxY - t.minY).toFixed(1)} mm`; ctx.strokeText(lab, s.x, s.y + 18); ctx.fillText(`${(t.maxX - t.minX).toFixed(1)} × ${(t.maxY - t.minY).toFixed(1)} mm`, s.x, s.y + 18); }
    } else if (md === 'side') {
      const mark = (p: Pt | null, t: string) => { if (!p) return; const s = S(p); ctx.strokeStyle = '#F59E0B'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(s.x, 0); ctx.lineTo(s.x, H); ctx.stroke(); ctx.fillStyle = '#F59E0B'; ctx.font = 'bold 13px sans-serif'; ctx.fillText(t, s.x + 4, s.y - 6); ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, Math.PI * 2); ctx.fill(); };
      mark(cur!.A, '左端'); mark(cur!.B, '右端');
      if (cur!.A && cur!.B) { const a = S(cur!.A), b = S(cur!.B); ctx.strokeStyle = '#F59E0B'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]); }
      cur!.cons.forEach((c, i) => { const a = S({ x: c.r.x, y: c.r.y }); ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 2; ctx.strokeRect(a.x, a.y, c.r.w * scale, c.r.h * scale); ctx.fillStyle = '#22D3EE'; ctx.font = 'bold 12px sans-serif'; ctx.fillText(String(i + 1), a.x + 2, a.y - 4); });
      if (rectStart && rectNow) { const a = S(rectStart), b = S(rectNow); ctx.strokeStyle = '#22D3EE'; ctx.setLineDash([4, 3]); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.setLineDash([]); }
    }
  }
  const toImg = (e: PointerEvent): Pt => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left - ox) / scale, y: (e.clientY - b.top - oy) / scale }; };
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    if (!cur) return; const ip = toImg(e), md = mode();
    if (md === 'corners') {
      let best = -1, bd = 22 / scale;
      cur.corners.forEach((c, i) => { const d = Math.hypot(c.x - ip.x, c.y - ip.y); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { dragCorner = best; cv.setPointerCapture(e.pointerId); }
    } else if (md === 'trace' && cur.trace) {
      const k = PX_PER_MM;
      cur.trace.holes.forEach((ho, i) => { if (Math.hypot(ho.x * k - ip.x, ho.y * k - ip.y) < Math.max(12 / scale, ho.d * k)) { cur!.off.has(i) ? cur!.off.delete(i) : cur!.off.add(i); refreshSide(); } });
      draw();
    } else if (md === 'side') {
      if (e.button === 2) { cur.cons.pop(); refresh(); return; }
      if (!cur.A) { cur.A = ip; refresh(); return; }
      if (!cur.B) { cur.B = ip; refresh(); return; }
      rectStart = ip; rectNow = ip; cv.setPointerCapture(e.pointerId);
    }
  });
  cv.addEventListener('pointermove', e => {
    if (!cur) return;
    if (dragCorner >= 0) { const ip = toImg(e); cur.corners[dragCorner] = { x: Math.min(cur.img.w, Math.max(0, ip.x)), y: Math.min(cur.img.h, Math.max(0, ip.y)) }; draw(); }
    if (rectStart) { rectNow = toImg(e); draw(); }
  });
  cv.addEventListener('pointerup', () => {
    dragCorner = -1;
    if (rectStart && rectNow && cur) {
      const r = { x: Math.min(rectStart.x, rectNow.x), y: Math.min(rectStart.y, rectNow.y), w: Math.abs(rectNow.x - rectStart.x), h: Math.abs(rectNow.y - rectStart.y) };
      rectStart = rectNow = null;
      if (r.w * scale > 3 && r.h * scale > 3) cur.cons.push({ r, kind: 'rect' });
      refresh();
    }
  });
  new ResizeObserver(draw).observe(wrap);

  function refresh() {
    refreshList(); refreshSide();
    const md = mode();
    hint.textContent = md === 'none' ? '左の「写真を追加」から写真を選んでください。1枚目は真上から（紙の上に置いて）、2枚目以降は横からの写真にできます。'
      : md === 'corners' ? '① 紙の四隅の青い丸をドラッグして、用紙の角にぴったり合わせてください（自動で探しています）。合ったら右の「まっすぐにする」。'
      : md === 'trace' ? '② 緑の線が見つけた形、白い丸がネジ穴です。形がずれるときは右の「感度」を調整。穴はクリックで使う／使わないを切り替えられます。'
      : '横からの写真: 基板の「左端」→「右端」の順にクリックし、そのあとコネクタをドラッグで四角く囲みます（右クリックで最後の四角を消す）。';
    draw();
  }

  const body = h('div', { class: 'photo' }, list, h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: '0', gap: '6px' } }, hint, wrap), side);
  wrap.style.flex = '1';
  const m = modal('写真から形を取る', body, { wide: true, onClose: () => { photos.forEach(p => URL.revokeObjectURL(p.url)); (window as any).__photoAdd = null; } });
  (window as any).__photoAdd = add;
  refresh();
  if (preload?.length) add(preload);
  return { add, photos, get cur() { return cur; }, doRectify };
}
