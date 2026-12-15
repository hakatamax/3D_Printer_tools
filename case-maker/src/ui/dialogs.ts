// ダイアログ: 部品ライブラリ・部品の登録・取り込んだ形の使い方
import { h, btn, small, label, bold, modal, labeledNum, labeledSelect, text, cols, row } from './dom';
import { PartDef, PartConnector, allParts, saveUserPart, deleteUserPart, HoleKinds, holeKind, clone } from '../core/model';
import { partShape } from '../core/builder';
import * as G from '../core/poly';

/** 部品を上から見た小さな絵 */
export function partThumb(p: PartDef, w = 90, hgt = 64): HTMLCanvasElement {
  const cv = h('canvas', { width: w * 2, height: hgt * 2, style: { width: w + 'px', height: hgt + 'px' } });
  const c = cv.getContext('2d')!; c.scale(2, 2);
  const s = Math.min((w - 8) / Math.max(1, p.W), (hgt - 8) / Math.max(1, p.D));
  const ox = (w - p.W * s) / 2, oy = (hgt + p.D * s) / 2;
  const P = (x: number, y: number) => [ox + x * s, oy - y * s] as const;
  c.beginPath();
  for (const r of partShape(p)) { r.forEach(([x, y], i) => { const [a, b] = P(x, y); i ? c.lineTo(a, b) : c.moveTo(a, b); }); c.closePath(); }
  c.fillStyle = p.Color || '#2C8A4A'; c.fill(); c.strokeStyle = '#0006'; c.lineWidth = 0.8; c.stroke();
  for (const ho of p.Holes) { const [a, b] = P(ho.X, ho.Y); c.beginPath(); c.arc(a, b, Math.max(1.2, (ho.D / 2) * s), 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); }
  c.fillStyle = '#9CA3AF';
  for (const con of p.Connectors) {
    const k = holeKind(con.Kind), cw = (con.W || k.W) * s, ch = Math.max(3, Math.min(10, (con.H || k.H) * s));
    let x = 0, y = 0, ww = cw, hh = ch;
    if (con.Edge === 'front') { x = ox + con.Pos * s - cw / 2; y = oy - ch / 2; }
    else if (con.Edge === 'back') { x = ox + con.Pos * s - cw / 2; y = oy - p.D * s - ch / 2; }
    else { ww = ch; hh = cw; y = oy - con.Pos * s - cw / 2; x = con.Edge === 'left' ? ox - ch / 2 : ox + p.W * s - ch / 2; }
    c.fillRect(x, y, ww, hh); c.strokeStyle = '#4B5563'; c.strokeRect(x, y, ww, hh);
  }
  return cv;
}

export function partPicker(onPick: (p: PartDef) => void, onNew: () => void) {
  const list = h('div', {});
  const search = h('input', { type: 'text', placeholder: 'さがす（例: pi, esp32, 電池）' });
  const render = () => {
    list.innerHTML = '';
    const q = search.value.trim().toLowerCase();
    const items = allParts().filter(p => !q || (p.Name + p.Category + p.Id).toLowerCase().includes(q));
    const groups = new Map<string, PartDef[]>();
    for (const p of items) { const g = p.BuiltIn ? p.Category : '自分で登録した部品'; groups.set(g, [...(groups.get(g) || []), p]); }
    for (const [g, ps] of groups) {
      list.appendChild(label(g));
      list.appendChild(h('div', { class: 'plist' }, ...ps.map(p => h('div', { class: 'pitem', onclick: () => { m.close(); onPick(p); } }, partThumb(p),
        h('div', {}, h('div', { style: { fontWeight: '600' } }, p.Name), small(`${p.W}×${p.D} mm・ネジ穴${p.Holes.length}・コネクタ${p.Connectors.length}`))))));
    }
    if (!items.length) list.appendChild(small('見つかりません'));
  };
  search.addEventListener('input', render);
  const m = modal('部品ライブラリ', h('div', {}, search, list), { footer: [btn('✏ 新しく登録', () => { m.close(); onNew(); }), btn('閉じる', () => m.close())] });
  m.box.style.width = 'min(820px, 96vw)';
  render(); search.focus();
}

/** 部品の登録・編集。src が組み込み部品ならコピーとして登録 */
export function partEditor(src: PartDef | null, onSaved: (p: PartDef) => void, onDeleted?: () => void) {
  const p: PartDef = src ? clone(src) : { Id: '', Name: '自作の基板', Category: '自作', W: 60, D: 40, Thick: 1.6, CornerR: 0, TopHeight: 10, BottomHeight: 2, Screw: 'M3', Color: '#2C8A4A', Holes: [], Connectors: [], Outline: [] };
  if (src?.BuiltIn) { p.Name += '（コピー）'; p.BuiltIn = false; p.Id = ''; }
  const body = h('div', {}), thumbBox = h('div', { style: { background: '#fff', border: '1px solid #E3E6EB', borderRadius: '8px', display: 'flex', justifyContent: 'center', padding: '6px' } });
  const redrawThumb = () => { thumbBox.innerHTML = ''; thumbBox.appendChild(partThumb(p, 360, 200)); };
  const render = () => {
    body.innerHTML = '';
    body.append(thumbBox, small('上から見た図（手前が Y=0）。コネクタは灰色の四角です。'));
    body.append(h('label', { class: 'field' }, label('名前'), text(p.Name, v => (p.Name = v))));
    const ch = () => redrawThumb();
    body.append(cols(labeledNum('幅 W (mm)', p.W, v => { p.W = v; ch(); }, 1, 256, 0.5), labeledNum('奥行 D (mm)', p.D, v => { p.D = v; ch(); }, 1, 256, 0.5), labeledNum('角R', p.CornerR, v => { p.CornerR = v; ch(); }, 0, 50, 0.5)));
    body.append(cols(labeledNum('基板の厚さ', p.Thick, v => (p.Thick = v), 0, 20, 0.1), labeledNum('上に出る高さ', p.TopHeight, v => (p.TopHeight = v), 0, 250, 0.5), labeledNum('下に出る高さ', p.BottomHeight, v => (p.BottomHeight = v), 0, 50, 0.5)));
    body.append(cols(labeledSelect('ネジ', [['M2', 'M2'], ['M2.5', 'M2.5'], ['M3', 'M3']], p.Screw, v => (p.Screw = v)),
      labeledSelect('色', [['#2C8A4A', '緑'], ['#1B6CA8', '青'], ['#222222', '黒'], ['#C8A050', '茶'], ['#8A8F99', '灰']], p.Color, v => { p.Color = v; ch(); })));
    body.append(small('基板の厚さを 0 にすると、電池やモジュールなどの「かたまり」として扱います（四隅ガイドで固定）。'));
    body.append(bold('ネジ穴（左下が原点, mm）'));
    p.Holes.forEach((ho, i) => body.append(h('div', { class: 'card' }, cols(labeledNum('X', ho.X, v => { ho.X = v; ch(); }, -10, 300, 0.1), labeledNum('Y', ho.Y, v => { ho.Y = v; ch(); }, -10, 300, 0.1), labeledNum('穴の直径', ho.D, v => { ho.D = v; ch(); }, 0.5, 10, 0.1)),
      btn('消す', () => { p.Holes.splice(i, 1); render(); }, 'small danger'))));
    body.append(btn('＋ ネジ穴を追加', () => { p.Holes.push({ X: 3.5, Y: 3.5, D: p.Screw === 'M2' ? 2.2 : p.Screw === 'M2.5' ? 2.75 : 3.2 }); render(); }, 'small'));
    body.append(bold('コネクタ（辺に沿った位置と、基板上面からの高さ）'));
    const kinds: [string, string][] = HoleKinds.filter(k => k.Category === 'コネクタ' || k.Category === '部品').map(k => [k.Key, k.Name]);
    kinds.push(['rect', 'その他（角穴）']);
    p.Connectors.forEach((c: PartConnector, i) => body.append(h('div', { class: 'card' },
      cols(h('label', { class: 'field' }, label('名前'), text(c.Name, v => (c.Name = v))), labeledSelect('種類', kinds, c.Kind, v => { c.Kind = v; ch(); }),
        labeledSelect('辺', [['front', '手前 (Y=0)'], ['back', '奥 (Y=D)'], ['left', '左 (X=0)'], ['right', '右 (X=W)']], c.Edge, v => { c.Edge = v; ch(); })),
      cols(labeledNum('辺の位置', c.Pos, v => { c.Pos = v; ch(); }, -10, 300, 0.1), labeledNum('高さ(中心)', c.Z, v => (c.Z = v), -30, 100, 0.1), labeledNum('はみ出し', c.Overhang, v => (c.Overhang = v), 0, 20, 0.1)),
      c.Kind === 'rect' ? cols(labeledNum('穴の幅', c.W, v => { c.W = v; ch(); }, 0, 200, 0.1), labeledNum('穴の高さ', c.H, v => (c.H = v), 0, 200, 0.1)) : null,
      btn('このコネクタを消す', () => { p.Connectors.splice(i, 1); render(); }, 'small danger'))));
    body.append(btn('＋ コネクタを追加', () => { p.Connectors.push({ Name: 'USB-C', Kind: 'usbc', Edge: 'front', Pos: p.W / 2, Z: 1.6, W: 0, H: 0, Overhang: 0 }); render(); }, 'small'));
    redrawThumb();
  };
  render();
  const foot = [btn('キャンセル', () => m.close()), btn('登録する', () => { saveUserPart(p); m.close(); onSaved(p); }, 'accent')];
  if (src && !src.BuiltIn && onDeleted) foot.unshift(btn('この部品を削除', () => { deleteUserPart(src.Id); m.close(); onDeleted(); }, 'danger'));
  const m = modal(src && !src.BuiltIn ? '部品を編集' : '部品を登録', body, { footer: foot });
  m.box.style.width = 'min(640px, 96vw)';
}

/** 取り込んだ形をどう使うか */
export function useShapeDialog(name: string, size: string, onChoice: (c: 'part' | 'case' | 'pocket') => void) {
  const opt = (k: 'part' | 'case' | 'pocket', t: string, d: string) => h('div', { class: 'course', style: { marginBottom: '8px' }, onclick: () => { m.close(); onChoice(k); } }, h('div', { class: 't' }, t), small(d));
  const m = modal('取り込んだ形の使い方', h('div', {}, bold(name), small(size),
    opt('part', '中身（部品）として箱に入れる', '部品ライブラリにも登録され、次からも使えます'),
    opt('case', 'この形にぴったりのケースを作る', '外形に沿った壁とフタのケース（側面の穴は不可）'),
    opt('pocket', 'この形のくぼみを作る', '四角い箱の中に、物がぴったり収まるくぼみ（中敷き）を作ります')), { footer: [btn('キャンセル', () => m.close())] });
}

export const centeredOutline = (p: PartDef): [number, number][] => p.Outline.length >= 3 ? p.Outline.map(q => [q.X - p.W / 2, q.Y - p.D / 2]) : [[-p.W / 2, -p.D / 2], [p.W / 2, -p.D / 2], [p.W / 2, p.D / 2], [-p.W / 2, p.D / 2]];
export { G, row };
