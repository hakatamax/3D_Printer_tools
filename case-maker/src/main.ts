import './style.css';
import { h, btn, small, label, bold, card, cols, row, labeledNum, labeledSelect, select, check, text, num, modal, alertBox, pickFiles, download, toast, fmt } from './ui/dom';
import { Viewport, Item } from './ui/viewport';
import { NetEditor } from './ui/net';
import { partPicker, partEditor, useShapeDialog, partThumb, centeredOutline } from './ui/dialogs';
import { photoDialog } from './ui/photoDialog';
import { CaseDesign, newDesign, newText, newContent, designFromJson, designToJson, clone, HoleKinds, holeKind, makeHole, getPart, saveUserPart, PartDef, HoleItem, TextItem } from './core/model';
import { build, measure, fitToContents, defaultStandoff, faceName, Faces, BuildResult, Geometry } from './core/builder';
import { layout, stlSet, threeMf, BED } from './core/exporter';
import { toPart, loadMesh, topOutline } from './core/importer';
import * as PhotoCore from './core/photo';
import { Mesh, Frame } from './core/mesh';
import * as Poly from './core/poly';
import { ModelDesign, ShapeItem, ShapeType, newModel, newShape, modelFromJson, buildModel, placed } from './core/shapes';
import { Templates, getTemplate, defaults as tmplDefaults, Template } from './core/templates';
import { ModelEditor } from './ui/modelEditor';
import { showTutorial } from './ui/tutorial';
import { BuiltInParts } from './core/model';

declare const __APP_VERSION__: string;
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
document.title = `ケースメーカー v${VERSION}（3Dプリント用データ作成）`;

// ---------------- 状態 ----------------
const SLOT_DEFAULT = ['#3F7FC4', '#F2F2F2', '#E8A33D', '#D04040'];
let slots: string[] = (() => { try { const s = JSON.parse(localStorage.getItem('casemaker.slots') || 'null'); return Array.isArray(s) && s.length === 4 ? s : SLOT_DEFAULT.slice(); } catch { return SLOT_DEFAULT.slice(); } })();
let D: CaseDesign = newDesign();
let R: BuildResult | null = null;
let Gm: Geometry | null = null;
let tab = 'box';
let mode: 'case' | 'model' = 'case';
let M: ModelDesign = newModel();
let simple = localStorage.getItem('casemaker.simple') !== '0';
let refit = true, exploded = false, showBoards = true, section = false;
let buildTimer = 0;

// ---------------- 画面 ----------------
const panel = h('div', { id: 'panel' });
const tabsEl = h('div', { class: 'tabs' });
const CASE_TABS: [string, string][] = [['box', '箱'], ['content', '中身'], ['holes', '穴'], ['lid', 'フタ'], ['text', '文字'], ['extra', 'おまけ']];
const MODEL_TABS: [string, string][] = [['tmpl', 'テンプレート'], ['items', '形の一覧（足す・削る）']];
const curTabs = () => (mode === 'model' ? MODEL_TABS : CASE_TABS);
const view3d = h('div', { id: 'view3d' });
const netCanvas = h('canvas', { id: 'net' });
const modelCanvas = h('canvas', { id: 'net', style: { display: 'none' } });
const netwrap = h('div', { id: 'netwrap' }, netCanvas, modelCanvas);
const viewbar = h('div', { class: 'viewbar' });
const stage = h('div', { id: 'stage' }, netwrap, view3d);
const info = h('div', { class: 'info' });
const slotBox = h('div', { class: 'slots' });
const simpleChip = h('div', { class: 'chip modechip', onclick: () => setSimple(!simple) });
function setSimple(v: boolean) {
  simple = v; localStorage.setItem('casemaker.simple', v ? '1' : '0');
  if (mode === 'case') { if (!simple && tab === 'easy') tab = 'box'; if (simple) tab = 'easy'; }
  renderTabs(); showTab(tab);
}
const app = h('div', { id: 'app' },
  h('header', {},
    h('div', { class: 'title' }, '📦 ケースメーカー ', h('span', { class: 'ver' }, 'v' + VERSION)),
    btn('はじめから', () => showStart()), btn('開く', () => openFiles()), btn('保存', () => save()), btn('📖 使い方', () => showTutorial(tutorialActions)),
    simpleChip,
    h('div', { class: 'spacer' }), slotBox),
  h('main', {},
    h('div', { id: 'left' }, tabsEl, panel),
    h('div', { id: 'right' }, stage,
      h('footer', {}, info, btn('STL 書き出し', () => exportStl()), btn('3MF（色分け）書き出し', () => export3mf(), 'accent')))));
document.body.appendChild(app);
const dropEl = h('div', { class: 'drop' }, 'ここにファイルを落としてください（写真 / STL / 3MF / .casemk）'); document.body.appendChild(dropEl);
view3d.appendChild(viewbar);
view3d.appendChild(h('div', { class: 'hint3d' }, 'ドラッグで回転・右ドラッグで移動・ホイールで拡大'));
const vp = new Viewport(view3d);
const net = new NetEditor(netCanvas);
const med = new ModelEditor(modelCanvas);
med.onSelect = () => renderItemEditor();
med.onMove = () => { renderItemEditor(); scheduleBuild(true); };
med.onChange = () => { M.Template = M.Template; changed(); };
net.onSelect = () => renderSelEditor();
net.onMove = () => { renderSelEditor(); scheduleBuild(true); };
net.onChange = () => changed();

function renderSlots() {
  slotBox.innerHTML = '';
  slotBox.appendChild(h('span', {}, 'フィラメント色'));
  slots.forEach((c, i) => {
    const inp = h('input', { type: 'color', value: c });
    inp.addEventListener('input', () => { slots[i] = inp.value; localStorage.setItem('casemaker.slots', JSON.stringify(slots)); renderSlots(); updateScene(); net.slotColors = slots; net.draw(); if (tab === 'box' || tab === 'lid' || tab === 'text') renderTab(); });
    slotBox.appendChild(h('label', { class: 'swatch', title: `スロット${i + 1} の色（クリックで変更）。プレビューの色分け用です`, style: { background: c } }, inp));
  });
}
function slotPicker(cur: number, set: (v: number) => void) {
  const box = h('div', { class: 'slotpick' });
  slots.forEach((c, i) => box.appendChild(h('button', { class: 'swatch' + (cur === i + 1 ? ' sel' : ''), style: { background: c }, onclick: () => { set(i + 1); [...box.children].forEach((b, k) => b.classList.toggle('sel', k === i)); } }, String(i + 1))));
  return box;
}

function renderViewbar() {
  viewbar.innerHTML = '';
  const chip = (t: string, on: boolean, f: () => void) => h('div', { class: 'chip' + (on ? ' on' : ''), onclick: f }, t);
  viewbar.append(
    chip('分解表示', exploded, () => { exploded = !exploded; refit = true; updateScene(); renderViewbar(); }),
    chip('断面', section, () => { section = !section; updateScene(); renderViewbar(); }),
    chip('中身を表示', showBoards, () => { showBoards = !showBoards; updateScene(); renderViewbar(); }),
    chip('全体', false, () => vp.fit()));
}

function renderTabs() {
  tabsEl.innerHTML = '';
  simpleChip.textContent = mode === 'case' ? (simple ? '⚙ 詳細設定を開く' : '✨ かんたん表示に戻す') : '';
  simpleChip.style.display = mode === 'case' ? '' : 'none';
  tabsEl.style.display = mode === 'case' && simple ? 'none' : '';
  for (const [k, t] of curTabs()) tabsEl.appendChild(h('div', { class: 'tab' + (k === tab ? ' on' : ''), onclick: () => showTab(k) }, t));
}
function showTab(k: string) {
  if (mode === 'case' && simple) k = 'easy';
  if (mode === 'case' && !simple && k === 'easy') k = 'box';
  if (mode === 'model' && k !== 'tmpl' && k !== 'items') k = M.Template ? 'tmpl' : 'items';
  tab = k; renderTabs(); renderTab();
  const isNet = k === 'holes' || k === 'text' || k === 'items';
  stage.classList.toggle('net', isNet);
  netCanvas.style.display = mode === 'case' ? '' : 'none'; modelCanvas.style.display = mode === 'model' ? '' : 'none';
  viewbar.style.display = '';
  if (k === 'text' && net.selected && !('Text' in net.selected)) net.selected = null;
  if (k === 'holes' && net.selected && 'Text' in net.selected) net.selected = null;
  setTimeout(() => { vp.resize(); vp.fit(); net.draw(); med.draw(); }, 0);
}

// ---------------- 変更 → 作り直し ----------------
function changed(rerender = false) {
  if (rerender) renderTab();
  scheduleBuild();
  try { localStorage.setItem('casemaker.last', JSON.stringify(mode === 'model' ? M : designToJson(D))); } catch { /* 容量オーバーは無視 */ }
}
function scheduleBuild(fast = false) {
  clearTimeout(buildTimer);
  buildTimer = window.setTimeout(rebuild, fast ? 60 : 120);
}
function rebuild() {
  if (mode === 'model') {
    try { R = buildModel(M); } catch (e) { console.error(e); info.innerHTML = ''; info.appendChild(h('span', { class: 'err' }, '形を作れませんでした: ' + (e as Error).message)); return; }
    updateScene(); med.slotColors = slots; med.set(M); renderInfo();
    if (tab === 'items') renderItemEditor();
    return;
  }
  try {
    Gm = measure(D); R = build(D);
  } catch (e) {
    console.error(e); info.innerHTML = ''; info.appendChild(h('span', { class: 'err' }, '形を作れませんでした: ' + (e as Error).message)); return;
  }
  updateScene(); net.slotColors = slots; net.set(Gm, D, R); renderInfo();
  if (tab === 'holes' || tab === 'text') renderSelEditor();
}
function fitsBed(r: BuildResult) {
  let ok = true;
  for (const o of layout(r)) for (const p of o.Parts) {
    const b = p.Mesh.transformed(o.T).bounds();
    if (b.min[0] < -0.01 || b.min[1] < -0.01 || b.max[0] > BED + 0.01 || b.max[1] > BED + 0.01 || b.max[2] > BED) ok = false;
  }
  return ok;
}
function renderInfo() {
  if (!R) return;
  info.innerHTML = '';
  info.appendChild(h('div', {}, h('b', {}, `外形 ${fmt(R.OuterW)} × ${fmt(R.OuterD)} × 高さ ${fmt(R.TotalH)} mm`), mode === 'model' ? '' : `（本体 ${fmt(R.BodyH)}${R.LidH > 0 ? ` / フタ ${fmt(R.LidH)}` : ''}）`));
  const big = Math.max(R.OuterW, R.OuterD) > BED || R.TotalH > BED;
  const fits = !big && fitsBed(R);
  info.appendChild(h('div', { class: big ? 'err' : fits ? 'ok' : 'warn' }, big ? '✗ 造形エリア（256mm）を超えています' : fits ? '✓ 1枚のプレートに収まります（256×256mm）' : '△ 本体とフタは別々に印刷してください'));
  for (const w of R.Warnings) info.appendChild(h('div', { class: 'warn' }, '⚠ ' + w));
}
function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16), r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k);
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}
function updateScene() {
  if (!R) return;
  const items: Item[] = [];
  const ex = exploded ? R.LidH + Math.max(12, R.BodyH * 0.6) : 0;
  for (const p of [...R.Parts].sort((a, b) => +a.IsText - +b.IsText)) {
    let col = slots[Math.min(4, Math.max(1, p.Color)) - 1];
    if (p.Group === 'lid' && !p.IsText && D.LidColor === D.BodyColor) col = shade(col, 0.88);
    items.push({ mesh: p.Mesh, color: col, dz: p.Group === 'lid' ? ex : 0 });
  }
  if (mode === 'model' && tab === 'items')
    for (const s of M.Items.filter(x => x.Op === 'cut')) {
      const m = new Mesh(); m.prism(placed(s, s.Type === 'sphere' ? s.H / 2 : 0), Frame.xy(), s.Z, s.Z + s.H);
      items.push({ mesh: m, color: '#EF4444', opacity: 0.25 });
    }
  if (showBoards && mode === 'case')
    for (const b of R.Boards) {
      const m = new Mesh(); m.prism(b.Region, Frame.xy(), b.Z0, b.Z1 > b.Z0 + 0.05 ? b.Z1 : b.Z0 + Math.max(1, b.TopHeight));
      items.push({ mesh: m, color: b.Color || '#2C8A4A' });
    }
  vp.section = section;
  vp.setItems(items, refit); refit = false;
}

// ---------------- タブ ----------------
const faceItems = (): [string, string][] => Faces.filter(f => !Gm || Gm.Rect || f === 'bottom' || f === 'lid').map(f => [f, faceName(f)]);
function renderTab() {
  panel.innerHTML = '';
  const f = ({ easy: easyTab, box: boxTab, content: contentTab, holes: holesTab, lid: lidTab, text: textTab, extra: extraTab, tmpl: tmplTab, items: itemsTab } as any)[tab] || boxTab;
  panel.appendChild(f());
  if (tab === 'holes' || tab === 'text') renderSelEditor();
}

// ---- かんたん表示（ケース） ----
function easyTab() {
  const p = h('div', {});
  const main = D.Contents.map(c => getPart(c.PartId)).filter(Boolean) as PartDef[];
  p.appendChild(card(
    bold(main.length ? '中に入れるもの' : '箱の大きさ'),
    main.length ? h('div', {}, ...main.map(pt => h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', margin: '4px 0' } }, partThumb(pt, 70, 46), h('div', {}, h('div', { style: { fontWeight: '700' } }, pt.Name), small(`${pt.W}×${pt.D} mm`)))))
      : cols(labeledNum('幅', D.InnerW, v => { D.InnerW = v; refit = true; changed(); }, 5, 250, 1), labeledNum('奥行', D.InnerD, v => { D.InnerD = v; refit = true; changed(); }, 5, 250, 1), labeledNum('高さ', D.InnerH, v => { D.InnerH = v; refit = true; changed(); }, 2, 250, 1)),
    row(btn(main.length ? 'マイコンを変える' : '＋ マイコン・部品を入れる', () => partPicker(pt => { D.Contents = []; addPart(pt); D.Name = pt.Name.split('（')[0].split(' / ')[0] + ' ケース'; changed(true); }, () => partEditor(null, pp => addPart(pp))), 'small'),
      main.length ? btn('＋ もう1つ入れる', () => partPicker(addPart, () => {}), 'small') : null)));
  p.appendChild(labeledSelect('フタ', [['screw', 'ねじ止め（四隅にネジ）'], ['snap', 'はめ込み（パチッと留まる）'], ['slide', 'スライド（横から差し込む）'], ['none', 'フタなし（トレイ）']], D.LidType, v => { D.LidType = v; refit = true; changed(true); }));
  p.appendChild(label('色（CANVAS のスロット）'));
  p.appendChild(cols(h('div', {}, small('本体'), slotPicker(D.BodyColor, v => { D.BodyColor = v; changed(); })), D.LidType !== 'none' ? h('div', {}, small('フタ'), slotPicker(D.LidColor, v => { D.LidColor = v; changed(); })) : null));
  const lidText = D.Texts.find(t => t.Face === 'lid');
  p.appendChild(h('label', { class: 'field' }, label('フタの文字（空にすると文字なし）'), text(lidText?.Text || '', v => {
    const t = D.Texts.find(x => x.Face === 'lid');
    if (!v.trim()) { if (t) D.Texts.splice(D.Texts.indexOf(t), 1); }
    else if (t) t.Text = v; else D.Texts.push(newText({ Face: 'lid', Text: v, Size: Math.max(4, Math.min(10, D.InnerD / 4)), Color: D.LidColor === 2 ? 1 : 2 }));
    changed(true);
  })));
  p.appendChild(label('穴（自動）'));
  p.appendChild(check('通気スリット（左右の壁）', D.QuickVent, v => { D.QuickVent = v; changed(); }));
  p.appendChild(check('配線用の穴（後ろの壁・φ6）', D.QuickCable, v => { D.QuickCable = v; changed(); }));
  if (main.some(pt => pt.Connectors.length)) p.appendChild(small('コネクタ（USB など）の穴は、選んだマイコンに合わせて自動であいています。'));
  p.appendChild(card(bold('つぎは'), small('右下の「3MF（色分け）書き出し」で保存し、ElegooSlicer で開いて印刷できます。'),
    small('穴を足す・位置を細かく変える・仕切りや足を付けるなどは、上の「⚙ 詳細設定を開く」から。'), btn('📖 設計のしかたを見る', () => showTutorial(tutorialActions), 'small')));
  return p;
}

// ---- 一般の形: テンプレート ----
function tmplTab() {
  const p = h('div', {});
  p.appendChild(h('label', { class: 'field' }, label('名前（書き出すファイル名）'), text(M.Name, v => { M.Name = v; changed(); })));
  const t = M.Template ? getTemplate(M.Template.Key) : null;
  if (!t) {
    p.appendChild(card(small('テンプレートを使っていません。「形の一覧」で形を足したり削ったりして作ります。'), btn('テンプレートから選ぶ', () => showStart('model'), 'small')));
    return p;
  }
  const prm = M.Template!.Params;
  p.appendChild(card(h('div', { style: { fontSize: '16px', fontWeight: '700' } }, `${t.Icon} ${t.Name}`), small(t.Desc)));
  const apply = () => { regenTemplate(); changed(); };
  for (const q of t.Params) {
    if (q.type === 'num') p.appendChild(labeledNum(q.label, prm[q.key], v => { prm[q.key] = v; apply(); }, q.min, q.max, q.step, q.step && q.step >= 1 ? 0 : 2));
    else if (q.type === 'text') p.appendChild(h('label', { class: 'field' }, label(q.label), text(prm[q.key], v => { prm[q.key] = v; apply(); }, true)));
    else if (q.type === 'select') p.appendChild(labeledSelect(q.label, q.options!, prm[q.key], v => { prm[q.key] = v; apply(); }));
    else p.appendChild(check(q.label, !!prm[q.key], v => { prm[q.key] = v; apply(); }));
    if (q.hint) p.appendChild(small(q.hint));
  }
  if (t.Params.some(q => q.key === 'tcolor') || true) {
    p.appendChild(label('本体の色（CANVAS のスロット）'));
    p.appendChild(slotPicker(prm.__color || 1, v => { prm.__color = v; apply(); }));
  }
  p.appendChild(card(small('さらに形を足したり、穴をあけたりしたいときは「形の一覧」へ。テンプレートの数値を変えても、自分で足した形はそのまま残ります。'), btn('形の一覧へ →', () => showTab('items'), 'small')));
  return p;
}
function regenTemplate() {
  const t = M.Template ? getTemplate(M.Template.Key) : null; if (!t) return;
  const gen = t.build(M.Template!.Params);
  const col = M.Template!.Params.__color || 1;
  for (const g of gen) if (g.Op === 'add' && g.Color === 1) g.Color = col;
  const firstUser = M.Items.findIndex(i => !i.Template);
  M.Items = [...gen, ...M.Items.filter(i => !i.Template)];
  if (med.selected && med.selected.Template) med.selected = null;
  void firstUser;
}
function startTemplate(t: Template) {
  const m = newModel(t.Name); m.Template = { Key: t.Key, Params: { ...tmplDefaults(t) } };
  M = m; regenTemplate(); loadModel(m);
}

// ---- 一般の形: 一覧と自由編集 ----
const SHAPE_BUTTONS: [ShapeType, string][] = [['box', '□ 箱'], ['cylinder', '○ 円柱'], ['tube', '◎ 筒'], ['sphere', '● 球'], ['cone', '▲ 円すい'], ['polygon', '⬡ 多角形'], ['star', '★ 星'], ['text', 'A 文字'], ['gear', '⚙ 歯車']];
function addShape(type: ShapeType, op: 'add' | 'cut' = 'add') {
  const sel = med.selected;
  const s = newShape({ Type: type, Op: op });
  if (op === 'cut') { s.Name = '穴（' + s.Name + '）'; if (type === 'cylinder') { s.W = s.D = 5; } s.Z = -1; s.H = Math.max(12, R ? R.TotalH + 2 : 12); }
  if (sel) { s.X = sel.X; s.Y = sel.Y; if (op === 'add') s.Z = sel.Z + sel.H; }
  M.Items.push(s); med.selected = s; changed(true);
}
function itemsTab() {
  const p = h('div', {});
  p.appendChild(small('形を「足す」と出っ張り、「削る」と穴やへこみになります。リストの上から順に組み立て、削る形はそれより上の形だけを削ります。右の図でドラッグして動かせます。'));
  p.appendChild(label('形を足す'));
  p.appendChild(h('div', { class: 'kinds' }, ...SHAPE_BUTTONS.map(([t, n]) => btn(n, () => addShape(t)))));
  p.appendChild(label('削る（穴・へこみ）'));
  p.appendChild(h('div', { class: 'kinds' }, btn('○ 丸穴', () => addShape('cylinder', 'cut')), btn('□ 角穴', () => addShape('box', 'cut')), btn('▼ 皿ネジの皿', () => { addShape('cone', 'cut'); const s = med.selected!; s.W = s.D = 3.4; s.R = 7; s.H = 1.8; s.Z = Math.max(0, (R?.TotalH || 3) - 1.8); changed(true); }), btn('A 文字を彫る', () => { addShape('text', 'cut'); const s = med.selected!; s.Z = Math.max(0, (R?.TotalH || 2) - 0.8); s.H = 1; changed(true); })));
  p.appendChild(label(`形の一覧（${M.Items.length}）`));
  const list = h('div', { class: 'itemlist' });
  M.Items.forEach((it, i) => list.appendChild(h('div', { class: 'item' + (it === med.selected ? ' sel' : ''), onclick: () => { med.selected = it; med.draw(); renderTab(); } },
    h('span', { class: 'dot', style: { background: it.Op === 'cut' ? 'transparent' : slots[it.Color - 1], borderColor: it.Op === 'cut' ? '#DC2626' : '#0003' } }),
    h('span', { class: 'nm' }, (it.Op === 'cut' ? '削る: ' : '') + (it.Name || it.Type) + (it.Template ? '（テンプレート）' : '')),
    h('span', { class: 'mini' }, btn('↑', () => { if (i > 0) { [M.Items[i - 1], M.Items[i]] = [M.Items[i], M.Items[i - 1]]; changed(true); } }, 'small'), btn('↓', () => { if (i < M.Items.length - 1) { [M.Items[i + 1], M.Items[i]] = [M.Items[i], M.Items[i + 1]]; changed(true); } }, 'small')))));
  p.appendChild(list);
  p.appendChild(h('div', { id: 'sel' }));
  return p;
}
function renderItemEditor() {
  const host = panel.querySelector('#sel'); if (!host || mode !== 'model') return;
  host.innerHTML = '';
  const s = med.selected;
  [...panel.querySelectorAll('.itemlist .item')].forEach((el, i) => el.classList.toggle('sel', M.Items[i] === s));
  if (!s) { host.appendChild(card(small('形を選ぶと、ここで大きさや位置を変えられます。'))); return; }
  const ch = () => { if (s.Template) { s.Template = false; } changed(); med.draw(); };
  const c = card(
    h('label', { class: 'field' }, label('名前'), text(s.Name, v => { s.Name = v; ch(); renderTab(); })),
    s.Template ? small('テンプレートが作った形です。ここで変えると、自分の形として残ります（テンプレートの数値を変えても上書きされません）。') : null,
    cols(labeledSelect('足す／削る', [['add', '足す'], ['cut', '削る']], s.Op, v => { s.Op = v; ch(); renderTab(); }),
      labeledSelect('形', [['box', '箱'], ['cylinder', '円柱'], ['tube', '筒'], ['sphere', '球'], ['cone', '円すい'], ['polygon', '多角形'], ['star', '星'], ['text', '文字'], ['gear', '歯車'], ['outline', '輪郭（取り込み）']], s.Type, v => { s.Type = v; ch(); renderItemEditor(); })),
    s.Type === 'text' ? h('label', { class: 'field' }, label('文字'), text(s.Text || '', v => { s.Text = v; ch(); }, true)) : null,
    s.Type === 'text' ? cols(labeledNum('文字の大きさ', s.W, v => { s.W = s.D = v; ch(); }, 1, 200, 0.5), labeledSelect('フォント', [['', '標準（ゴシック）'], ['Yu Mincho', '明朝体'], ['Meiryo', 'メイリオ'], ['Arial Black', 'Arial Black'], ['Impact', 'Impact']], s.Font || '', v => { s.Font = v; ch(); }), h('div', { class: 'field' }, label('太さ'), check('太字', s.Bold !== false, v => { s.Bold = v; ch(); })))
      : s.Type === 'gear' ? cols(labeledNum('モジュール', s.W, v => { s.W = s.D = v; ch(); }, 0.3, 5, 0.1), labeledNum('歯数', s.Sides, v => { s.Sides = Math.round(v); ch(); }, 6, 150, 1, 0))
      : cols(labeledNum(s.Type === 'cylinder' || s.Type === 'sphere' || s.Type === 'cone' || s.Type === 'tube' ? '直径（横）' : '幅', s.W, v => { s.W = v; ch(); }, 0.2, 256, 0.5), labeledNum(s.Type === 'cylinder' || s.Type === 'sphere' || s.Type === 'cone' || s.Type === 'tube' ? '直径（縦）' : '奥行', s.D, v => { s.D = v; ch(); }, 0.2, 256, 0.5)),
    cols(labeledNum('高さ（厚さ）', s.H, v => { s.H = v; ch(); }, 0.1, 256, 0.5), labeledNum('床からの位置 Z', s.Z, v => { s.Z = v; ch(); }, -50, 256, 0.5), labeledNum('回転 (°)', s.Rot, v => { s.Rot = v; ch(); }, -360, 360, 15, 0)),
    cols(labeledNum('位置 X', s.X, v => { s.X = v; ch(); }, -256, 256, 0.5), labeledNum('位置 Y', s.Y, v => { s.Y = v; ch(); }, -256, 256, 0.5),
      s.Type === 'box' ? labeledNum('角の丸み', s.R, v => { s.R = v; ch(); }, 0, 100, 0.5) : s.Type === 'cone' ? labeledNum('上の直径', s.R, v => { s.R = v; ch(); }, 0, 256, 0.5) : s.Type === 'tube' ? labeledNum('内径', s.R, v => { s.R = v; ch(); }, 0, 256, 0.5) : (s.Type === 'polygon' || s.Type === 'star') ? labeledNum('角の数', s.Sides, v => { s.Sides = Math.round(v); ch(); }, 3, 60, 1, 0) : null),
    s.Op === 'add' ? h('div', {}, label('色（CANVAS のスロット）'), slotPicker(s.Color, v => { s.Color = v; ch(); renderTab(); })) : null,
    row(btn('床に置く', () => { s.Z = 0; ch(); renderItemEditor(); }, 'small'), btn('中心へ', () => { s.X = 0; s.Y = 0; ch(); renderItemEditor(); }, 'small'),
      btn('複製', () => { const c2 = { ...s, Id: newShape({ Type: s.Type }).Id, X: s.X + 5, Y: s.Y + 5, Template: false, Points: s.Points ? s.Points.slice() : undefined }; M.Items.push(c2); med.selected = c2; changed(true); }, 'small'),
      btn('削除', () => { M.Items.splice(M.Items.indexOf(s), 1); med.selected = null; changed(true); }, 'small danger')));
  host.appendChild(c);
}

function boxTab() {
  const p = h('div', {});
  p.appendChild(h('label', { class: 'field' }, label('名前（書き出すファイル名）'), text(D.Name, v => { D.Name = v; changed(); })));
  p.appendChild(labeledSelect('ケースの形', [['rect', '四角（角を丸められます）'], ['round', '丸・だ円'], ['hex', '六角形'], ['outline', '写真・取り込みの形']], D.Shape, v => {
    if (v === 'outline' && D.Outline.length < 3) { alertBox('形がありません', '「中身」タブの「写真から」か「STL/3MF 取り込み」で形を取ってから選んでください。'); renderTab(); return; }
    D.Shape = v; refit = true; changed(true);
  }));
  if (D.Shape === 'outline') {
    p.appendChild(small(`写真・取り込みの形（${D.Outline.length} 点）の内側にぴったりのケースを作ります。側面の穴は作れません。`));
    p.appendChild(labeledNum('内側の高さ (mm)', D.InnerH, v => { D.InnerH = v; changed(); }, 2, 250, 1));
  } else {
    p.appendChild(label(D.Shape === 'hex' ? '内側の大きさ (mm)  対角 × ― × 高さ' : '内側の大きさ (mm)  幅 × 奥行 × 高さ'));
    p.appendChild(cols(num(D.InnerW, v => { D.InnerW = v; refit = true; changed(); }, 5, 250, 1), num(D.InnerD, v => { D.InnerD = v; refit = true; changed(); }, 5, 250, 1), num(D.InnerH, v => { D.InnerH = v; refit = true; changed(); }, 2, 250, 1)));
  }
  if (D.Contents.length) p.appendChild(btn('📐 中身に合わせて大きさを決める', () => { fitToContents(D); refit = true; changed(true); }, 'block'));
  p.appendChild(cols(labeledNum('壁の厚さ', D.Wall, v => { D.Wall = v; changed(); }, 0.8, 10, 0.2), labeledNum('底の厚さ', D.Floor, v => { D.Floor = v; changed(); }, 0.6, 10, 0.2), D.Shape === 'rect' ? labeledNum('外側の角の丸み R', D.Corner, v => { D.Corner = v; changed(); }, 0, 50, 0.5) : null));
  p.appendChild(labeledSelect('はめあいのすき間（フタ・スライドなど）', [[0.1, '0.1 mm（きつめ）'], [0.2, '0.2 mm（標準）'], [0.3, '0.3 mm（ゆるめ）'], [0.4, '0.4 mm（かなりゆるめ）']], D.Clearance, v => { D.Clearance = v; changed(); }));
  p.appendChild(label('本体の色（CANVAS のスロット番号）'));
  p.appendChild(slotPicker(D.BodyColor, v => { D.BodyColor = v; changed(); }));
  p.appendChild(card(bold('ヒント'), small('・中に基板を入れるなら「中身」タブで部品を選ぶと、支柱とコネクタの穴が自動でできます'), small('・穴は「穴」タブ、フタの形は「フタ」タブ、文字（2色）は「文字」タブで'), small('・Centauri Carbon 2 の造形エリアは 256×256×256 mm です')));
  return p;
}

function addPart(part: PartDef) {
  const c = newContent({ PartId: part.Id, Standoff: defaultStandoff(part), Fastener: part.Holes.length ? 'tap' : 'none' });
  if (D.Contents.length) { const g = measure(D); c.X = g.Wi / 2 + part.W / 2 + 4; }
  D.Contents.push(c); fitToContents(D); refit = true; changed(true);
}
function contentTab() {
  const p = h('div', {});
  p.appendChild(small('中に入れる基板・電池などを追加すると、ネジ穴の位置に支柱を立て、コネクタの位置に穴をあけます。ネジ穴が無いものは四隅のガイドで固定します。'));
  p.appendChild(row(btn('＋ 部品ライブラリから追加', () => partPicker(addPart, () => partEditor(null, pp => addPart(pp))), 'accent'), btn('📷 写真から', () => openPhoto()), btn('✏ 新規登録', () => partEditor(null, pp => addPart(pp)))));
  p.appendChild(row(btn('STL / 3MF を取り込む', async () => { const f = await pickFiles('.stl,.3mf', false); if (f[0]) importModel(f[0]); })));
  D.Contents.forEach((c, i) => {
    const part = getPart(c.PartId);
    if (!part) { p.appendChild(card(small(`見つからない部品: ${c.PartId}`), btn('外す', () => { D.Contents.splice(i, 1); changed(true); }, 'small danger'))); return; }
    const k = card(
      h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, partThumb(part, 80, 56), h('div', { style: { flex: '1' } }, h('div', { style: { fontWeight: '700' } }, part.Name), small(`${part.W}×${part.D} mm・${part.Holes.length ? 'ネジ ' + part.Screw : 'ネジ穴なし'}${c.Rot ? `・${c.Rot}°回転` : ''}`))),
      part.Note ? small('💡 ' + part.Note) : null,
      cols(labeledNum('位置 X', c.X, v => { c.X = v; changed(); }, -200, 200, 0.5), labeledNum('位置 Y', c.Y, v => { c.Y = v; changed(); }, -200, 200, 0.5), labeledSelect('回転', [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], c.Rot, v => { c.Rot = v; changed(); })),
      cols(labeledNum('支柱の高さ', c.Standoff, v => { c.Standoff = v; changed(); }, 0, 60, 0.5), labeledSelect('固定のしかた', [['tap', 'ネジ（タッピング）'], ['insert', '熱圧入インサート'], ['pin', '差し込みピン（ネジなし）'], ['none', '支柱なし']], c.Fastener, v => { c.Fastener = v; changed(); })),
      check('四隅のガイドで固定する', c.Guides, v => { c.Guides = v; changed(); }),
      part.Connectors.length ? label('コネクタの穴（チェックを外すと穴をあけない）') : null,
      ...part.Connectors.map((con, ci) => check(`${con.Name}（${faceName(con.Edge)}の辺）`, !c.DisabledConnectors.includes(String(ci)), v => { c.DisabledConnectors = c.DisabledConnectors.filter(x => x !== String(ci)); if (!v) c.DisabledConnectors.push(String(ci)); changed(); })),
      row(btn(part.BuiltIn ? 'この部品をコピーして編集' : 'この部品を編集', () => partEditor(part, pp => { c.PartId = pp.Id; changed(true); }, () => changed(true)), 'small'), btn('外す', () => { D.Contents.splice(i, 1); changed(true); }, 'small danger')));
    p.appendChild(k);
  });
  if (D.Contents.length) p.appendChild(btn('📐 中身に合わせて箱の大きさを決める', () => { fitToContents(D); refit = true; changed(true); }, 'block'));
  return p;
}

function holesTab() {
  const p = h('div', {});
  p.appendChild(small('右の図で面をクリックして選び、下のボタンで穴を追加。穴はドラッグで動かせます（矢印キーで 0.5mm、Shift で 5mm、Delete で削除）。'));
  p.appendChild(labeledSelect('穴を追加する面', faceItems(), net.activeFace, v => { net.activeFace = v; net.draw(); }));
  const cats = [...new Set(HoleKinds.map(k => k.Category))];
  for (const cat of cats) {
    p.appendChild(label(cat));
    p.appendChild(h('div', { class: 'kinds' }, ...HoleKinds.filter(k => k.Category === cat).map(k => btn(k.Name, () => addHole(k.Key)))));
  }
  p.appendChild(h('div', { id: 'sel' }));
  return p;
}
function addHole(key: string) {
  if (!Gm) return;
  let face = net.activeFace;
  if (!Gm.Rect && face !== 'bottom' && face !== 'lid') face = 'lid';
  const [len, hh] = Gm.faceSize(face);
  const v = face === 'bottom' || face === 'lid' ? hh / 2 : Gm.F + (Gm.Hs - Gm.F) / 2;
  const hole = makeHole(key, face, len / 2, v);
  D.Holes.push(hole); net.selected = hole; changed(); renderSelEditor();
}
function renderSelEditor() {
  const host = panel.querySelector('#sel'); if (!host) return;
  host.innerHTML = '';
  const sel = net.selected;
  if (tab === 'holes') {
    if (!sel || !('Kind' in sel)) { host.appendChild(card(small('穴を選ぶと、ここで大きさや位置を細かく変えられます。'))); return; }
    const s = sel as HoleItem;
    const c = card(bold(`${faceName(s.Face)}の面: ${s.Label || holeKind(s.Kind).Name}`));
    if (s.Auto && s.AutoKey?.startsWith('q:')) {
      c.append(small('「かんたん設定」で付けた穴です。'), btn('この穴をやめる', () => { if (s.AutoKey === 'q:vent') D.QuickVent = false; else D.QuickCable = false; net.selected = null; changed(); renderSelEditor(); }, 'small danger'));
    } else if (s.Auto) {
      c.append(small('部品のコネクタから自動であけた穴です。位置は部品に合わせて決まります。'), small(`中心 ${fmt(s.U)}, ${fmt(s.V)} mm / 大きさ ${fmt(s.W)} × ${fmt(s.H)} mm`),
        row(btn('手動の穴にする', () => { const [ci, k] = s.AutoKey!.split(':'); D.Contents[+ci].DisabledConnectors.push(k); const cp: HoleItem = { Face: s.Face, Kind: s.Kind, U: s.U, V: s.V, W: s.W, H: s.H, Shape: s.Shape, Rotation: s.Rotation, Count: s.Count, Pitch: s.Pitch, Label: s.Label }; D.Holes.push(cp); net.selected = cp; changed(); renderSelEditor(); }, 'small'),
          btn('この穴をなくす', () => { const [ci, k] = s.AutoKey!.split(':'); D.Contents[+ci].DisabledConnectors.push(k); net.selected = null; changed(); renderSelEditor(); }, 'small danger')));
    } else {
      c.append(cols(labeledNum('中心 横 (mm)', s.U, v => { s.U = v; changed(); }, -50, 300, 0.5), labeledNum('中心 縦 (mm)', s.V, v => { s.V = v; changed(); }, -50, 300, 0.5)),
        cols(labeledNum('幅', s.W, v => { s.W = v; changed(); }, 0.5, 250, 0.1), labeledNum('高さ', s.H, v => { s.H = v; changed(); }, 0.5, 250, 0.1), labeledSelect('形', [['round', '丸'], ['rect', '四角'], ['roundrect', '角丸四角'], ['pill', '長丸']], s.Shape, v => { s.Shape = v; changed(); })),
        cols(labeledNum('並べる数', s.Count, v => { s.Count = Math.round(v); changed(); }, 1, 60, 1, 0), labeledNum('間隔', s.Pitch, v => { s.Pitch = v; changed(); }, 0.5, 100, 0.5), labeledSelect('向き', [[0, '横に並ぶ'], [90, '縦に並ぶ']], s.Rotation, v => { s.Rotation = v; changed(); })),
        row(btn('複製', () => { const cp = { ...s, U: s.U + s.W + 4 }; D.Holes.push(cp); net.selected = cp; changed(); renderSelEditor(); }, 'small'), btn('削除', () => { D.Holes.splice(D.Holes.indexOf(s), 1); net.selected = null; changed(); renderSelEditor(); }, 'small danger')));
    }
    host.appendChild(c);
  } else if (tab === 'text') {
    if (!sel || !('Text' in sel)) { host.appendChild(card(small('右の図で文字をクリックして選び、ドラッグで位置を変えられます。'))); return; }
    const t = sel as TextItem;
    const c = card(
      labeledSelect('入れる面', faceItems(), t.Face, v => { t.Face = v; t.U = t.V = null; changed(); }),
      h('label', { class: 'field' }, label('文字（改行で複数行）'), text(t.Text, v => { t.Text = v; changed(); }, true)),
      cols(labeledNum('大きさ (mm)', t.Size, v => { t.Size = v; changed(); }, 2, 100, 0.5), labeledNum('回転 (°)', t.Rotation, v => { t.Rotation = v; changed(); }, -360, 360, 5, 0)),
      cols(labeledSelect('フォント', [['', '標準（ゴシック）'], ['Yu Mincho', '明朝体'], ['Meiryo', 'メイリオ'], ['Arial Black', 'Arial Black'], ['Impact', 'Impact'], ['Consolas', 'Consolas（等幅）']], t.Font, v => { t.Font = v; changed(); }), h('div', { class: 'field' }, label('太さ'), check('太字', t.Bold, v => { t.Bold = v; changed(); }))),
      labeledSelect('入れ方', [['inlay', '埋め込み（表面フラット・2色）'], ['engrave', '彫り込み（へこませる）'], ['emboss', '浮き出し（出っ張らせる）']], t.Mode, v => { t.Mode = v; changed(true); }),
      labeledNum('深さ・高さ (mm)', t.Depth, v => { t.Depth = v; changed(); }, 0.2, 5, 0.1),
      t.Mode !== 'engrave' ? h('div', {}, label('文字の色（CANVAS のスロット番号）'), slotPicker(t.Color, v => { t.Color = v; changed(); net.draw(); })) : null,
      row(btn('面の中央へ', () => { t.U = t.V = null; changed(); renderSelEditor(); }, 'small'), btn('削除', () => { D.Texts.splice(D.Texts.indexOf(t), 1); net.selected = null; changed(); renderSelEditor(); }, 'small danger')));
    host.appendChild(c);
  }
}

function lidTab() {
  const p = h('div', {});
  p.appendChild(labeledSelect('フタの種類', [['screw', 'ねじ止め（四隅にネジ）'], ['snap', 'はめ込み（パチッと留まる）'], ['slide', 'スライド（横から差し込む）'], ['none', 'フタなし（トレイ）']], D.LidType, v => { D.LidType = v; refit = true; changed(true); }));
  if (D.LidType === 'none') { p.appendChild(small('フタを作りません。')); return p; }
  p.appendChild(cols(labeledNum('フタの厚さ', D.LidThick, v => { D.LidThick = v; changed(); }, 1, 10, 0.2), D.LidType !== 'slide' ? labeledNum('内側のツメの深さ', D.LipHeight, v => { D.LipHeight = v; changed(); }, 0, 20, 0.5) : null, D.LidType !== 'slide' ? labeledNum('ツメの厚さ', D.LipThick, v => { D.LipThick = v; changed(); }, 0.8, 5, 0.1) : null));
  if (D.LidType === 'screw') {
    p.appendChild(cols(labeledSelect('ネジ', [['M2', 'M2'], ['M2.5', 'M2.5'], ['M3', 'M3']], D.LidScrew, v => { D.LidScrew = v; changed(); }), labeledSelect('ネジ受け', [['tap', 'タッピング'], ['insert', '熱圧入インサート']], D.LidFastener, v => { D.LidFastener = v; changed(); })));
    p.appendChild(small('フタ側はネジの頭が沈む座ぐり付きの穴になります。'));
  } else if (D.LidType === 'snap') p.appendChild(small('フタのツメの出っ張りが、本体の内側のみぞにパチッとはまります。壁は 1.2mm 以上にしてください。固いときは「箱」タブのすき間を広げます。'));
  else if (D.LidType === 'slide') p.appendChild(small('前の面から横に差し込むフタです。フタの手前に指をかけるみぞが付きます。'));
  p.appendChild(label('フタの色（CANVAS のスロット番号）'));
  p.appendChild(slotPicker(D.LidColor, v => { D.LidColor = v; changed(); }));
  p.appendChild(card(small('フタは裏返して（外側の面を下にして）印刷するように並べて書き出します。文字を「埋め込み」にすると、表面がフラットなまま2色になります。')));
  return p;
}

function textTab() {
  const p = h('div', {});
  p.appendChild(small('フタや側面に文字を入れられます。「埋め込み」にすると表面は平らなまま、文字だけ別の色（2色目）で印刷されます。'));
  p.appendChild(btn('＋ 文字を追加', () => { const face = Gm && !Gm.Rect && net.activeFace !== 'bottom' ? 'lid' : net.activeFace; const t = newText({ Face: face, Color: D.BodyColor === 2 ? 1 : 2 }); D.Texts.push(t); net.selected = t; changed(); renderSelEditor(); }, 'accent block'));
  p.appendChild(h('div', { id: 'sel' }));
  return p;
}

function extraTab() {
  const p = h('div', {});
  p.appendChild(bold('仕切り（小物入れ）'));
  p.appendChild(cols(labeledNum('縦の仕切り', D.DividersX, v => { D.DividersX = Math.round(v); changed(); }, 0, 20, 1, 0), labeledNum('横の仕切り', D.DividersY, v => { D.DividersY = Math.round(v); changed(); }, 0, 20, 1, 0)));
  p.appendChild(small('箱の中を等分に区切ります。'));
  p.appendChild(h('div', { class: 'sep' }));
  p.appendChild(bold('取り付け・足'));
  p.appendChild(check('壁にネジ留めする耳を付ける（左右）', D.MountTabs, v => { D.MountTabs = v; refit = true; changed(); }));
  p.appendChild(check('底にゴム足用のくぼみ（φ10・深さ0.8）', D.FeetRecess, v => { D.FeetRecess = v; changed(); }));
  p.appendChild(h('div', { class: 'sep' }));
  p.appendChild(bold('くぼみ（物をぴったり収める）'));
  p.appendChild(small('物の形にぴったりのくぼみ（スポンジの型のような中敷き）を作ります。写真か STL/3MF から形を取ってください。'));
  p.appendChild(row(btn('📷 写真から', () => openPhoto()), btn('STL / 3MF から', async () => { const f = await pickFiles('.stl,.3mf', false); if (f[0]) importModel(f[0]); })));
  D.Pockets.forEach((pk, i) => p.appendChild(card(bold(pk.Name),
    cols(labeledNum('位置 X', pk.X, v => { pk.X = v; changed(); }, -200, 200, 0.5), labeledNum('位置 Y', pk.Y, v => { pk.Y = v; changed(); }, -200, 200, 0.5), labeledNum('回転', pk.Rot, v => { pk.Rot = v; changed(); }, -360, 360, 15, 0)),
    cols(labeledNum('深さ', pk.Depth, v => { pk.Depth = v; changed(); }, 1, 200, 0.5), labeledNum('すき間', pk.Clearance, v => { pk.Clearance = v; changed(); }, 0, 3, 0.1)),
    check('指を入れるくぼみ', pk.FingerNotch, v => { pk.FingerNotch = v; changed(); }),
    btn('削除', () => { D.Pockets.splice(i, 1); changed(true); }, 'small danger'))));
  return p;
}

// ---------------- 写真・取り込み ----------------
function applyShapeChoice(choice: 'part' | 'case' | 'pocket', part: PartDef) {
  const oc = centeredOutline(part), height = part.TopHeight;
  if (choice === 'case') {
    D.Shape = 'outline';
    const off = Poly.offset(Poly.fromPoints(oc), Math.max(0.3, D.Clearance + 0.2));
    const big = [...off].sort((a, b) => Math.abs(Poly.ringArea(b)) - Math.abs(Poly.ringArea(a)))[0] || [];
    D.Outline = big.map(([x, y]) => ({ X: +x.toFixed(3), Y: +y.toFixed(3) }));
    D.InnerH = Math.round((height + 2) * 10) / 10;
    if (D.LidType === 'screw' || D.LidType === 'slide') D.LidType = 'snap';
    refit = true; showTab('box'); changed();
  } else if (choice === 'pocket') {
    const pk = { Name: part.Name, Outline: oc.map(([x, y]) => ({ X: x, Y: y })), X: 0, Y: 0, Rot: 0, Depth: Math.round(Math.min(height, 30) * 0.6 * 10) / 10, Clearance: 0.5, FingerNotch: true };
    D.Pockets.push(pk);
    const b = Poly.bounds(Poly.fromPoints(oc));
    D.InnerW = Math.max(D.InnerW, Math.round(b.right - b.left + 24)); D.InnerD = Math.max(D.InnerD, Math.round(b.bottom - b.top + 12)); D.InnerH = Math.max(D.InnerH, Math.round(pk.Depth + 8));
    refit = true; showTab('extra'); changed();
  } else {
    saveUserPart(part); addPart(part); showTab('content');
  }
}
function openPhoto(files?: File[]) { photoDialog(r => applyShapeChoice(r.choice, r.part), files); }
async function importModel(f: File) {
  try {
    const part = toPart(f.name, new Uint8Array(await f.arrayBuffer()));
    useShapeDialog(part.Name, `${part.W} × ${part.D} × 高さ ${part.TopHeight} mm`, c => applyShapeChoice(c, part));
  } catch (e) { alertBox('取り込めませんでした', (e as Error).message); }
}

// ---------------- ファイル ----------------
function loadDesign(d: CaseDesign) { mode = 'case'; D = d; net.selected = null; refit = true; showTab(simple ? 'easy' : 'box'); changed(); }
function loadModel(m: ModelDesign) { mode = 'model'; M = m; med.selected = null; refit = true; showTab(m.Template ? 'tmpl' : 'items'); changed(); }
async function openFiles(files?: File[]) {
  files = files || await pickFiles('.casemk,.json,.stl,.3mf,image/*', true);
  const imgs = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name));
  if (imgs.length) openPhoto(imgs);
  for (const f of files) {
    if (/\.(casemk|json)$/i.test(f.name)) {
      try {
        const o = JSON.parse(await f.text());
        if ((o.Design || o).Kind === 'model') { loadModel(modelFromJson(o.Design || o)); closeStart(); continue; }
        const d = designFromJson(o.Design || o);
        for (const p of (o.Parts || []) as PartDef[]) if (!getPart(p.Id)) saveUserPart({ ...p });
        loadDesign(d); closeStart();
      } catch (e) { alertBox('開けませんでした', (e as Error).message); }
    } else if (/\.(stl|3mf)$/i.test(f.name)) { closeStart(); importModel(f); }
  }
}
const safeName = () => ((mode === 'model' ? M.Name : D.Name) || 'case').replace(/[\\/:*?"<>|]/g, '_');
function save() {
  if (mode === 'model') { download(safeName() + '.casemk', JSON.stringify({ Design: M }, null, 2), 'application/json'); return; }
  const parts = D.Contents.map(c => getPart(c.PartId)).filter(p => p && !p.BuiltIn);
  download(safeName() + '.casemk', JSON.stringify({ Design: designToJson(D), Parts: parts }, null, 2), 'application/json');
}
function exportStl() {
  if (!R) return;
  const files = stlSet(safeName(), R);
  files.forEach((f, i) => setTimeout(() => download(f.name, f.data, 'model/stl'), i * 400));
  alertBox('書き出しました', '次のファイルを作りました:\n' + files.map(f => '・' + f.name).join('\n') + '\n\n色ごとに分かれているときは、スライサーで全部まとめて読み込み「1つのオブジェクトにしますか？」で「はい」を選ぶと色分けできます。\n（複数ファイルのダウンロードをブラウザが確認してきたら「許可」してください）');
}
function export3mf() {
  if (!R) return;
  download(safeName() + '.3mf', threeMf(R, (mode === 'model' ? M.Name : D.Name) || 'Case'), 'model/3mf');
  toast('3MF を書き出しました。ElegooSlicer で開くと、部品ごとにフィラメントの番号が付いています。');
  if (R.Warnings.length && mode === 'model') toast(R.Warnings[0]);
}

// ---------------- はじめの画面 ----------------
let startModal: { close: () => void } | null = null;
function closeStart() { startModal?.close(); startModal = null; }
function demo(name: string) {
  let d = newDesign();
  if (name === 'slide') { Object.assign(d, { Name: '小物入れ', LidType: 'slide', InnerW: 110, InnerD: 70, InnerH: 25, DividersX: 2, DividersY: 1 }); d.Texts.push(newText({ Face: 'lid', Text: 'PARTS', Size: 10, Color: 4 })); }
  else {
    d.Name = 'Pi Zero ケース'; d.Contents.push(newContent({ PartId: 'rpi-zero2w', Standoff: 3 })); fitToContents(d);
    d.Texts.push(newText({ Face: 'lid', Text: 'MY SENSOR', Size: 6, Color: 2 }));
    d.Holes.push(makeHole('led3', 'back', 20, 8));
    const vent = makeHole('vent', 'lid', d.InnerW / 2 + 2, 9); vent.Count = 8; vent.H = 6; vent.Pitch = 4; d.Holes.push(vent);
  }
  return d;
}
const QUICK_BOARDS = ['rpi-zero2w', 'rpi-pico', 'rpi-5', 'rpi-4b', 'arduino-uno', 'arduino-uno-r4', 'arduino-nano', 'arduino-mega', 'esp32-devkitc', 'esp32-s3-devkitc', 'esp32-c3-supermini', 'xiao', 'esp32-cam', 'd1-mini', 'rp2040-zero', 'microbit-v2'];
function quickCase(pt: PartDef) {
  const d = newDesign(); d.Name = pt.Name.split('（')[0].split(' / ')[0] + ' ケース';
  d.LidType = pt.Thick > 0 && pt.W >= 40 ? 'screw' : 'snap';
  const c = newContent({ PartId: pt.Id, Standoff: defaultStandoff(pt), Fastener: pt.Holes.length ? 'tap' : 'none' });
  d.Contents.push(c); fitToContents(d); if (d.LidType === 'snap') d.Wall = Math.max(d.Wall, 1.6);
  if (!simple) setSimple(true);
  loadDesign(d);
}
const tutorialActions = {
  quickCase: () => { closeStart(); const pt = getPart('rpi-zero2w'); if (pt) quickCase(pt); },
  template: (k: string) => { closeStart(); const t = getTemplate(k); if (t) startTemplate(t); },
  blank: () => { closeStart(); loadModel(Object.assign(newModel('自由な形'), { Items: [newShape({ Type: 'box', W: 40, D: 30, H: 6, R: 3 })] })); },
  detail: () => setSimple(false),
  showTab: (k: string) => showTab(k),
};
function showStart(focus: 'case' | 'model' | null = null) {
  closeStart();
  const boards = QUICK_BOARDS.map(id => BuiltInParts.find(p => p.Id === id)).filter(Boolean) as PartDef[];
  const tile = (thumb: Node, t: string, sub: string, f: () => void) => h('div', { class: 'tile', onclick: () => { closeStart(); f(); } }, thumb, h('div', { class: 't' }, t), sub ? small(sub) : null);
  const last = localStorage.getItem('casemaker.last');
  const sec = (title: string, desc: string, ...k: Node[]) => h('div', { class: 'startsec' }, h('div', { class: 'sectitle' }, title), small(desc), ...k);
  const caseSec = sec('🔌 電子工作のケース', 'マイコンを選ぶだけでケースができます（支柱・USB などの穴は自動）。',
    h('div', { class: 'tiles' }, ...boards.map(pt => tile(partThumb(pt, 72, 46), pt.Name.split('（')[0].replace('Raspberry Pi', 'Pi').replace('Model ', ''), `${pt.W}×${pt.D}`, () => quickCase(pt))),
      tile(h('div', { class: 'ico' }, '🧩'), 'ほかの部品・自分の部品', '', () => { loadDesign(newDesign()); setSimple(true); partPicker(pt => { D.Contents = []; addPart(pt); D.Name = pt.Name.split('（')[0] + ' ケース'; changed(true); }, () => partEditor(null, pp => addPart(pp))); }),
      tile(h('div', { class: 'ico' }, '📐'), '空の箱（大きさを入れる）', '', () => loadDesign(newDesign()))));
  const modelSec = sec('🧊 いろいろな形', 'テンプレートを選んで数値を変えるだけ。あとから形を足したり削ったりもできます。',
    h('div', { class: 'tiles' }, ...Templates.map(t => tile(h('div', { class: 'ico' }, t.Icon), t.Name, '', () => startTemplate(t))),
      tile(h('div', { class: 'ico' }, '✏'), '白紙から自由に作る', '', () => tutorialActions.blank())));
  const body = h('div', {},
    focus === 'model' ? modelSec : caseSec, focus === 'model' ? caseSec : modelSec,
    sec('📷 そのほか', '', row(btn('📷 写真から形を取る', () => { closeStart(); loadDesign(newDesign()); openPhoto(); }), btn('📂 ファイルを開く（.casemk / STL / 3MF）', () => openFiles()),
      last ? btn('↩ 前回の続き', () => { closeStart(); try { const o = JSON.parse(last); if (o.Kind === 'model') loadModel(modelFromJson(o)); else loadDesign(designFromJson(o)); } catch { /* */ } }) : null,
      btn('📖 使い方（チュートリアル）', () => { closeStart(); showTutorial(tutorialActions); }))));
  startModal = modal('何を作りますか？', body);
  (startModal as any).box.style.width = 'min(980px, 97vw)';
}

// ---------------- ドラッグ＆ドロップ ----------------
let dragDepth = 0;
window.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; dropEl.classList.add('on'); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropEl.classList.remove('on'); } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; dropEl.classList.remove('on');
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  const photoAdd = (window as any).__photoAdd;
  if (photoAdd) { photoAdd(files.filter(f => /^image\//.test(f.type))); return; }
  closeStart(); openFiles(files);
});

// ---------------- 起動 ----------------
renderSlots(); renderViewbar(); renderTabs();
const q = new URLSearchParams(location.hash.slice(1));
if (q.get('simple')) simple = q.get('simple') === '1';
if (q.get('demo')) {
  if (q.get('demo') === 'quick') quickCase(getPart(q.get('board') || 'rpi-zero2w')!);
  else { loadDesign(demo(q.get('demo')!)); }
  if (q.get('tab')) { if (q.get('simple') !== '1') { simple = false; } showTab(q.get('tab')!); }
  if (q.get('open') === 'parts') partPicker(addPart, () => {}); if (q.get('open') === 'editor') partEditor(getPart('rpi-zero2w')!, () => {}); if (q.get('open') === 'photo') openPhoto(); if (q.get('explode')) { exploded = true; renderViewbar(); }
} else if (q.get('tmpl')) { startTemplate(getTemplate(q.get('tmpl')!)!); if (q.get('tab')) showTab(q.get('tab')!); }
else if (q.get('start')) { loadDesign(newDesign()); showStart(); }
else if (q.get('tutorial')) { loadDesign(newDesign()); showTutorial(tutorialActions, +q.get('tutorial')! - 1); }
else { loadDesign(newDesign()); showStart(); }
renderTabs();
// テスト・デバッグ用
(window as any).casemaker = { get D() { return D; }, get M() { return M; }, get R() { return R; }, loadDesign, loadModel, openPhoto, showTab, net, med, vp, rebuild, threeMf, toPart, loadMesh, topOutline, PhotoCore, demo, applyShapeChoice, startTemplate, quickCase, buildModel, getPart, Templates, getTemplate, save, get mode() { return mode; } };
