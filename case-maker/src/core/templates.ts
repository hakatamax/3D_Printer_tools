// 定番の形のテンプレート。パラメータから形（ShapeItem）の組を作る。
import { ShapeItem, newShape } from './shapes';

export interface Param { key: string; label: string; type: 'num' | 'text' | 'select' | 'check'; def: any; min?: number; max?: number; step?: number; options?: [any, string][]; hint?: string }
export interface Template { Key: string; Name: string; Icon: string; Desc: string; Params: Param[]; build: (p: Record<string, any>) => ShapeItem[] }

const T = (p: Partial<ShapeItem> & { Type: ShapeItem['Type'] }) => newShape({ ...p, Template: true });
const num = (key: string, label: string, def: number, min: number, max: number, step = 0.5, hint?: string): Param => ({ key, label, type: 'num', def, min, max, step, hint });
const textMode: Param = { key: 'mode', label: '文字の入れ方', type: 'select', def: 'emboss', options: [['emboss', '浮き出し（出っ張らせる）'], ['inlay', '埋め込み（表面フラット・2色）'], ['engrave', '彫り込み（へこませる）']] };

/** 文字をのせる（入れ方ごとに） */
function textOn(text: string, size: number, topZ: number, mode: string, color: number, x = 0, y = 0, depth = 0.8): ShapeItem[] {
  if (!text) return [];
  if (mode === 'engrave') return [T({ Type: 'text', Name: '文字（彫り）', Text: text, W: size, X: x, Y: y, Z: topZ - depth, H: depth + 0.01, Op: 'cut' })];
  if (mode === 'inlay') return [T({ Type: 'text', Name: '文字（埋め込み）', Text: text, W: size, X: x, Y: y, Z: topZ - 0.6, H: 0.6, Color: color })];
  return [T({ Type: 'text', Name: '文字', Text: text, W: size, X: x, Y: y, Z: topZ, H: depth, Color: color })];
}

export const Templates: Template[] = [
  {
    Key: 'nameplate', Name: '名札・キーホルダー', Icon: '🏷', Desc: '文字入りのプレート。ひも穴を付けるとキーホルダーに',
    Params: [{ key: 'text', label: '文字', type: 'text', def: 'NAME' }, num('w', '幅', 60, 10, 250), num('d', '高さ（縦）', 20, 5, 250), num('t', '板の厚さ', 3, 0.8, 20, 0.2), num('r', '角の丸み', 4, 0, 50),
      num('size', '文字の大きさ', 9, 2, 100), textMode, { key: 'tcolor', label: '文字の色（スロット）', type: 'select', def: 2, options: [[1, '1'], [2, '2'], [3, '3'], [4, '4']] },
      { key: 'ring', label: 'ひも穴を付ける', type: 'check', def: true }, num('ringD', 'ひも穴の直径', 4, 1.5, 20, 0.5)],
    build: p => {
      const ringW = p.ring ? p.ringD + 5 : 0;
      const out = [T({ Type: 'box', Name: 'プレート', W: p.w, D: p.d, H: p.t, R: p.r })];
      if (p.ring) out.push(T({ Type: 'cylinder', Name: 'ひも穴', Op: 'cut', X: -p.w / 2 + ringW / 2 + 0.5, W: p.ringD, D: p.ringD, Z: -1, H: p.t + 2 }));
      out.push(...textOn(p.text, p.size, p.t, p.mode, +p.tcolor, ringW / 2));
      return out;
    },
  },
  {
    Key: 'sign', Name: '看板・文字だけ', Icon: '🔤', Desc: '文字そのものを立体に。台を付けて立てることもできます',
    Params: [{ key: 'text', label: '文字（改行OK）', type: 'text', def: 'HELLO' }, num('size', '文字の大きさ', 20, 3, 150), num('t', '厚さ', 4, 0.8, 50, 0.2), { key: 'base', label: '下に台を付ける', type: 'check', def: false }, num('baseT', '台の厚さ', 2, 0.6, 20, 0.2)],
    build: p => {
      const out: ShapeItem[] = [];
      if (p.base) out.push(T({ Type: 'box', Name: '台', W: p.size * Math.max(2, String(p.text).length * 0.75) + 10, D: p.size * 1.6, H: p.baseT, R: 3 }));
      out.push(T({ Type: 'text', Name: '文字', Text: p.text, W: p.size, Z: p.base ? p.baseT : 0, H: p.t, Color: p.base ? 2 : 1 }));
      return out;
    },
  },
  {
    Key: 'knob', Name: 'つまみ（ボリューム用）', Icon: '🎛', Desc: 'D カット軸の穴つき。すべり止めのギザギザ付き',
    Params: [num('od', '直径', 20, 6, 100), num('h', '高さ', 14, 4, 60), num('grip', 'ギザギザの数（0=なし）', 24, 0, 60, 1), num('shaft', '軸の直径', 6, 2, 12, 0.1), num('flat', 'D カットの幅（0=丸軸）', 4.5, 0, 12, 0.1), num('depth', '軸の穴の深さ', 10, 2, 50), { key: 'mark', label: '目印の線', type: 'check', def: true }],
    build: p => {
      const out: ShapeItem[] = [];
      if (p.grip > 0) out.push(T({ Type: 'star', Name: 'ギザギザ', Sides: Math.round(p.grip), W: p.od, D: p.od, H: p.h }), T({ Type: 'cylinder', Name: '本体', W: p.od - 1.2, D: p.od - 1.2, H: p.h }));
      else out.push(T({ Type: 'cylinder', Name: '本体', W: p.od, D: p.od, H: p.h }));
      // 星の谷が深すぎないよう本体円柱で埋める（ギザギザは外周 0.6mm）
      if (p.grip > 0) out[0].W = out[0].D = p.od;
      const s = p.shaft + 0.2, pts: { X: number; Y: number }[] = [];
      const cut = p.flat > 0 && p.flat < s ? p.flat + 0.1 - s / 2 : s / 2;
      for (let i = 0; i < 48; i++) { const a = (2 * Math.PI * i) / 48; let x = (s / 2) * Math.cos(a); const y = (s / 2) * Math.sin(a); if (x > cut) x = cut; pts.push({ X: x, Y: y }); }
      out.push(T({ Type: 'outline', Name: '軸の穴', Op: 'cut', Points: pts, W: s, D: s, Z: -1, H: p.depth + 1 }));
      if (p.mark) out.push(T({ Type: 'box', Name: '目印', Op: 'cut', W: p.od * 0.32, D: 1.2, X: p.od * 0.26, Z: p.h - 0.8, H: 1 }));
      return out;
    },
  },
  {
    Key: 'spacer', Name: 'スペーサー・ワッシャー', Icon: '⭕', Desc: '基板の高さ合わせなど。まとめて何個でも',
    Params: [num('od', '外径', 7, 2, 100, 0.1), num('id', '内径（ネジ穴）', 3.2, 0, 90, 0.1), num('h', '高さ', 5, 0.4, 100, 0.1), num('n', '個数', 4, 1, 50, 1), { key: 'hex', label: '六角にする', type: 'check', def: false }],
    build: p => {
      const out: ShapeItem[] = [], n = Math.round(p.n), cols = Math.ceil(Math.sqrt(n)), pitch = p.od + 4;
      for (let i = 0; i < n; i++) {
        const x = ((i % cols) - (cols - 1) / 2) * pitch, y = (Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2) * pitch;
        out.push(T({ Type: p.hex ? 'polygon' : 'cylinder', Sides: 6, Name: `スペーサー${i + 1}`, X: x, Y: y, W: p.od, D: p.od, H: p.h }));
        if (p.id > 0) out.push(T({ Type: 'cylinder', Name: `穴${i + 1}`, Op: 'cut', X: x, Y: y, W: p.id, D: p.id, Z: -1, H: p.h + 2 }));
      }
      return out;
    },
  },
  {
    Key: 'gear', Name: '歯車', Icon: '⚙', Desc: '平歯車。モジュールと歯数を合わせればかみ合います',
    Params: [num('m', 'モジュール（歯の大きさ）', 1.5, 0.5, 5, 0.1), num('n', '歯数', 20, 8, 120, 1), num('t', '厚さ', 6, 1, 50), num('hole', '軸の穴', 5, 0, 50, 0.1), { key: 'hub', label: 'ハブを付ける', type: 'check', def: false }],
    build: p => {
      const out = [T({ Type: 'gear', Name: '歯車', W: p.m, D: p.m, Sides: Math.round(p.n), H: p.t })];
      if (p.hub) out.push(T({ Type: 'cylinder', Name: 'ハブ', W: Math.max(p.hole + 6, p.hole * 2), D: Math.max(p.hole + 6, p.hole * 2), Z: p.t, H: 5 }));
      if (p.hole > 0) out.push(T({ Type: 'cylinder', Name: '軸の穴', Op: 'cut', W: p.hole + 0.2, D: p.hole + 0.2, Z: -1, H: p.t + (p.hub ? 5 : 0) + 2 }));
      return out;
    },
  },
  {
    Key: 'hook', Name: 'フック', Icon: '🪝', Desc: '横に寝かせて印刷する J 字フック。両面テープで留めます',
    Params: [num('h', '背板の高さ', 50, 15, 200), num('reach', 'フックの出っ張り', 25, 8, 120), num('t', '板の厚さ', 4, 2, 15, 0.5), num('w', '幅（印刷の高さ）', 15, 5, 100), num('tip', '先の高さ', 12, 0, 80)],
    build: p => {
      const t = p.t, H = p.h, R = p.reach;
      // 横から見た J 字を XY に置き、幅方向（Z）に押し出す
      const out = [
        T({ Type: 'box', Name: '背板', W: t, D: H, X: 0, Y: H / 2, H: p.w }),
        T({ Type: 'box', Name: '底', W: R + t, D: t, X: (R + t) / 2, Y: t / 2, H: p.w }),
        T({ Type: 'box', Name: '先', W: t, D: p.tip + t, X: R + t / 2, Y: (p.tip + t) / 2, H: p.w, R: 0 }),
      ];
      return out;
    },
  },
  {
    Key: 'stand', Name: 'スマホ・タブレットスタンド', Icon: '📱', Desc: '横から見た形を押し出したスタンド。角度と端末の厚さを指定',
    Params: [num('angle', '角度（°）', 65, 40, 85, 1), num('thick', '端末の厚さ（ケース込み）', 12, 5, 30, 0.5), num('w', '幅', 70, 20, 250), num('h', '背もたれの高さ', 80, 30, 200), num('t', '板の厚さ', 5, 3, 15, 0.5)],
    build: p => {
      const a = (p.angle * Math.PI) / 180, t = p.t, L = p.h, depth = L * Math.cos(a) + 40;
      const base = { X: -depth / 2, Y: 0 }, pts: { X: number; Y: number }[] = [];
      // 横から見た形: 底板＋斜めの背もたれ＋前のストッパー
      const bx = 10 + p.thick; // 背もたれの付け根
      pts.push({ X: 0, Y: 0 }, { X: depth, Y: 0 }, { X: depth, Y: t }, { X: bx + t / Math.sin(a), Y: t });
      pts.push({ X: bx + t / Math.sin(a) + L * Math.cos(a), Y: t + L * Math.sin(a) }, { X: bx + L * Math.cos(a), Y: t + L * Math.sin(a) });
      pts.push({ X: bx, Y: t }, { X: 10, Y: t }, { X: 10, Y: t + 8 }, { X: 10 - t * 0.8, Y: t + 8 }, { X: 10 - t * 0.8, Y: t }, { X: 0, Y: t });
      const cx = depth / 2, cy = (t + L * Math.sin(a)) / 2;
      return [T({ Type: 'outline', Name: 'スタンド', Points: pts.map(q => ({ X: q.X - cx + base.X + depth / 2, Y: q.Y - cy })), W: depth, D: t + L * Math.sin(a), H: p.w })];
    },
  },
  {
    Key: 'clip', Name: 'ケーブルクリップ', Icon: '🔌', Desc: '横に寝かせて印刷する C 字クリップ。台の裏を両面テープで',
    Params: [num('cable', 'ケーブルの太さ', 6, 2, 30, 0.1), num('t', '肉厚', 2, 1, 6, 0.2), num('w', '幅（印刷の高さ）', 10, 4, 50), num('n', '個数', 4, 1, 30, 1)],
    build: p => {
      const out: ShapeItem[] = [], n = Math.round(p.n), D = p.cable + 0.3, od = D + 2 * p.t, base = od + 8;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * (base + 5), cy = p.t + D / 2;
        out.push(T({ Type: 'box', Name: `台${i + 1}`, W: base, D: p.t, X: x, Y: p.t / 2, H: p.w, R: 0 }));
        out.push(T({ Type: 'tube', Name: `輪${i + 1}`, W: od, D: od, R: D, X: x, Y: cy, H: p.w }));
        out.push(T({ Type: 'box', Name: `入口${i + 1}`, Op: 'cut', W: D * 0.75, D: od, X: x, Y: cy + od / 2, Z: -1, H: p.w + 2 }));
      }
      return out;
    },
  },
  {
    Key: 'tray', Name: 'トレイ・小物皿', Icon: '🗂', Desc: '仕切り付きの浅い入れ物',
    Params: [num('w', '幅', 120, 20, 250), num('d', '奥行', 80, 20, 250), num('h', '高さ', 25, 5, 200), num('wall', '壁の厚さ', 2, 0.8, 10, 0.2), num('r', '角の丸み', 6, 0, 50), num('nx', '縦の仕切り', 2, 0, 20, 1), num('ny', '横の仕切り', 0, 0, 20, 1)],
    build: p => {
      const out = [T({ Type: 'box', Name: '外側', W: p.w, D: p.d, H: p.h, R: p.r }), T({ Type: 'box', Name: '内側', Op: 'cut', W: p.w - 2 * p.wall, D: p.d - 2 * p.wall, R: Math.max(0, p.r - p.wall), Z: p.wall, H: p.h })];
      const iw = p.w - 2 * p.wall, id = p.d - 2 * p.wall;
      for (let i = 1; i <= p.nx; i++) out.push(T({ Type: 'box', Name: `仕切り縦${i}`, W: p.wall * 0.8, D: id, X: -iw / 2 + (iw * i) / (p.nx + 1), H: p.h - 2 }));
      for (let i = 1; i <= p.ny; i++) out.push(T({ Type: 'box', Name: `仕切り横${i}`, W: iw, D: p.wall * 0.8, Y: -id / 2 + (id * i) / (p.ny + 1), H: p.h - 2 }));
      return out;
    },
  },
  {
    Key: 'cup', Name: 'ペン立て・植木鉢', Icon: '🪴', Desc: '丸や多角形の筒。底に水抜き穴も付けられます',
    Params: [num('od', '直径', 70, 20, 250), num('h', '高さ', 90, 10, 250), num('wall', '壁の厚さ', 2, 0.8, 10, 0.2), num('floor', '底の厚さ', 2, 0.6, 10, 0.2), num('sides', '角の数（0=丸）', 0, 0, 12, 1), num('drain', '水抜き穴（0=なし）', 0, 0, 20, 0.5)],
    build: p => {
      const poly = p.sides >= 3, type = poly ? 'polygon' : 'cylinder';
      const out = [T({ Type: type, Sides: Math.round(p.sides), Name: '外側', W: p.od, D: p.od, H: p.h }), T({ Type: type, Sides: Math.round(p.sides), Name: '内側', Op: 'cut', W: p.od - 2 * p.wall / (poly ? Math.cos(Math.PI / p.sides) : 1), D: p.od - 2 * p.wall / (poly ? Math.cos(Math.PI / p.sides) : 1), Z: p.floor, H: p.h })];
      if (p.drain > 0) out.push(T({ Type: 'cylinder', Name: '水抜き穴', Op: 'cut', W: p.drain, D: p.drain, Z: -1, H: p.floor + 2 }));
      return out;
    },
  },
  {
    Key: 'bracket', Name: 'プレート（ネジ穴つき）', Icon: '🔩', Desc: '四隅にネジ穴の板。取り付け板や台座に',
    Params: [num('w', '幅', 60, 10, 250), num('d', '奥行', 40, 10, 250), num('t', '厚さ', 3, 0.8, 30, 0.2), num('r', '角の丸み', 3, 0, 50), num('hole', 'ネジ穴', 3.4, 0, 10, 0.1), num('inset', '穴の端からの距離', 5, 2, 50), { key: 'sink', label: '皿ネジ用にする', type: 'check', def: false }],
    build: p => {
      const out = [T({ Type: 'box', Name: 'プレート', W: p.w, D: p.d, H: p.t, R: p.r })];
      if (p.hole > 0) for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x = sx * (p.w / 2 - p.inset), y = sy * (p.d / 2 - p.inset);
        out.push(T({ Type: 'cylinder', Name: 'ネジ穴', Op: 'cut', X: x, Y: y, W: p.hole, D: p.hole, Z: -1, H: p.t + 2 }));
        if (p.sink) out.push(T({ Type: 'cone', Name: '皿', Op: 'cut', X: x, Y: y, W: p.hole, D: p.hole, R: p.hole * 2, Z: Math.max(0, p.t - p.hole / 2 - 0.01), H: p.hole / 2 + 0.02 }));
      }
      return out;
    },
  },
];

export const getTemplate = (k: string) => Templates.find(t => t.Key === k);
export function defaults(t: Template) { const o: Record<string, any> = {}; for (const p of t.Params) o[p.key] = p.def; return o; }
