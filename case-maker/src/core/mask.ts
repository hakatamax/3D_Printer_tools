import { Region, Ring, union, simplify } from './poly';

/** 2値画像（true=中身）の境界を多角形（mm）にする。y は下向きの画像座標 → 上向きにするなら flipY。 */
export function maskToRegion(mask: Uint8Array, w: number, h: number, pxPerMm: number, flipY = true, tol = 0.05): Region {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] !== 0;
  // 有向辺（中身を左に見る向き）を集める。頂点は格子点 (x,y) を key に。
  const next = new Map<number, number[]>();
  const W1 = w + 1;
  const key = (x: number, y: number) => y * W1 + x;
  const addE = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0); const v = key(x1, y1);
    const l = next.get(k); if (l) l.push(v); else next.set(k, [v]);
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      // 画像座標（y 下向き）で中身を右回りに囲む向き。最後に向きはそろえ直す。
      if (!at(x, y - 1)) addE(x, y, x + 1, y);
      if (!at(x + 1, y)) addE(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) addE(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) addE(x, y + 1, x, y);
    }
  const rings: Ring[] = [];
  for (const [start] of next) {
    let l = next.get(start);
    while (l && l.length) {
      const ring: Ring = [];
      let cur = start;
      let guard = 0;
      do {
        const lst = next.get(cur)!;
        const nx = lst.pop()!;
        if (!lst.length) next.delete(cur);
        const cx = cur % W1, cy = (cur - cx) / W1;
        ring.push([cx / pxPerMm, (flipY ? -cy : cy) / pxPerMm]);
        cur = nx;
        if (!next.has(cur)) break;
      } while (cur !== start && ++guard < 5_000_000);
      if (ring.length >= 3) rings.push(dropCollinear(ring));
      l = next.get(start);
    }
  }
  // 向き: 外周と穴が混ざるので NonZero ではなく EvenOdd 的にまとめるため、各輪を「面積の符号」そのままで union
  const u = union(rings.map(r => r));
  return simplify(u, tol);
}

function dropCollinear(r: Ring): Ring {
  const out: Ring = [];
  for (let i = 0; i < r.length; i++) {
    const a = r[(i - 1 + r.length) % r.length], b = r[i], c = r[(i + 1) % r.length];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0) out.push(b);
  }
  return out;
}
