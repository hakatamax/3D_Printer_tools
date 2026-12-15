import { zipSync, strToU8 } from 'fflate';
import { Mesh, V3 } from './mesh';
import { BuildResult, BuiltPart } from './builder';

export const BED = 256;
export interface PlateObject { Name: string; Parts: BuiltPart[]; T: (p: V3) => V3 }

/** 本体はそのまま、フタは裏返して横に並べ、造形エリアの中央へ */
export function layout(r: BuildResult, gap = 8): PlateObject[] {
  const body = r.Parts.filter(p => p.Group === 'body'), lid = r.Parts.filter(p => p.Group === 'lid');
  const bb = Mesh.bounds(body.map(p => p.Mesh));
  if (!lid.length) {
    const cx = (bb.min[0] + bb.max[0]) / 2, cy = (bb.min[1] + bb.max[1]) / 2;
    return [{ Name: '本体', Parts: body, T: p => [p[0] - cx + BED / 2, p[1] - cy + BED / 2, p[2] - bb.min[2]] }];
  }
  const flip = (p: V3): V3 => [p[0], -p[1], -p[2]];
  const lb = Mesh.bounds(lid.map(p => p.Mesh.transformed(flip)));
  const bw = bb.max[0] - bb.min[0], lw = lb.max[0] - lb.min[0];
  const side = bw + gap + lw <= BED - 4;
  const total = side ? bw + gap + lw : Math.max(bw, lw);
  const x0 = BED / 2 - total / 2;
  const bcy = (bb.min[1] + bb.max[1]) / 2, lcy = (lb.min[1] + lb.max[1]) / 2;
  const bdx = x0 - bb.min[0], ldx = side ? x0 + bw + gap - lb.min[0] : x0 - lb.min[0];
  let bdy = BED / 2 - bcy, ldy = BED / 2 - lcy;
  if (!side) {
    const bd = bb.max[1] - bb.min[1], ld = lb.max[1] - lb.min[1];
    bdy = BED / 2 - (bd + gap + ld) / 2 - bb.min[1]; ldy = BED / 2 - (bd + gap + ld) / 2 + bd + gap - lb.min[1];
  }
  return [
    { Name: '本体', Parts: body, T: p => [p[0] + bdx, p[1] + bdy, p[2] - bb.min[2]] },
    { Name: 'フタ', Parts: lid, T: p => { const q = flip(p); return [q[0] + ldx, q[1] + ldy, q[2] - lb.min[2]]; } },
  ];
}

export function stl(meshes: Mesh[], tf: (p: V3) => V3 = p => p): Uint8Array {
  const n = meshes.reduce((s, m) => s + m.triCount, 0);
  const buf = new ArrayBuffer(84 + n * 50); const dv = new DataView(buf);
  const head = strToU8('CaseMaker STL'); new Uint8Array(buf, 0, head.length).set(head);
  dv.setUint32(80, n, true);
  let o = 84;
  for (const m of meshes)
    for (let i = 0; i < m.t.length; i += 3) {
      const a = tf(m.vert(m.t[i])), b = tf(m.vert(m.t[i + 1])), c = tf(m.vert(m.t[i + 2]));
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (const v of [[nx, ny, nz], a, b, c]) { dv.setFloat32(o, v[0], true); dv.setFloat32(o + 4, v[1], true); dv.setFloat32(o + 8, v[2], true); o += 12; }
      dv.setUint16(o, 0, true); o += 2;
    }
  return new Uint8Array(buf);
}

/** 部品・色ごとの STL ファイル群 */
export function stlSet(base: string, r: BuildResult): { name: string; data: Uint8Array }[] {
  const out: { name: string; data: Uint8Array }[] = [];
  for (const o of layout(r)) {
    const colors = [...new Set(o.Parts.map(p => p.Color))].sort();
    for (const col of colors) {
      const suffix = colors.length > 1 ? `_色${col}` : '';
      out.push({ name: `${base}_${o.Name}${suffix}.stl`, data: stl(o.Parts.filter(p => p.Color === col).map(p => p.Mesh), o.T) });
    }
  }
  return out;
}

const X = (s: string) => s.replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' } as any)[ch]);
const F = (v: number) => (Math.round(v * 1e5) / 1e5).toString();
const uuid = () => (crypto as any).randomUUID ? (crypto as any).randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16));

/** 3MF（Bambu Studio / OrcaSlicer 系の形式）。本体とフタは別オブジェクト、文字は色番号付きのパーツ。 */
export function threeMf(r: BuildResult, title = 'Case'): Uint8Array {
  const objs = layout(r);
  let nextId = 1;
  const ns = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"';
  const of: string[] = [`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ${ns}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n`];
  const asm: { id: number; o: PlateObject; parts: [number, BuiltPart][] }[] = [];
  for (const o of objs) {
    const parts: [number, BuiltPart][] = [];
    for (const p of o.Parts) {
      if (!p.Mesh.triCount) continue;
      const id = nextId++; parts.push([id, p]);
      const s: string[] = [`  <object id="${id}" p:UUID="${uuid()}" type="model">\n   <mesh>\n    <vertices>\n`];
      for (let i = 0; i < p.Mesh.vertCount; i++) { const v = o.T(p.Mesh.vert(i)); s.push(`     <vertex x="${F(v[0])}" y="${F(v[1])}" z="${F(v[2])}"/>\n`); }
      s.push('    </vertices>\n    <triangles>\n');
      for (let i = 0; i < p.Mesh.t.length; i += 3) s.push(`     <triangle v1="${p.Mesh.t[i]}" v2="${p.Mesh.t[i + 1]}" v3="${p.Mesh.t[i + 2]}"/>\n`);
      s.push('    </triangles>\n   </mesh>\n  </object>\n');
      of.push(s.join(''));
    }
    asm.push({ id: 0, o, parts });
  }
  of.push(' </resources>\n <build/>\n</model>\n');
  const m: string[] = [`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ${ns}>\n <metadata name="Application">BambuStudio-02.00.00.00</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <metadata name="Title">${X(title)}</metadata>\n <metadata name="Designer">CaseMaker</metadata>\n <resources>\n`];
  for (const a of asm) {
    a.id = nextId++;
    m.push(`  <object id="${a.id}" p:UUID="${uuid()}" type="model">\n   <components>\n`);
    for (const [pid] of a.parts) m.push(`    <component p:path="/3D/Objects/object_1.model" objectid="${pid}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n`);
    m.push('   </components>\n  </object>\n');
  }
  m.push(` </resources>\n <build p:UUID="${uuid()}">\n`);
  for (const a of asm) m.push(`  <item objectid="${a.id}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/>\n`);
  m.push(' </build>\n</model>\n');
  const cfg: string[] = ['<?xml version="1.0" encoding="UTF-8"?>\n<config>\n'];
  for (const a of asm) {
    const main = (a.parts.find(([, p]) => !p.IsText) || a.parts[0])[1];
    cfg.push(`  <object id="${a.id}">\n    <metadata key="name" value="${X(a.o.Name)}"/>\n    <metadata key="extruder" value="${main.Color}"/>\n`);
    for (const [pid, p] of a.parts)
      cfg.push(`    <part id="${pid}" subtype="normal_part">\n      <metadata key="name" value="${X(p.Name)}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <metadata key="extruder" value="${p.Color}"/>\n      <mesh_stat edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n`);
    cfg.push('  </object>\n');
  }
  cfg.push('  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n');
  asm.forEach((a, i) => cfg.push(`    <model_instance>\n      <metadata key="object_id" value="${a.id}"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="${100 + i}"/>\n    </model_instance>\n`));
  cfg.push('  </plate>\n  <assemble>\n');
  for (const a of asm) cfg.push(`   <assemble_item object_id="${a.id}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 0" offset="0 0 0" />\n`);
  cfg.push('  </assemble>\n</config>\n');
  const rels = (t: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="${t}" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="png" ContentType="image/png"/>\n <Default Extension="config" ContentType="text/xml"/>\n</Types>\n'),
    '_rels/.rels': strToU8(rels('/3D/3dmodel.model')),
    '3D/3dmodel.model': strToU8(m.join('')),
    '3D/_rels/3dmodel.model.rels': strToU8(rels('/3D/Objects/object_1.model')),
    '3D/Objects/object_1.model': strToU8(of.join('')),
    'Metadata/model_settings.config': strToU8(cfg.join('')),
  }, { level: 6 });
}
