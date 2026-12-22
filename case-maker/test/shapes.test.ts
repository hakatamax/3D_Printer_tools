import { Templates, defaults } from '../src/core/templates';
import { buildModel, newModel, newShape } from '../src/core/shapes';
let failed = false;
function bal(r: ReturnType<typeof buildModel>) {
  let bad = 0, tris = 0;
  for (const p of r.Parts) { const m = p.Mesh, e = new Map<string, number>(); tris += m.triCount;
    for (let i = 0; i < m.t.length; i += 3) for (let k = 0; k < 3; k++) { const a = m.t[i + k], b = m.t[i + (k + 1) % 3]; const key = a < b ? a + ',' + b : b + ',' + a; e.set(key, (e.get(key) || 0) + (a < b ? 1 : -1)); }
    for (const v of e.values()) if (v) bad++; }
  return { bad, tris };
}
for (const t of Templates) {
  const m = newModel(t.Name); m.Items = t.build(defaults(t)).filter(s => s.Type !== 'text'); // 文字はブラウザでしか作れない
  if (!m.Items.length) { console.log(t.Key.padEnd(10), '(文字だけなのでブラウザで確認)'); continue; }
  const t0 = Date.now(); const r = buildModel(m); const { bad, tris } = bal(r);
  if (bad || !tris) failed = true;
  console.log(t.Key.padEnd(10), r.OuterW.toFixed(1), r.OuterD.toFixed(1), r.TotalH.toFixed(1), 'parts', r.Parts.length, 'tris', tris, 'unbalanced', bad, (Date.now() - t0) + 'ms', r.Warnings.join('|'));
}
const m = newModel('free'); m.Items = [newShape({ Type: 'box', W: 40, D: 30, H: 10, R: 3 }), newShape({ Type: 'sphere', W: 20, D: 20, H: 20, Z: 5 }), newShape({ Type: 'cylinder', Op: 'cut', W: 8, D: 8, H: 30, Z: -1 }), newShape({ Type: 'cone', W: 10, D: 10, R: 0, H: 10, X: 15, Z: 10, Color: 2 })];
const r = buildModel(m); const b = bal(r); if (b.bad) failed = true; console.log('free', r.OuterW.toFixed(1), r.OuterD.toFixed(1), r.TotalH.toFixed(1), b);
if (failed) { console.error('NG'); process.exit(1); } else console.log('OK');
