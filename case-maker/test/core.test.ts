import { tmpdir } from 'os';
import { newDesign, newContent, makeHole, newText, designToJson, designFromJson } from '../src/core/model';
import { build, fitToContents, autoHoles } from '../src/core/builder';
import { threeMf, stlSet } from '../src/core/exporter';
import { toPart } from '../src/core/importer';
import { writeFileSync, mkdirSync } from 'fs';
const OUT = tmpdir() + '/casemaker-test';
mkdirSync(OUT, { recursive: true });
let failed = false;
function check(name: string, d: any) {
  const t0 = Date.now(); const r = build(d); const ms = Date.now() - t0;
  let bad = 0, tris = 0;
  for (const p of r.Parts) {
    const m = p.Mesh, e = new Map<string, number>(); tris += m.t.length / 3;
    for (let i = 0; i < m.t.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = m.t[i + k], b = m.t[i + (k + 1) % 3]; const key = a < b ? a + ',' + b : b + ',' + a;
      e.set(key, (e.get(key) || 0) + (a < b ? 1 : -1));
    }
    for (const v of e.values()) if (v !== 0) bad++;
  }
  if (bad) failed = true;
  console.log(name, r.OuterW.toFixed(1), r.OuterD.toFixed(1), r.TotalH.toFixed(1), 'parts', r.Parts.length, 'tris', tris, 'unbalanced', bad, ms + 'ms', r.Warnings.join('|'));
  const f = threeMf(r, name); writeFileSync(OUT + '/' + name + '.3mf', f);
  for (const s of stlSet(name, r)) writeFileSync(OUT + '/' + s.name, s.data);
  return f;
}
const d = newDesign(); d.Name = 'pizero'; d.Contents.push(newContent({ PartId: 'rpi-zero2w', Standoff: 3 })); fitToContents(d); d.Holes.push(makeHole('led5', 'lid', 20, 10));
check('pizero', d);
const u = newDesign(); u.Contents.push(newContent({ PartId: 'arduino-uno', Standoff: 3 })); fitToContents(u); u.LidType = 'snap'; check('uno', u);
const s = newDesign(); s.LidType = 'slide'; s.InnerW = 100; s.InnerD = 70; s.Holes.push(makeHole('vent', 'left', 30, 15)); check('slide', s);
const r = newDesign(); r.Shape = 'round'; r.Holes.push(makeHole('usbc', 'front', 40, 10)); check('round', r);
const j = designFromJson(JSON.parse(JSON.stringify(designToJson(d)))); console.log('json rt', JSON.stringify(j).length);
check('pizero2', j);
// 3MF の読み込みはブラウザ（DOMParser）が要るので、ここでは STL で取り込みを確かめる
const st = stlSet('x', build(j))[0];
const p = toPart('x.stl', st.data); console.log('reimport', p.W.toFixed(1), p.D.toFixed(1), p.TopHeight);
if (failed) { console.error('NG: 閉じていない形があります'); process.exit(1); }
console.log('OK');
