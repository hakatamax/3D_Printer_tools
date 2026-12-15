// 写真から形を取る: A4 用紙の上に置いて撮った写真を真上から見た実寸に直し、物の輪郭と穴を拾う
export const PX_PER_MM = 4;
export type Pt = { x: number; y: number };

export interface Img { w: number; h: number; data: Uint8ClampedArray } // RGBA

/** File/Blob を読み込み（スマホの回転情報はブラウザが反映）、長辺 maxSide まで縮小 */
export async function loadImage(file: Blob, maxSide = 2000): Promise<Img> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, w, h); bmp.close();
  return { w, h, data: g.getImageData(0, 0, w, h).data };
}

export function resize(img: Img, w: number, h: number): Img {
  const out = new Uint8ClampedArray(w * h * 4);
  const sx = img.w / w, sy = img.h / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // ボックス平均（縮小用）
    const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1 && yy < img.h; yy++) for (let xx = x0; xx < x1 && xx < img.w; xx++) {
      const i = (yy * img.w + xx) * 4; r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
    }
    const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
  return { w, h, data: out };
}

function lum(img: Img): Uint8Array {
  const l = new Uint8Array(img.w * img.h);
  for (let i = 0; i < l.length; i++) l[i] = (img.data[i * 4 + 2] * 29 + img.data[i * 4 + 1] * 150 + img.data[i * 4] * 77) >> 8;
  return l;
}

function otsu(l: Uint8Array): number {
  const hist = new Float64Array(256); for (const v of l) hist[v]++;
  const total = l.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (wB === 0) continue; const wF = total - wB; if (wF === 0) break;
    sumB += t * hist[t]; const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; th = t; }
  }
  return th;
}

function largest(mask: Uint8Array, w: number, h: number): { m: Uint8Array | null; count: number } {
  const lab = new Int32Array(w * h); let cur = 0, best = 0, bestCount = 0; const st: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || lab[i]) continue;
    cur++; let n = 0; st.push(i); lab[i] = cur;
    while (st.length) {
      const p = st.pop()!; n++; const x = p % w, y = (p / w) | 0;
      if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = cur; st.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = cur; st.push(p + 1); }
      if (y > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = cur; st.push(p - w); }
      if (y < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = cur; st.push(p + w); }
    }
    if (n > bestCount) { bestCount = n; best = cur; }
  }
  if (!best) return { m: null, count: 0 };
  const r = new Uint8Array(w * h); for (let i = 0; i < r.length; i++) r[i] = lab[i] === best ? 1 : 0;
  return { m: r, count: bestCount };
}

const cross = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** 白い紙（いちばん大きい明るい領域）の四隅。順番は 左上・右上・右下・左下。見つからなければ null */
export function detectPaper(img: Img): Pt[] | null {
  const s = Math.min(1, 600 / Math.max(img.w, img.h));
  const small = s < 1 ? resize(img, Math.max(1, Math.floor(img.w * s)), Math.max(1, Math.floor(img.h * s))) : img;
  const w = small.w, h = small.h, l = lum(small), th = otsu(l);
  const mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = l[i] > th ? 1 : 0;
  const { m } = largest(mask, w, h); if (!m) return null;
  let bA = -1e9, bB = -1e9, bC = -1e9, bD = -1e9; let tl = { x: 0, y: 0 }, tr = tl, br = tl, bl = tl;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue;
    const a = -x - y, b = x - y, c = x + y, d = -x + y;
    if (a > bA) { bA = a; tl = { x, y }; } if (b > bB) { bB = b; tr = { x, y }; }
    if (c > bC) { bC = c; br = { x, y }; } if (d > bD) { bD = d; bl = { x, y }; }
  }
  const area = Math.abs(cross(tl, tr, br)) + Math.abs(cross(tl, br, bl));
  if (area / 2 < w * h * 0.08) return null;
  const k = 1 / s, mul = (p: Pt) => ({ x: p.x * k + k / 2, y: p.y * k + k / 2 });
  return [mul(tl), mul(tr), mul(br), mul(bl)];
}

function homography(dst: Pt[], src: Pt[]): number[] | null {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const x = dst[i].x, y = dst[i].y, u = src[i].x, v = src[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]); A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let piv = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    const d = A[c][c]; if (Math.abs(d) < 1e-12) return null;
    for (let j = c; j < 9; j++) A[c][j] /= d;
    for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c]; if (!f) continue; for (let j = c; j < 9; j++) A[r][j] -= f * A[c][j]; }
  }
  const hm = A.map(r => r[8]); hm.push(1); return hm;
}

/** 四隅で囲まれた紙を真上から見た実寸画像（PX_PER_MM）に直す。長い辺が横。 */
export function rectify(img: Img, corners: Pt[], paperLong = 297, paperShort = 210): Img {
  const top = dist(corners[0], corners[1]), left = dist(corners[0], corners[3]);
  const land = top >= left;
  const W = Math.round((land ? paperLong : paperShort) * PX_PER_MM), H = Math.round((land ? paperShort : paperLong) * PX_PER_MM);
  const hm = homography([{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], corners);
  if (!hm) throw new Error('四隅の位置がおかしいようです');
  const sp = img.data, sw = img.w, sh = img.h, op = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const den = hm[6] * x + hm[7] * y + hm[8];
    const u = (hm[0] * x + hm[1] * y + hm[2]) / den, v = (hm[3] * x + hm[4] * y + hm[5]) / den;
    const o = (y * W + x) * 4; op[o + 3] = 255;
    if (u < 0 || v < 0 || u >= sw - 1 || v >= sh - 1) { op[o] = op[o + 1] = op[o + 2] = 255; continue; }
    const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
    const i00 = (y0 * sw + x0) * 4, i01 = i00 + 4, i10 = i00 + sw * 4, i11 = i10 + 4;
    for (let ch = 0; ch < 3; ch++)
      op[o + ch] = sp[i00 + ch] * (1 - fx) * (1 - fy) + sp[i01 + ch] * fx * (1 - fy) + sp[i10 + ch] * (1 - fx) * fy + sp[i11 + ch] * fx * fy;
  }
  return { w: W, h: H, data: op };
}

export interface TraceResult {
  outline: [number, number][]; // mm（左上原点, y 下向き）
  holes: { x: number; y: number; d: number }[];
  minX: number; minY: number; maxX: number; maxY: number;
  mask: Uint8Array | null; w: number; h: number;
}

/** 実寸画像から物の輪郭を取る。sensitivity 0〜100（大きいほど薄い色も物とみなす） */
export function trace(rect: Img, sensitivity = 50, marginMm = 5): TraceResult {
  const w = rect.w, h = rect.h, px = rect.data;
  const L = new Float32Array(w * h), S = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    L[i] = 0.299 * r + 0.587 * g + 0.114 * b; S[i] = mx > 0 ? (mx - mn) / mx : 0;
  }
  const bs = 40, bw = Math.ceil(w / bs), bh = Math.ceil(h / bs);
  const paper = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const vals: number[] = [];
    for (let y = by * bs; y < Math.min(h, by * bs + bs); y += 2) for (let x = bx * bs; x < Math.min(w, bx * bs + bs); x += 2) vals.push(L[y * w + x]);
    vals.sort((a, b) => a - b);
    paper[by * bw + bx] = vals.length ? vals[Math.floor(vals.length * 0.9)] : 255;
  }
  const paper2 = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let m = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = bx + dx, y = by + dy; if (x < 0 || y < 0 || x >= bw || y >= bh) continue;
      m = Math.max(m, paper[y * bw + x]);
    }
    paper2[by * bw + bx] = m;
  }
  const k = 0.92 - sensitivity / 100 * 0.22, satTh = 0.45 - sensitivity / 100 * 0.3;
  const margin = Math.round(marginMm * PX_PER_MM);
  let mask: Uint8Array = new Uint8Array(w * h);
  for (let y = margin; y < h - margin; y++) for (let x = margin; x < w - margin; x++) {
    const i = y * w + x, pl = paper2[((y / bs) | 0) * bw + ((x / bs) | 0)];
    mask[i] = L[i] < pl * k || S[i] > satTh ? 1 : 0;
  }
  mask = close(mask, w, h, 2);
  const { m: obj, count } = largest(mask, w, h);
  const res: TraceResult = { outline: [], holes: [], minX: 0, minY: 0, maxX: 0, maxY: 0, mask: null, w, h };
  if (!obj || count < 200) return res;
  // 外とつながっていない背景 = 穴
  const lab = new Int32Array(w * h); let cur = 0; const st: number[] = [];
  const comps: { n: number; sx: number; sy: number; border: boolean }[] = [];
  for (let i = 0; i < obj.length; i++) {
    if (obj[i] || lab[i]) continue;
    cur++; let n = 0, sx = 0, sy = 0, border = false; st.push(i); lab[i] = cur;
    while (st.length) {
      const p = st.pop()!; n++; const x = p % w, y = (p / w) | 0; sx += x; sy += y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      if (x > 0 && !obj[p - 1] && !lab[p - 1]) { lab[p - 1] = cur; st.push(p - 1); }
      if (x < w - 1 && !obj[p + 1] && !lab[p + 1]) { lab[p + 1] = cur; st.push(p + 1); }
      if (y > 0 && !obj[p - w] && !lab[p - w]) { lab[p - w] = cur; st.push(p - w); }
      if (y < h - 1 && !obj[p + w] && !lab[p + w]) { lab[p + w] = cur; st.push(p + w); }
    }
    comps.push({ n, sx: sx / n, sy: sy / n, border });
  }
  const fill = new Uint8Array(cur + 1);
  comps.forEach((c, ci) => {
    if (c.border) return;
    const d = 2 * Math.sqrt(c.n / (PX_PER_MM * PX_PER_MM) / Math.PI);
    if (d >= 1.5 && d <= 8) res.holes.push({ x: c.sx / PX_PER_MM, y: c.sy / PX_PER_MM, d: Math.round(d * 10) / 10 });
    fill[ci + 1] = 1;
  });
  for (let i = 0; i < lab.length; i++) if (fill[lab[i]]) obj[i] = 1;
  res.mask = obj;
  const simp = simplifyClosed(traceContour(obj, w, h).map(([x, y]) => [x / PX_PER_MM, y / PX_PER_MM] as [number, number]), 0.35);
  res.outline = simp;
  if (simp.length) {
    res.minX = Math.min(...simp.map(p => p[0])); res.maxX = Math.max(...simp.map(p => p[0]));
    res.minY = Math.min(...simp.map(p => p[1])); res.maxY = Math.max(...simp.map(p => p[1]));
  }
  return res;
}

function close(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const morph = (a: Uint8Array, dil: boolean) => {
    const t = new Uint8Array(a.length), o = new Uint8Array(a.length);
    const want = dil ? 1 : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 1 - want;
      for (let d = -r; d <= r; d++) { const xx = Math.min(w - 1, Math.max(0, x + d)); if (a[y * w + xx] === want) { v = want; break; } }
      t[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 1 - want;
      for (let d = -r; d <= r; d++) { const yy = Math.min(h - 1, Math.max(0, y + d)); if (t[yy * w + x] === want) { v = want; break; } }
      o[y * w + x] = v;
    }
    return o;
  };
  return morph(morph(m, true), false);
}

function traceContour(m: Uint8Array, w: number, h: number): [number, number][] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  let sx = -1, sy = -1;
  for (let i = 0; i < m.length; i++) if (m[i]) { sx = i % w; sy = (i / w) | 0; break; }
  const pts: [number, number][] = []; if (sx < 0) return pts;
  const dx = [1, 1, 0, -1, -1, -1, 0, 1], dy = [0, 1, 1, 1, 0, -1, -1, -1];
  let cx = sx, cy = sy, dir = 7, guard = 0;
  do {
    pts.push([cx + 0.5, cy + 0.5]);
    const start = (dir + 6) % 8; let found = false;
    for (let k = 0; k < 8; k++) { const d = (start + k) % 8; if (at(cx + dx[d], cy + dy[d])) { cx += dx[d]; cy += dy[d]; dir = d; found = true; break; } }
    if (!found) break;
  } while ((cx !== sx || cy !== sy) && ++guard < 4_000_000);
  return pts;
}

export function simplifyClosed(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1;
  let far = 0, best = 0;
  for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > best) { best = d; far = i; } }
  keep[far] = 1;
  const st: [number, number][] = [[0, far], [far, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop()!; let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = segDist(pts[i], pts[a], pts[b]); if (d > md) { md = d; mi = i; } }
    if (mi >= 0 && md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function segDist(p: [number, number], a: [number, number], b: [number, number]) {
  const vx = b[0] - a[0], vy = b[1] - a[1], l = vx * vx + vy * vy;
  const t = l > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
}
