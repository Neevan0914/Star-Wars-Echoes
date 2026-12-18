import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clothTex, hullTex, leatherTex, patchTex, pbr, withRepeat } from '../core/textures';
import { markBloom } from '../core/renderer';

/** Collects static prop geometry per material and merges it into single meshes. */
export class PropBatch {
  private sets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  add(geo: THREE.BufferGeometry, mat: THREE.Material, p: THREE.Vector3, r = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1)) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    this.m.compose(p, new THREE.Quaternion().setFromEuler(r), s);
    g.applyMatrix4(this.m);
    const l = this.sets.get(mat) ?? [];
    l.push(g);
    this.sets.set(mat, l);
  }
  flush(scene: THREE.Scene, castShadow = true) {
    for (const [mat, list] of this.sets) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      mesh.castShadow = castShadow; mesh.receiveShadow = true;
      scene.add(mesh);
      list.forEach((g) => g.dispose());
    }
    this.sets.clear();
  }
}

export const NIHIL_MATS = () => ({
  patch: pbr(withRepeat(patchTex(), 1.5, 1.5), { color: 0xffffff, metalness: 0.45, roughness: 1, bump: 0.8 }),
  rag: pbr(clothTex(), { color: 0x7a2630, side: THREE.DoubleSide, roughness: 0.95 }),
  rag2: pbr(clothTex(), { color: 0x2f5a5c, side: THREE.DoubleSide, roughness: 0.95 }),
  strap: pbr(leatherTex(), { color: 0x2e2622 }),
  hull: pbr(hullTex(), { color: 0xffffff, metalness: 0.3, roughness: 1, bump: 0.5 }),
});

/** Tattered Nihil banner on a pole: a jagged stripe pattern in red and teal. */
export function nihilBanner(batch: PropBatch, mats: ReturnType<typeof NIHIL_MATS>, at: THREE.Vector3, yaw: number) {
  batch.add(new THREE.CylinderGeometry(0.06, 0.08, 4.2, 6), mats.strap, at.clone().add(new THREE.Vector3(0, 2.1, 0)));
  const g = new THREE.PlaneGeometry(1.2, 2.2, 6, 8);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setZ(i, Math.sin(x * 4 + y * 2) * 0.06);
    if (y < -1.0) pos.setY(i, y + Math.abs(Math.sin(x * 23)) * 0.35);
  }
  g.computeVertexNormals();
  const off = new THREE.Vector3(Math.cos(yaw) * 0.65, 2.9, -Math.sin(yaw) * 0.65);
  batch.add(g, mats.rag, at.clone().add(off), new THREE.Euler(0, yaw, 0));
  for (const dy of [0.45, 0, -0.45]) batch.add(new THREE.BoxGeometry(1.0, 0.08, 0.02), mats.rag2, at.clone().add(off).add(new THREE.Vector3(0, dy, 0)).add(new THREE.Vector3(Math.sin(yaw) * 0.03, 0, Math.cos(yaw) * 0.03)), new THREE.Euler(0, yaw, (dy > 0 ? 0.15 : dy < 0 ? -0.15 : 0)));
}

/** Nihil gas canister rack with glowing hazard bands. */
export function gasCanisters(scene: THREE.Scene, batch: PropBatch, mats: ReturnType<typeof NIHIL_MATS>, at: THREE.Vector3, n = 3) {
  const band = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xb8ff3a).multiplyScalar(1.6), fog: false });
  for (let i = 0; i < n; i++) {
    const p = at.clone().add(new THREE.Vector3((i - (n - 1) / 2) * 0.62, 0.65, 0));
    batch.add(new THREE.CylinderGeometry(0.27, 0.27, 1.3, 14), mats.patch, p);
    batch.add(new THREE.SphereGeometry(0.27, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.patch, p.clone().add(new THREE.Vector3(0, 0.65, 0)));
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.07, 14), band);
    b.position.copy(p).add(new THREE.Vector3(0, 0.25, 0));
    markBloom(b);
    scene.add(b);
  }
}

/** Patchwork barricade of welded hull sheets. */
export function barricade(batch: PropBatch, mats: ReturnType<typeof NIHIL_MATS>, at: THREE.Vector3, yaw: number, len = 4) {
  const n = Math.round(len / 1.1);
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * 1.05;
    const p = at.clone().add(new THREE.Vector3(Math.cos(yaw) * o, 0.65 + (i % 2) * 0.1, -Math.sin(yaw) * o));
    batch.add(new THREE.BoxGeometry(1.1, 1.3 + (i % 3) * 0.2, 0.12), mats.patch, p, new THREE.Euler(0.05 * (i % 2 ? 1 : -1), yaw, 0.04 * (i % 3 - 1)));
  }
}
