// three.js の 3D 表示
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Mesh, V3 } from '../core/mesh';

export interface Item { mesh: Mesh; color: string; dz?: number; opacity?: number }

export class Viewport {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera; controls: OrbitControls;
  group = new THREE.Group(); section = false; private clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  private raf = 0; private fitted = false; ok = true;
  constructor(public host: HTMLElement) {
    try { this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); }
    catch { this.ok = false; host.appendChild(document.createTextNode('このブラウザでは 3D 表示（WebGL）が使えません')); this.renderer = null as any; }
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(160, -220, 170);
    if (!this.ok) { this.controls = null as any; return; }
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.localClippingEnabled = true;
    this.renderer.setClearColor(0xEDF1F6);
    host.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.addEventListener('change', () => this.draw());
    this.scene.add(this.group);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 1.6));
    const d1 = new THREE.DirectionalLight(0xffffff, 1.5); d1.position.set(-1, -2, 3); this.scene.add(d1);
    const d2 = new THREE.DirectionalLight(0xffffff, 0.5); d2.position.set(2, 1, 1); this.scene.add(d2);
    // 造形エリア（256×256）のグリッド
    const grid = new THREE.GridHelper(256, 16, 0xB8C2CF, 0xD3DAE3); grid.rotation.x = Math.PI / 2; grid.position.z = -0.05; this.scene.add(grid);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }
  resize() {
    if (!this.ok) return;
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.draw();
  }
  draw() {
    if (!this.ok || this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.renderer.render(this.scene, this.camera); });
  }
  setItems(items: Item[], refit: boolean) {
    if (!this.ok) return;
    for (const c of [...this.group.children]) { this.group.remove(c); (c as any).geometry?.dispose(); (c as any).material?.dispose(); }
    const box = new THREE.Box3();
    const planes = this.section ? [this.clip] : [];
    for (const it of items) {
      if (!it.mesh.t.length) continue;
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(it.mesh.t.length * 3);
      for (let i = 0; i < it.mesh.t.length; i++) { const v = it.mesh.t[i]; pos[i * 3] = it.mesh.v[v * 3]; pos[i * 3 + 1] = it.mesh.v[v * 3 + 1]; pos[i * 3 + 2] = it.mesh.v[v * 3 + 2] + (it.dz || 0); }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals();
      const transparent = (it.opacity ?? 1) < 1;
      const mat = new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.75, metalness: 0.02, flatShading: true, side: THREE.DoubleSide, clippingPlanes: planes, transparent, opacity: it.opacity ?? 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const m = new THREE.Mesh(g, mat); this.group.add(m);
      const eg = new THREE.EdgesGeometry(g, 28);
      const lines = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x1F2937, transparent: true, opacity: transparent ? 0.15 : 0.35, clippingPlanes: planes }));
      this.group.add(lines);
      g.computeBoundingBox(); box.union(g.boundingBox!);
    }
    if ((refit || !this.fitted) && !box.isEmpty()) { this.fit(box); this.fitted = true; }
    this.draw();
  }
  fit(box?: THREE.Box3) {
    if (!box) { box = new THREE.Box3(); for (const c of this.group.children) if ((c as THREE.Mesh).isMesh) { (c as any).geometry.computeBoundingBox(); box.union((c as any).geometry.boundingBox); } }
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
    const vf = (this.camera.fov * Math.PI) / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * this.camera.aspect);
    const dist = r / Math.sin(Math.min(vf, hf) / 2) * 1.05;
    const dir = new THREE.Vector3(0.55, -0.85, 0.75).normalize();
    this.camera.position.copy(c).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.5, dist / 100); this.camera.far = dist * 20; this.camera.updateProjectionMatrix();
    this.controls.target.copy(c); this.controls.update(); this.draw();
  }
  snapshot(): string { this.renderer.render(this.scene, this.camera); return this.renderer.domElement.toDataURL('image/png'); }
}
export type { V3 };
