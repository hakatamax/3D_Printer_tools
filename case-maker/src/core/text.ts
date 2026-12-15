import { Region, bounds, translate, clean } from './poly';
import { maskToRegion } from './mask';

const cache = new Map<string, Region>();
const JP = '"Yu Gothic UI","Yu Gothic","Meiryo","Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP",sans-serif';

/** 文字の輪郭（mm）。heightMm は「H」の高さ。中心が (0,0)。ブラウザのフォントで描いて輪郭を取る。 */
export function textRegion(text: string, heightMm: number, family = '', bold = true, lineGap = 1.25): Region {
  if (!text || heightMm <= 0 || typeof document === 'undefined') return [];
  const k = [text, heightMm, family, bold, lineGap].join('|');
  const hit = cache.get(k); if (hit) return hit;
  const ppm = Math.max(10, Math.min(24, 240 / heightMm)); // 1mm あたりのピクセル
  const fam = family ? `"${family}",${JP}` : JP;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const probe = 100;
  ctx.font = `${bold ? 'bold ' : ''}${probe}px ${fam}`;
  const hm = ctx.measureText('H');
  const capRatio = hm.actualBoundingBoxAscent > 1 ? hm.actualBoundingBoxAscent / probe : 0.72;
  const fontPx = (heightMm / capRatio) * ppm;
  const lines = text.replace(/\r/g, '').split('\n');
  ctx.font = `${bold ? 'bold ' : ''}${fontPx}px ${fam}`;
  const lineH = fontPx * lineGap;
  const wmax = Math.max(1, ...lines.map(l => ctx.measureText(l).width));
  const pad = Math.ceil(fontPx * 0.4);
  c.width = Math.ceil(wmax + pad * 2); c.height = Math.ceil(lineH * lines.length + pad * 2);
  ctx.font = `${bold ? 'bold ' : ''}${fontPx}px ${fam}`;
  ctx.fillStyle = '#000'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, c.width / 2, pad + fontPx + i * lineH));
  const img = ctx.getImageData(0, 0, c.width, c.height).data;
  const mask = new Uint8Array(c.width * c.height);
  for (let i = 0; i < mask.length; i++) mask[i] = img[i * 4 + 3] >= 128 ? 1 : 0;
  let r = maskToRegion(mask, c.width, c.height, ppm, true, 0.03);
  const b = bounds(r);
  r = clean(translate(r, -(b.left + b.right) / 2, -(b.top + b.bottom) / 2));
  cache.set(k, r);
  return r;
}
