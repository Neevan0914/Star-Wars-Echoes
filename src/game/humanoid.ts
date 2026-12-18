import * as THREE from 'three';
import { clothTex, goldTex, leatherTex, metalTex, pbr, skinTex } from '../core/textures';
import { markBloom } from '../core/renderer';
import { Lightsaber } from './saber';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HairStyle, HiltStyle } from './config';

export type JointName =
  | 'pivot' | 'drop' | 'spine' | 'head' | 'armL' | 'armR' | 'foreL' | 'foreR' | 'wristR' | 'wristL'
  | 'thighL' | 'thighR' | 'shinL' | 'shinR';
export type Vec3T = [number, number, number];
export type Pose = Partial<Record<JointName, Vec3T>>;
export interface ClipKey { t: number; pose: Pose }
export interface Clip { keys: ClipKey[] }

const JOINTS: JointName[] = ['pivot', 'drop', 'spine', 'head', 'armL', 'armR', 'foreL', 'foreR', 'wristR', 'wristL', 'thighL', 'thighR', 'shinL', 'shinR'];
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function sampleClip(clip: Clip, t: number, base: Pose): Pose {
  const keys = clip.keys;
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1];
  const u = easeIO(Math.min(1, Math.max(0, (t - a.t) / Math.max(1e-4, b.t - a.t))));
  const out: Pose = {};
  for (const j of JOINTS) {
    const pa = a.pose[j] ?? base[j];
    const pb = b.pose[j] ?? base[j];
    if (!pa && !pb) continue;
    const A = pa ?? [0, 0, 0], B = pb ?? [0, 0, 0];
    out[j] = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u];
  }
  return out;
}

// ---------------------------------------------------------------- Poses & clips
export const P = {
  guardSaber: {
    spine: [0.05, -0.25, 0], head: [0, 0.2, 0],
    armR: [-0.55, 0.55, -0.15], foreR: [-1.05, 0, 0], wristR: [1.85, 0, 0.35],
    armL: [-0.6, -0.65, 0.1], foreL: [-1.05, 0, 0], wristL: [0, 0, 0],
  } as Pose,
  relaxed: {
    spine: [0, 0, 0], head: [0, 0, 0],
    armR: [0.05, 0, -0.12], foreR: [-0.25, 0, 0], wristR: [1.4, 0, 0],
    armL: [0.05, 0, 0.12], foreL: [-0.25, 0, 0], wristL: [0, 0, 0],
  } as Pose,
  blaster: {
    spine: [0, -0.2, 0], armR: [-1.35, 0.2, 0], foreR: [-0.15, 0, 0], wristR: [0, 0, 0],
    armL: [-1.1, -0.45, 0], foreL: [-0.6, 0, 0],
  } as Pose,
  prod: {
    spine: [0.1, -0.2, 0], armR: [-0.7, 0.3, 0], foreR: [-0.9, 0, 0], wristR: [1.57, 0, 0],
    armL: [-0.8, -0.4, 0], foreL: [-0.8, 0, 0],
  } as Pose,
  block: {
    spine: [-0.05, -0.15, 0], head: [0, 0.1, 0],
    armR: [-1.15, 0.45, 0], foreR: [-0.75, 0, 0], wristR: [1.6, 0, 1.25],
    armL: [-1.1, -0.5, 0], foreL: [-0.9, 0, 0],
  } as Pose,
  sit: {
    drop: [-0.42, 0, 0], thighL: [-1.5, 0, 0.1], thighR: [-1.5, 0, -0.1], shinL: [1.45, 0, 0], shinR: [1.45, 0, 0],
    armR: [-0.5, 0, -0.15], foreR: [-0.9, 0, 0], armL: [-0.5, 0, 0.15], foreL: [-0.9, 0, 0], spine: [0.05, 0, 0],
  } as Pose,
};

export const CLIPS: Record<string, Clip> = {
  slash1: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.32, pose: { spine: [0.05, -0.7, 0], armR: [-1.35, -1.15, -0.2], foreR: [-0.35, 0, 0], wristR: [2.9, 0, 0.3], armL: [-0.3, -0.3, 0.4], foreL: [-0.6, 0, 0] } },
    { t: 0.62, pose: { spine: [0.12, 0.75, 0], armR: [-1.25, 1.25, 0.1], foreR: [-0.2, 0, 0], wristR: [2.8, 0, -0.2], armL: [-0.2, -0.1, 0.6], foreL: [-0.4, 0, 0] } },
    { t: 1, pose: P.guardSaber },
  ] },
  slash2: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.3, pose: { spine: [0.05, 0.7, 0], armR: [-1.2, 1.2, 0.1], foreR: [-0.5, 0, 0], wristR: [2.9, 0, -0.4], armL: [-0.2, -0.2, 0.5], foreL: [-0.5, 0, 0] } },
    { t: 0.62, pose: { spine: [0.1, -0.8, 0], armR: [-1.4, -1.2, -0.1], foreR: [-0.15, 0, 0], wristR: [2.7, 0, 0.4], armL: [-0.3, -0.3, 0.6], foreL: [-0.4, 0, 0] } },
    { t: 1, pose: P.guardSaber },
  ] },
  slash3: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.36, pose: { spine: [-0.25, -0.1, 0], head: [-0.15, 0, 0], armR: [-2.9, 0.25, 0], foreR: [-0.5, 0, 0], wristR: [2.5, 0, 0], armL: [-2.6, -0.3, 0], foreL: [-0.6, 0, 0] } },
    { t: 0.62, pose: { spine: [0.4, 0.05, 0], head: [0.1, 0, 0], armR: [-0.7, 0.2, 0], foreR: [-0.2, 0, 0], wristR: [2.7, 0, 0], armL: [-0.7, -0.3, 0], foreL: [-0.3, 0, 0], drop: [-0.12, 0, 0] } },
    { t: 1, pose: P.guardSaber },
  ] },
  thrust: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.4, pose: { spine: [0, -0.6, 0], armR: [-0.6, -0.4, 0], foreR: [-1.4, 0, 0], wristR: [3.0, 0, 0] } },
    { t: 0.6, pose: { spine: [0.25, 0.25, 0], armR: [-1.5, 0.15, 0], foreR: [0, 0, 0], wristR: [3.1, 0, 0], drop: [-0.1, 0, 0] } },
    { t: 1, pose: P.guardSaber },
  ] },
  slam: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.4, pose: { spine: [-0.3, 0, 0], armR: [-3.0, 0.1, 0], foreR: [-0.3, 0, 0], wristR: [2.6, 0, 0], armL: [-3.0, -0.1, 0], foreL: [-0.3, 0, 0], thighL: [-0.6, 0, 0], thighR: [-0.2, 0, 0], shinL: [0.8, 0, 0] } },
    { t: 0.6, pose: { spine: [0.6, 0, 0], armR: [-0.5, 0.1, 0], foreR: [0, 0, 0], wristR: [2.9, 0, 0], armL: [-0.5, -0.1, 0], foreL: [0, 0, 0], drop: [-0.3, 0, 0], thighL: [-1.0, 0, 0], shinL: [1.2, 0, 0], thighR: [0.3, 0, 0], shinR: [1.0, 0, 0] } },
    { t: 1, pose: P.guardSaber },
  ] },
  push: { keys: [
    { t: 0, pose: {} },
    { t: 0.3, pose: { spine: [-0.1, -0.5, 0], armL: [-1.0, 0.4, 0.4], foreL: [-1.5, 0, 0], wristL: [0, 0, 0] } },
    { t: 0.5, pose: { spine: [0.2, 0.3, 0], armL: [-1.6, -0.1, 0], foreL: [0, 0, 0], wristL: [-0.8, 0, 0], drop: [-0.06, 0, 0] } },
    { t: 1, pose: {} },
  ] },
  heal: { keys: [
    { t: 0, pose: {} },
    { t: 0.25, pose: { spine: [0.2, 0, 0], head: [0.4, 0, 0], armL: [-0.9, -0.6, 0], foreL: [-1.3, 0, 0], armR: [-0.7, 0.6, 0], foreR: [-1.3, 0, 0], wristR: [1.6, 0, 0], drop: [-0.12, 0, 0] } },
    { t: 0.8, pose: { spine: [0.15, 0, 0], head: [-0.2, 0, 0], armL: [-1.3, -0.4, -0.3], foreL: [-0.9, 0, 0], armR: [-1.2, 0.4, 0.3], foreR: [-0.9, 0, 0], wristR: [1.6, 0, 0], drop: [-0.08, 0, 0] } },
    { t: 1, pose: {} },
  ] },
  roll: { keys: [
    { t: 0, pose: {} },
    { t: 0.15, pose: { pivot: [0.6, 0, 0], drop: [-0.35, 0, 0], spine: [0.6, 0, 0], thighL: [-1.6, 0, 0], thighR: [-1.6, 0, 0], shinL: [2.0, 0, 0], shinR: [2.0, 0, 0], armL: [-1.0, 0, 0.3], armR: [-1.0, 0, -0.3], foreL: [-1.5, 0, 0], foreR: [-1.5, 0, 0], head: [0.6, 0, 0] } },
    { t: 0.75, pose: { pivot: [Math.PI * 2 - 0.3, 0, 0], drop: [-0.35, 0, 0], spine: [0.6, 0, 0], thighL: [-1.6, 0, 0], thighR: [-1.6, 0, 0], shinL: [2.0, 0, 0], shinR: [2.0, 0, 0], armL: [-1.0, 0, 0.3], armR: [-1.0, 0, -0.3], foreL: [-1.5, 0, 0], foreR: [-1.5, 0, 0], head: [0.6, 0, 0] } },
    { t: 1, pose: { pivot: [Math.PI * 2, 0, 0] } },
  ] },
  stagger: { keys: [
    { t: 0, pose: {} },
    { t: 0.25, pose: { spine: [-0.45, 0.3, 0], head: [-0.4, 0, 0], armL: [-0.4, 0, 0.9], armR: [-0.4, 0, -0.8], foreR: [-0.3, 0, 0], drop: [-0.05, 0, 0] } },
    { t: 1, pose: {} },
  ] },
  hurt: { keys: [
    { t: 0, pose: {} },
    { t: 0.3, pose: { spine: [-0.25, 0.2, 0], head: [-0.25, 0, 0] } },
    { t: 1, pose: {} },
  ] },
  death: { keys: [
    { t: 0, pose: {} },
    { t: 0.3, pose: { spine: [-0.4, 0, 0], head: [-0.4, 0, 0], drop: [-0.3, 0, 0], thighL: [-0.8, 0, 0], shinL: [1.4, 0, 0], thighR: [-0.6, 0, 0], shinR: [1.2, 0, 0] } },
    { t: 1, pose: { pivot: [-1.45, 0, 0], drop: [-0.78, 0, 0], spine: [-0.1, 0, 0], head: [0.2, 0.4, 0], armL: [-2.6, 0, 0.6], armR: [-2.4, 0, -0.5], foreR: [-0.2, 0, 0], foreL: [-0.2, 0, 0], thighL: [-0.2, 0, 0.1], thighR: [0, 0, -0.1], shinL: [0.4, 0, 0] } },
  ] },
  jab: { keys: [
    { t: 0, pose: P.prod },
    { t: 0.5, pose: { spine: [0, -0.5, 0], armR: [-0.4, 0.3, 0], foreR: [-1.4, 0, 0], wristR: [1.57, 0, 0], armL: [-0.5, -0.2, 0], foreL: [-1.3, 0, 0] } },
    { t: 0.65, pose: { spine: [0.25, 0.3, 0], armR: [-1.45, 0.1, 0], foreR: [-0.05, 0, 0], wristR: [1.57, 0, 0], armL: [-1.3, -0.2, 0], foreL: [-0.2, 0, 0], drop: [-0.05, 0, 0] } },
    { t: 1, pose: P.prod },
  ] },
  shoot: { keys: [
    { t: 0, pose: P.blaster },
    { t: 0.2, pose: { spine: [-0.15, -0.2, 0], armR: [-1.7, 0.2, 0], foreR: [-0.2, 0, 0] } },
    { t: 1, pose: P.blaster },
  ] },
  cast: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.45, pose: { spine: [-0.15, -0.6, 0], armL: [-0.6, 0.9, 0.6], foreL: [-1.6, 0, 0], armR: [-0.3, 0.2, -0.4], foreR: [-0.6, 0, 0] } },
    { t: 0.6, pose: { spine: [0.2, 0.4, 0], armL: [-1.55, -0.15, 0], foreL: [-0.05, 0, 0], wristL: [-0.6, 0, 0], armR: [-0.3, 0.2, -0.4], foreR: [-0.6, 0, 0] } },
    { t: 1, pose: P.guardSaber },
  ] },
  roar: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.3, pose: { spine: [-0.4, 0, 0], head: [-0.5, 0, 0], armL: [-0.3, 0, 1.3], armR: [-0.3, 0, -1.3], foreL: [-0.3, 0, 0], foreR: [-0.3, 0, 0], drop: [-0.1, 0, 0] } },
    { t: 0.8, pose: { spine: [-0.45, 0, 0], head: [-0.55, 0, 0], armL: [-0.3, 0, 1.4], armR: [-0.3, 0, -1.4], foreL: [-0.3, 0, 0], foreR: [-0.3, 0, 0], drop: [-0.1, 0, 0] } },
    { t: 1, pose: P.guardSaber },
  ] },
  channel: { keys: [
    { t: 0, pose: { spine: [0.1, -0.3, 0], armL: [-1.5, -0.1, 0], foreL: [0, 0, 0], wristL: [-0.7, 0, 0], armR: [-0.3, 0.2, -0.3], foreR: [-0.7, 0, 0], wristR: [1.6, 0, 0] } },
    { t: 1, pose: { spine: [0.15, -0.25, 0], armL: [-1.55, -0.05, 0], foreL: [0, 0, 0], wristL: [-0.7, 0, 0], armR: [-0.3, 0.2, -0.3], foreR: [-0.7, 0, 0], wristR: [1.6, 0, 0] } },
  ] },
  throw: { keys: [
    { t: 0, pose: P.guardSaber },
    { t: 0.4, pose: { spine: [0, -0.9, 0], armR: [-1.6, -1.4, 0], foreR: [-0.3, 0, 0], wristR: [2.8, 0, 0] } },
    { t: 0.6, pose: { spine: [0.1, 0.6, 0], armR: [-1.5, 0.9, 0], foreR: [0, 0, 0], wristR: [2.8, 0, 0] } },
    { t: 1, pose: P.relaxed },
  ] },
  wave: { keys: [
    { t: 0, pose: {} },
    { t: 0.4, pose: { armR: [-0.5, 0.2, -2.4], foreR: [-0.6, 0, 0] } },
    { t: 0.7, pose: { armR: [-0.5, 0.2, -2.3], foreR: [-0.9, 0, 0] } },
    { t: 1, pose: {} },
  ] },
};

// ---------------------------------------------------------------- Model
export interface HumanoidOpts {
  robe: number;
  robeAccent?: number;
  skin: number;
  hair: HairStyle;
  hairColor?: number;
  scale?: number;
  headScale?: number;
  bulk?: number;
  weapon?: 'saber' | 'staff' | 'blaster' | 'prod' | 'none';
  saberColor?: number;
  hilt?: HiltStyle;
  helmet?: 'vexion' | 'apprentice' | 'scav' | 'nihil' | 'eye' | null;
  /** Mismatched armor plate colors (Nihil). */
  armor?: number[];
  eyeGlow?: number;
  cape?: number;
  goldTrim?: boolean;
  saberLight?: boolean;
}


const lathe = (pts: [number, number][], seg = 16, phiStart = 0, phiLength = Math.PI * 2) =>
  new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg, phiStart, phiLength);

/** Jag the bottom ring of a lathe skirt for a ragged hem. */
function ragHem(g: THREE.BufferGeometry, bottom: number, amt: number) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getY(i) - bottom) < 1e-3) pos.setY(i, bottom + Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1) * amt);
  }
  g.computeVertexNormals();
}

/** Collects body-part geometry per bone and material, then merges each set into one mesh (few draw calls, lots of detail). */
class Parts {
  private sets = new Map<THREE.Object3D, Map<THREE.Material, THREE.BufferGeometry[]>>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0], sc: [number, number, number] = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    this.m.compose(new THREE.Vector3(...p), this.q.setFromEuler(this.e.set(...r)), new THREE.Vector3(...sc));
    g.applyMatrix4(this.m);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    let byMat = this.sets.get(parent);
    if (!byMat) { byMat = new Map(); this.sets.set(parent, byMat); }
    const list = byMat.get(mat) ?? [];
    list.push(g);
    byMat.set(mat, list);
  }
  flush() {
    for (const [parent, byMat] of this.sets) {
      for (const [mat, list] of byMat) {
        const merged = mergeGeometries(list);
        list.forEach((g) => g.dispose());
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
      }
    }
    this.sets.clear();
  }
}

const jointsInit = (): Record<JointName, THREE.Object3D> => ({} as any);

export class Humanoid {
  root = new THREE.Group();
  pivot = new THREE.Group();
  hips = new THREE.Group();
  j = jointsInit();
  saber: Lightsaber | null = null;
  weaponTip: THREE.Object3D | null = null;
  flashMats: THREE.MeshStandardMaterial[] = [];
  private cur: Record<string, Vec3T> = {};
  private flashT = 0;
  private flashColor = new THREE.Color(1, 1, 1);
  private walkPhase = 0;
  private stepCb: (() => void) | null = null;
  private lastStepSign = 0;
  speed01 = 0;
  basePose: Pose = P.relaxed;
  action: { clip: Clip; t: number; dur: number; loop: boolean; hold: boolean; weight: number } | null = null;
  overlay: Pose | null = null;
  overlayW = 0;
  sitting = false;
  capeMesh: THREE.Mesh | null = null;
  readonly scale: number;
  headGroup!: THREE.Group;
  hairGroup = new THREE.Group();
  eyeMats: THREE.Material[] = [];
  private mats: Record<string, THREE.MeshStandardMaterial> = {};
  private opts: HumanoidOpts;

  constructor(opts: HumanoidOpts) {
    this.opts = opts;
    const s = (this.scale = opts.scale ?? 1);
    const b = opts.bulk ?? 1;
    const outfit = opts.helmet === 'vexion' ? 'sith' : opts.helmet === 'apprentice' ? 'apprentice' : opts.helmet === 'scav' ? 'scav' : opts.helmet === 'nihil' ? 'nihil' : opts.helmet === 'eye' ? 'eye' : 'jedi';
    const robe = pbr(clothTex(), { color: opts.robe, roughness: 0.95, bump: 0.8, side: THREE.DoubleSide });
    const accent = pbr(clothTex(), { color: opts.robeAccent ?? new THREE.Color(opts.robe).multiplyScalar(0.62).getHex(), roughness: 0.95, bump: 0.8, side: THREE.DoubleSide });
    const under = pbr(clothTex(), { color: outfit === 'jedi' ? new THREE.Color(opts.robe).lerp(new THREE.Color(0x5a4636), 0.55).getHex() : 0x2a2428, roughness: 0.9, bump: 0.6, side: THREE.DoubleSide });
    const skin = pbr(skinTex(), { color: opts.skin, roughness: 0.62, bump: 0.3 });
    const lip = pbr(skinTex(), { color: new THREE.Color(opts.skin).multiplyScalar(0.62).getHex(), roughness: 0.5, bump: 0.2 });
    const leather = pbr(leatherTex(), { color: outfit === 'scav' ? 0x4a3526 : 0x3a2a20, roughness: 0.7, bump: 0.8, side: THREE.DoubleSide });
    const hairM = pbr(clothTex(), { color: opts.hairColor ?? 0x2a1d15, roughness: 0.75, bump: 1.5 });
    const gold = pbr(goldTex(), { color: 0xd8b25a, metalness: 1, roughness: 0.4, envMapIntensity: 3 });
    const helm = pbr(metalTex(), { color: 0x1d1c22, metalness: 0.85, roughness: 0.38, bump: 0.4 });
    const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.25 });
    const iris = new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.15 });
    this.mats = { robe, accent, under, skin, lip, leather, hairM, gold, helm, eyeWhite, iris };
    this.flashMats.push(robe, accent, under, skin, lip, leather, hairM, gold, helm, eyeWhite, iris);
    const trim = opts.goldTrim ? gold : leather;
    const armorCols = opts.armor ?? [0x8a3a2a, 0x3e6a6a, 0xb8ae98];
    const armor = armorCols.map((c) => pbr(metalTex(), { color: c, metalness: 0.55, roughness: 0.55, bump: 0.6 }));
    this.flashMats.push(...armor);
    const A = (i: number) => armor[i % armor.length];

    const B = new Parts();
    this.root.add(this.pivot);
    this.pivot.position.y = 0.95;
    this.pivot.add(this.hips);
    const J = this.j;
    J.pivot = this.pivot;
    J.drop = this.hips;
    const H = this.hips;

    // ---------------------------------------------------------------- hips, belt & skirts
    B.add(H, lathe([[0.13, -0.08], [0.16, -0.02], [0.165, 0.06], [0.155, 0.12]], 18), under, [0, 0, 0], [0, 0, 0], [1.12 * b, 1, 0.82 * b]);
    // inner tunic skirt (full) + outer robe skirt open at the front
    const innerSkirt = lathe([[0.215, -0.4], [0.2, -0.22], [0.18, -0.02], [0.166, 0.1]], 22);
    const outerPts: [number, number][] = [[0.31, -0.62], [0.27, -0.42], [0.22, -0.18], [0.185, 0.04], [0.175, 0.1]];
    const outerSkirt = lathe(outerPts, 26, 0.42, Math.PI * 2 - 0.84);
    if (outfit === 'scav') ragHem(outerSkirt, -0.62, 0.08);
    B.add(H, innerSkirt, outfit === 'scav' ? robe : accent, [0, 0, 0], [0, 0, 0], [b, 1, 0.84 * b]);
    B.add(H, outerSkirt, robe, [0, 0, 0], [0, 0, 0], [b, 1, 0.86 * b]);
    if (opts.goldTrim) B.add(H, lathe([[0.312, -0.625], [0.302, -0.585]], 26, 0.42, Math.PI * 2 - 0.84), gold, [0, 0, 0], [0, 0, 0], [b * 1.01, 1, 0.86 * b * 1.01]);
    // sash + belt + buckle + pouches + saber clip
    B.add(H, new THREE.CylinderGeometry(0.172, 0.176, 0.1, 22, 1, true), outfit === 'jedi' ? accent : leather, [0, 0.1, 0], [0, 0, 0], [b, 1, 0.8 * b]);
    B.add(H, new THREE.TorusGeometry(0.178, 0.014, 6, 26), leather, [0, 0.085, 0], [Math.PI / 2, 0, 0], [b, 0.8 * b, 1]);
    B.add(H, new THREE.BoxGeometry(0.075, 0.055, 0.02), opts.goldTrim === false ? leather : gold, [0, 0.085, 0.146 * b]);
    for (const a of [0.95, 1.6, -0.95, -1.6, Math.PI]) {
      const r = 0.176 * b;
      B.add(H, new THREE.BoxGeometry(0.05, 0.055, 0.028), leather, [Math.sin(a) * r, 0.06, Math.cos(a) * r * 0.8], [0, a, 0]);
      B.add(H, new THREE.BoxGeometry(0.054, 0.016, 0.032), leather, [Math.sin(a) * r, 0.098, Math.cos(a) * r * 0.8], [0.15, a, 0]);
    }
    if (outfit === 'jedi') B.add(H, new THREE.CylinderGeometry(0.02, 0.02, 0.06, 8), helm, [0.17 * b, 0.02, 0.05], [0, 0, 0.2]);

    // ---------------------------------------------------------------- legs
    for (const side of [1, -1]) {
      const thigh = new THREE.Group();
      thigh.position.set(0.095 * side * b, -0.02, 0);
      H.add(thigh);
      B.add(thigh, lathe([[0.056, -0.44], [0.062, -0.32], [0.072, -0.14], [0.08, -0.02], [0.07, 0.04]], 14), under, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      const shin = new THREE.Group();
      shin.position.y = -0.44;
      thigh.add(shin);
      B.add(shin, new THREE.SphereGeometry(0.06, 12, 8), under, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      // boot shaft with flared cuff, ankle, foot & sole
      B.add(shin, lathe([[0.05, -0.4], [0.052, -0.3], [0.06, -0.16], [0.07, -0.06], [0.078, -0.02], [0.074, 0.0]], 16), leather, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      B.add(shin, new THREE.TorusGeometry(0.074, 0.01, 6, 16), leather, [0, -0.04, 0], [Math.PI / 2, 0, 0], [b, b, 1]);
      B.add(shin, new THREE.CapsuleGeometry(0.046, 0.12, 4, 10), leather, [0, -0.412, 0.05], [Math.PI / 2, 0, 0], [1.12 * b, 1, 0.78]);
      B.add(shin, new THREE.BoxGeometry(0.1 * b, 0.022, 0.225), helm, [0, -0.445, 0.045]);
      if (outfit === 'sith') B.add(shin, new THREE.BoxGeometry(0.07, 0.16, 0.03), helm, [0, -0.15, 0.06], [0.08, 0, 0]);
      if (outfit === 'nihil') B.add(shin, new THREE.SphereGeometry(0.06, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), A(side === 1 ? 0 : 2), [0, 0.0, 0.04], [Math.PI / 2, 0, 0], [b, 1, 0.8]);
      if (side === 1) { J.thighL = thigh; J.shinL = shin; } else { J.thighR = thigh; J.shinR = shin; }
    }

    // ---------------------------------------------------------------- torso
    const spine = new THREE.Group();
    spine.position.y = 0.1;
    H.add(spine);
    J.spine = spine;
    const chestPts: [number, number][] = [[0.15, -0.03], [0.158, 0.08], [0.176, 0.2], [0.19, 0.31], [0.186, 0.4], [0.155, 0.47], [0.1, 0.52], [0.055, 0.56]];
    B.add(spine, lathe(chestPts, 24), outfit === 'scav' ? robe : under, [0, 0, 0], [0, 0, 0], [1.18 * b, 1, 0.74 * b]);
    if (outfit !== 'scav' && outfit !== 'nihil') {
      // outer tunic over a contrasting undershirt showing in a V at the collar
      B.add(spine, lathe(chestPts.map(([r, y]) => [r + 0.01, y] as [number, number]), 24), outfit === 'jedi' ? robe : accent, [0, 0, 0], [0, 0, 0], [1.18 * b, 1, 0.74 * b]);
      const vShape = new THREE.Shape([new THREE.Vector2(-0.05, 0.075), new THREE.Vector2(0.05, 0.075), new THREE.Vector2(0, -0.075)]);
      B.add(spine, new THREE.ExtrudeGeometry(vShape, { depth: 0.012, bevelEnabled: false }), under, [0, 0.465, 0.128 * b], [-0.62, 0, 0]);
      for (const sd of [1, -1]) {
        B.add(spine, new THREE.BoxGeometry(0.016, 0.165, 0.012), trim, [0.028 * sd, 0.465, 0.146 * b], [-0.62, 0, -0.33 * sd]);
      }
      // tabard strips front/back
      B.add(spine, new THREE.BoxGeometry(0.115 * b, 0.5, 0.014), outfit === 'jedi' ? accent : helm, [0, 0.1, 0.148 * b], [-0.06, 0, 0]);
      B.add(spine, new THREE.BoxGeometry(0.115 * b, 0.5, 0.014), outfit === 'jedi' ? accent : helm, [0, 0.1, -0.142 * b], [0.06, 0, 0]);
      if (opts.goldTrim) for (const sd of [1, -1]) {
        B.add(spine, new THREE.BoxGeometry(0.012, 0.5, 0.016), gold, [0.058 * sd * b, 0.1, 0.152 * b], [-0.06, 0, 0]);
      }
    }
    // collar + shoulder mantle with trimmed edge
    B.add(spine, new THREE.TorusGeometry(0.074, 0.026, 8, 20), outfit === 'sith' ? helm : robe, [0, 0.56, 0.0], [Math.PI / 2 + 0.15, 0, 0], [1.05, 0.95, 1]);
    // sloped shoulder yoke
    B.add(spine, lathe([[0.17, 0.27], [0.196, 0.34], [0.2, 0.39], [0.185, 0.44], [0.15, 0.49], [0.1, 0.53], [0.065, 0.555]], 26), robe, [0, 0, 0], [0, 0, 0], [1.24 * b, 1, 0.8 * b]);
    if (outfit === 'jedi' && opts.hair !== 'hood') {
      // lowered hood folded behind the neck
      B.add(spine, new THREE.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), robe, [0, 0.5, -0.12 * b], [-1.2, 0, 0], [1.25, 0.7, 0.9]);
    }
    if (outfit === 'sith') {
      // armored breastplate + abdominal bands
      B.add(spine, lathe([[0.19, 0.1], [0.2, 0.22], [0.205, 0.32], [0.19, 0.42], [0.15, 0.48]], 16, -1.15, 2.3), helm, [0, 0, 0], [0, 0, 0], [1.2 * b, 1, 0.8 * b]);
      for (const y of [0.02, 0.07]) B.add(spine, new THREE.CylinderGeometry(0.165, 0.165, 0.03, 18, 1, true, -1.2, 2.4), helm, [0, y, 0], [0, 0, 0], [1.18 * b, 1, 0.8 * b]);
      B.add(spine, new THREE.BoxGeometry(0.05, 0.04, 0.02), gold, [0, 0.3, 0.17 * b]);
    }
    if (outfit === 'scav') {
      // bandolier, chest straps and a scrap backpack
      B.add(spine, new THREE.TorusGeometry(0.22, 0.016, 6, 28), leather, [0, 0.27, 0], [Math.PI / 2, 0.75, 0], [1.05 * b, 0.82 * b, 1]);
      for (let i = 0; i < 5; i++) B.add(spine, new THREE.BoxGeometry(0.025, 0.04, 0.02), helm, [-0.13 + i * 0.06, 0.18 + i * 0.065, 0.15 * b], [0, 0, 0.75]);
      B.add(spine, new THREE.BoxGeometry(0.22, 0.26, 0.12), leather, [0, 0.28, -0.2 * b], [0.08, 0, 0]);
      B.add(spine, new THREE.BoxGeometry(0.18, 0.06, 0.13), helm, [0, 0.42, -0.2 * b], [0.08, 0, 0]);
      B.add(spine, new THREE.CylinderGeometry(0.006, 0.006, 0.3, 4), helm, [0.08, 0.55, -0.24 * b], [-0.2, 0, 0.1]);
      B.add(spine, new THREE.CylinderGeometry(0.04, 0.04, 0.2, 10), helm, [0.13, 0.25, -0.2 * b], [0, 0, 0]);
    }
    if (outfit === 'apprentice') {
      B.add(spine, new THREE.TorusGeometry(0.2, 0.02, 6, 26), accent, [0, 0.25, 0], [Math.PI / 2, -0.7, 0], [1.05 * b, 0.8 * b, 1]);
    }
    if (outfit === 'nihil') {
      // mismatched salvaged plates over a padded jacket, ragged scarf, gas canisters on the belt
      B.add(spine, lathe([[0.19, 0.1], [0.2, 0.22], [0.203, 0.33], [0.185, 0.43]], 12, -0.25, 1.75), A(0), [0, 0, 0], [0, 0, 0], [1.2 * b, 1, 0.8 * b]);
      B.add(spine, lathe([[0.19, 0.16], [0.198, 0.26], [0.19, 0.36]], 10, -1.9, 1.3), A(1), [0, 0, 0], [0, 0, 0], [1.2 * b, 1, 0.8 * b]);
      for (const y of [0.02, 0.07]) B.add(spine, new THREE.CylinderGeometry(0.165, 0.165, 0.035, 18, 1, true, -1.5, 3), A(2), [0, y, 0], [0, 0, 0], [1.16 * b, 1, 0.78 * b]);
      for (let i = 0; i < 4; i++) B.add(spine, new THREE.BoxGeometry(0.022, 0.022, 0.01), helm, [0.12 * b - i * 0.025, 0.36 - i * 0.04, 0.155 * b], [0, 0, 0.6]);
      B.add(spine, new THREE.TorusGeometry(0.085, 0.035, 8, 18), robe, [0, 0.54, 0.0], [Math.PI / 2 + 0.25, 0, 0.2], [1.1, 0.95, 1]);
      B.add(spine, new THREE.BoxGeometry(0.06, 0.22, 0.015), robe, [0.06, 0.42, 0.13 * b], [-0.25, 0, -0.25]);
      B.add(spine, new THREE.BoxGeometry(0.05, 0.16, 0.015), robe, [0.02, 0.4, 0.14 * b], [-0.2, 0, 0.15]);
      B.add(H, new THREE.CylinderGeometry(0.028, 0.028, 0.1, 12), A(1), [-0.13 * b, 0.05, 0.1 * b], [0.1, 0, 0]);
      B.add(H, new THREE.CylinderGeometry(0.028, 0.028, 0.1, 12), A(2), [-0.17 * b, 0.05, 0.02], [0.1, 0, 0]);
      B.add(spine, new THREE.BoxGeometry(0.2, 0.24, 0.09), leather, [0, 0.27, -0.18 * b]);
      B.add(spine, new THREE.CylinderGeometry(0.035, 0.035, 0.24, 12), A(0), [0.07, 0.28, -0.24 * b], [0, 0, 0]);
    }
    if (outfit === 'eye') {
      // high armored collar and crossing chest straps
      B.add(spine, new THREE.CylinderGeometry(0.1, 0.13, 0.12, 20, 1, true, Math.PI * 0.3, Math.PI * 1.4), helm, [0, 0.58, -0.01]);
      for (const sd of [1, -1]) B.add(spine, new THREE.BoxGeometry(0.03, 0.5, 0.014), leather, [0.06 * sd, 0.26, 0.15 * b], [-0.05, 0, 0.45 * sd]);
      B.add(spine, new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16), gold, [0, 0.27, 0.158 * b], [Math.PI / 2, 0, 0]);
    }

    // ---------------------------------------------------------------- neck & head
    const neck = new THREE.Group();
    neck.position.y = 0.54;
    spine.add(neck);
    B.add(neck, new THREE.CylinderGeometry(0.054, 0.064, 0.1, 14), skin, [0, 0.02, 0]);
    const head = new THREE.Group();
    head.position.y = 0.07;
    head.scale.setScalar(opts.headScale ?? 1);
    neck.add(head);
    J.head = neck;
    this.headGroup = head;
    const face = !opts.helmet;
    B.add(head, new THREE.SphereGeometry(0.112, 24, 18), skin, [0, 0.118, -0.006], [0, 0, 0], [0.9, 1.06, 0.98]);
    B.add(head, new THREE.SphereGeometry(0.08, 18, 12), skin, [0, 0.058, 0.024], [0, 0, 0], [0.92, 0.76, 1]);
    if (face) {
      B.add(head, new THREE.SphereGeometry(0.03, 10, 8), skin, [0, 0.032, 0.08], [0, 0, 0], [1.15, 0.9, 0.9]);
      for (const sd of [1, -1]) {
        B.add(head, new THREE.SphereGeometry(0.024, 10, 8), skin, [0.05 * sd, 0.088, 0.056], [0, 0, 0], [1, 0.75, 0.6]);
        B.add(head, new THREE.SphereGeometry(0.026, 10, 8), skin, [0.103 * sd, 0.112, -0.004], [0, 0, 0], [0.42, 1, 0.75]);
        // eye: white, iris, upper lid
        B.add(head, new THREE.SphereGeometry(0.0155, 10, 8), eyeWhite, [0.038 * sd, 0.116, 0.088]);
        if (opts.eyeGlow === undefined) B.add(head, new THREE.SphereGeometry(0.0085, 8, 6), iris, [0.038 * sd, 0.116, 0.101]);
        B.add(head, new THREE.SphereGeometry(0.017, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.42), skin, [0.038 * sd, 0.117, 0.088], [0.35, 0, 0]);
        B.add(head, new THREE.BoxGeometry(0.034, 0.007, 0.01), hairM, [0.041 * sd, 0.141, 0.101], [0.1, 0, 0.12 * sd]);
      }
      B.add(head, new THREE.BoxGeometry(0.1, 0.014, 0.022), skin, [0, 0.134, 0.093]);
      B.add(head, new THREE.BoxGeometry(0.018, 0.05, 0.024), skin, [0, 0.104, 0.103], [-0.3, 0, 0]);
      B.add(head, new THREE.SphereGeometry(0.0125, 10, 8), skin, [0, 0.084, 0.114], [0, 0, 0], [1.2, 0.85, 1]);
      B.add(head, new THREE.CapsuleGeometry(0.0065, 0.026, 4, 8), lip, [0, 0.052, 0.1], [0, 0, Math.PI / 2], [1, 1, 0.8]);
      B.add(head, new THREE.CapsuleGeometry(0.005, 0.02, 4, 8), lip, [0, 0.044, 0.098], [0, 0, Math.PI / 2], [1, 1, 0.8]);
    }
    const glow = opts.eyeGlow;
    if (glow !== undefined) {
      const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).multiplyScalar(3), fog: false });
      this.eyeMats.push(eyeMat);
      for (const sd of [1, -1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), eyeMat);
        eye.position.set(0.04 * sd, 0.125, 0.1);
        eye.scale.set(1.3, 0.8, 0.6);
        markBloom(eye);
        head.add(eye);
      }
    }
    head.add(this.hairGroup);
    this.buildHair(opts.hair, robe, hairM);
    if (opts.helmet) this.buildHelmet(opts.helmet, helm, robe, gold, B, armor);

    // ---------------------------------------------------------------- arms
    for (const side of [1, -1]) {
      const arm = new THREE.Group();
      arm.rotation.order = 'YXZ';
      arm.position.set(0.215 * side * b, 0.45, 0);
      spine.add(arm);
      B.add(arm, new THREE.SphereGeometry(0.068, 14, 10), robe, [0, -0.01, 0], [0, 0, 0], [b, 1, b]);
      B.add(arm, lathe([[0.048, -0.29], [0.052, -0.2], [0.058, -0.06], [0.06, 0.0]], 14), under, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      B.add(arm, lathe([[0.07, -0.25], [0.068, -0.12], [0.067, -0.02]], 14), robe, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      if (outfit === 'nihil' && (side === 1 || b > 1.05)) {
        B.add(arm, new THREE.SphereGeometry(0.09, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), A(side === 1 ? 1 : 2), [0, 0.0, 0], [0, 0, -0.4 * side], [b, 0.75, b]);
        B.add(arm, new THREE.BoxGeometry(0.08, 0.06, 0.1), A(side === 1 ? 2 : 0), [0.03 * side, -0.08, 0], [0, 0, -0.3 * side]);
      }
      if (outfit === 'eye') {
        B.add(arm, new THREE.SphereGeometry(0.09, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), helm, [0, 0.0, 0], [0, 0, -0.35 * side], [b, 0.7, b]);
        B.add(arm, new THREE.TorusGeometry(0.075, 0.006, 6, 20, Math.PI), gold, [0, -0.005, 0], [0, Math.PI / 2, -0.35 * side], [b, 0.9, 1]);
      }
      if (outfit === 'sith') {
        B.add(arm, new THREE.SphereGeometry(0.095, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), helm, [0, 0.0, 0], [0, 0, -0.35 * side], [b, 0.8, b]);
        B.add(arm, new THREE.ConeGeometry(0.018, 0.09, 6), helm, [0.055 * side, 0.07, 0], [0, 0, -0.6 * side]);
      }
      const fore = new THREE.Group();
      fore.position.y = -0.29;
      arm.add(fore);
      B.add(fore, new THREE.SphereGeometry(0.05, 12, 8), under, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      B.add(fore, lathe([[0.038, -0.27], [0.043, -0.2], [0.048, -0.1], [0.05, -0.02]], 14), outfit === 'sith' || outfit === 'nihil' || outfit === 'eye' ? helm : leather, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      // bell sleeve flaring open over the forearm
      B.add(fore, lathe([[0.098, -0.21], [0.082, -0.12], [0.066, -0.02], [0.062, 0.02]], 16), robe, [0, 0, 0], [0, 0, 0], [b, 1, b]);
      if (opts.goldTrim) B.add(fore, new THREE.TorusGeometry(0.097, 0.006, 6, 20), gold, [0, -0.205, 0], [Math.PI / 2, 0, 0], [b, b, 1]);
      if (outfit === 'apprentice' || outfit === 'scav') for (const y of [-0.2, -0.24]) B.add(fore, new THREE.TorusGeometry(0.044, 0.008, 6, 14), leather, [0, y, 0], [Math.PI / 2 + 0.2, 0, 0]);
      const wrist = new THREE.Group();
      wrist.position.y = -0.28;
      fore.add(wrist);
      const grips = opts.weapon && opts.weapon !== 'none';
      if (grips) this.buildFist(B, wrist, outfit === 'sith' || outfit === 'eye' ? helm : outfit === 'nihil' ? leather : skin, side);
      else this.buildOpenHand(B, fore, skin, side);
      if (side === 1) { J.armL = arm; J.foreL = fore; J.wristL = wrist; } else { J.armR = arm; J.foreR = fore; J.wristR = wrist; }
    }

    // ---------------------------------------------------------------- cape
    if (opts.cape !== undefined) {
      const capeM = pbr(clothTex(), { color: opts.cape, roughness: 0.9, side: THREE.DoubleSide });
      this.flashMats.push(capeM);
      const g = new THREE.PlaneGeometry(0.62 * b, 1.25, 10, 14);
      g.translate(0, -0.62, 0);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i);
        const folds = Math.sin((x / (0.62 * b)) * Math.PI * 5) * 0.018 * Math.min(1, -y * 1.5);
        pos.setZ(i, -Math.cos((x / (0.62 * b)) * Math.PI) * 0.06 - y * 0.06 + folds);
        pos.setX(i, x * (1 + -y * 0.35));
        if (y < -1.2) pos.setY(i, y + Math.sin(x * 40) * 0.02);
      }
      g.computeVertexNormals();
      const cape = new THREE.Mesh(g, capeM);
      cape.castShadow = true;
      cape.position.set(0, 0.5, -0.17 * b);
      spine.add(cape);
      this.capeMesh = cape;
    }

    // ---------------------------------------------------------------- weapon
    const weapon = opts.weapon ?? 'none';
    if (weapon === 'saber' || weapon === 'staff') {
      this.saber = new Lightsaber(opts.saberColor ?? 0x2f7bff, opts.hilt ?? 'classic', 1.05, { staff: weapon === 'staff', noLight: opts.saberLight === false });
      this.saber.group.position.set(0, -0.01, 0.0);
      J.wristR.add(this.saber.group);
    } else if (weapon === 'blaster') {
      const g = new THREE.Group();
      const metal = pbr(metalTex(), { color: 0x4a4440, metalness: 0.7, roughness: 0.55 });
      this.flashMats.push(metal);
      B.add(g, new THREE.BoxGeometry(0.05, 0.065, 0.3), metal, [0, 0, 0.1]);
      B.add(g, new THREE.CylinderGeometry(0.016, 0.014, 0.24, 10), metal, [0, 0.012, 0.36], [Math.PI / 2, 0, 0]);
      B.add(g, new THREE.CylinderGeometry(0.024, 0.024, 0.03, 10), metal, [0, 0.012, 0.47], [Math.PI / 2, 0, 0]);
      B.add(g, new THREE.CylinderGeometry(0.018, 0.018, 0.12, 10), metal, [0, 0.055, 0.12], [Math.PI / 2, 0, 0]);
      B.add(g, new THREE.BoxGeometry(0.03, 0.1, 0.05), leather, [0, -0.06, 0.0], [0.25, 0, 0]);
      B.add(g, new THREE.BoxGeometry(0.035, 0.05, 0.12), leather, [0, -0.01, -0.1]);
      const tip = new THREE.Object3D(); tip.position.set(0, 0.012, 0.49); g.add(tip);
      this.weaponTip = tip;
      g.rotation.set(Math.PI / 2, 0, 0);
      g.position.set(0, -0.02, 0.0);
      J.wristR.add(g);
    } else if (weapon === 'prod') {
      const g = new THREE.Group();
      const wood = pbr(leatherTex(), { color: 0x5a3c26, roughness: 0.85 });
      this.flashMats.push(wood);
      B.add(g, new THREE.CylinderGeometry(0.017, 0.02, 1.2, 8), wood, [0, 0.25, 0]);
      for (const y of [0.05, 0.12, 0.7]) B.add(g, new THREE.TorusGeometry(0.022, 0.006, 6, 10), leather, [0, y, 0], [Math.PI / 2, 0, 0]);
      B.add(g, new THREE.CylinderGeometry(0.03, 0.02, 0.07, 8), helm, [0, 0.82, 0]);
      for (const a of [0, 2.1, 4.2]) B.add(g, new THREE.BoxGeometry(0.008, 0.08, 0.008), helm, [Math.sin(a) * 0.03, 0.87, Math.cos(a) * 0.03], [Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3]);
      const tipM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa31a).multiplyScalar(2.5), fog: false });
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), tipM);
      tip.position.set(0, 0.9, 0);
      markBloom(tip);
      g.add(tip);
      this.weaponTip = tip;
      J.wristR.add(g);
    }
    B.flush();
    this.root.scale.setScalar(s);
    this.applyPose(this.basePose, true);
  }

  /** A closed fist wrapped around the wrist-local Y axis (where a hilt sits). Knuckles face +Z. */
  private buildFist(B: Parts, wrist: THREE.Object3D, mat: THREE.Material, side: number) {
    B.add(wrist, new THREE.SphereGeometry(0.042, 12, 10), mat, [0, 0.0, -0.016], [0, 0, 0], [0.95, 1.15, 0.85]);
    for (let i = 0; i < 4; i++) {
      const y = 0.03 - i * 0.02;
      B.add(wrist, new THREE.TorusGeometry(0.024, 0.0105, 6, 10, Math.PI * 1.25), mat, [0, y, 0.004], [Math.PI / 2, 0, -Math.PI * 0.12], [1, 1, 1]);
    }
    B.add(wrist, new THREE.CapsuleGeometry(0.011, 0.035, 4, 8), mat, [0.026 * side, 0.04, 0.012], [0.2, 0, 0.6 * side]);
  }

  /** Relaxed open hand hanging from the forearm. */
  private buildOpenHand(B: Parts, fore: THREE.Object3D, mat: THREE.Material, side: number) {
    B.add(fore, new THREE.BoxGeometry(0.06, 0.07, 0.026), mat, [0, -0.31, 0.004], [0, 0, 0]);
    for (let i = 0; i < 4; i++) {
      B.add(fore, new THREE.CapsuleGeometry(0.0075, 0.04 - Math.abs(i - 1.5) * 0.006, 4, 6), mat, [(-0.022 + i * 0.0147) * side, -0.37, 0.01], [0.25, 0, 0]);
    }
    B.add(fore, new THREE.CapsuleGeometry(0.009, 0.03, 4, 6), mat, [0.034 * side, -0.31, 0.016], [0.3, 0, 0.5 * side]);
  }

  private buildHair(style: HairStyle, robe: THREE.Material, hairM: THREE.Material) {
    const g = this.hairGroup;
    for (const c of [...g.children]) { g.remove(c); (c as THREE.Mesh).geometry?.dispose(); }
    const B = new Parts();
    if (style === 'hood') {
      // cowl: one lathe swept around the head, open at the face, flaring onto the shoulders
      const cowl = lathe([[0.215, -0.17], [0.185, -0.09], [0.152, 0.0], [0.147, 0.09], [0.15, 0.17], [0.128, 0.23], [0.085, 0.27], [0.02, 0.285]], 28, 0.62, Math.PI * 2 - 1.24);
      {
        // drape: the lower cowl narrows front-to-back so it settles onto the shoulders
        const pos = cowl.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          const k = Math.min(1, Math.max(0, (0.02 - y) / 0.19));
          pos.setZ(i, pos.getZ(i) * (1.06 - 0.4 * k));
          pos.setX(i, pos.getX(i) * (1 + 0.08 * k));
        }
        cowl.computeVertexNormals();
      }
      B.add(g, cowl, robe, [0, 0, -0.012]);
      B.add(g, new THREE.CapsuleGeometry(0.013, 0.11, 4, 8), robe, [0, 0.238, 0.08], [0.4, 0, Math.PI / 2]);
      B.add(g, new THREE.ConeGeometry(0.045, 0.09, 10), robe, [0, 0.2, -0.155], [-1.95, 0, 0]);
      B.flush();
      const shade = new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 12, -Math.PI * 0.4, Math.PI * 0.8, 0.2, 1.4), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
      shade.position.set(0, 0.11, 0.004);
      g.add(shade);
      return;
    }
    if (style === 'bald') return;
    const capTheta = style === 'topknot' ? 1.05 : 1.5;
    B.add(g, new THREE.SphereGeometry(0.121, 24, 14, 0, Math.PI * 2, 0, capTheta), hairM, [0, 0.118, -0.012], [-0.4, 0, 0], [0.97, 1.08, 1.04]);
    // tufted texture: overlapping locks across the crown
    const rnd = (i: number) => ((Math.sin(i * 91.7) * 43758.5) % 1 + 1) % 1;
    const tufts = style === 'topknot' ? 10 : 22;
    for (let i = 0; i < tufts; i++) {
      const a = rnd(i) * Math.PI * 2, t = 0.2 + rnd(i + 50) * (capTheta - 0.45);
      const dir = new THREE.Vector3(Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a));
      dir.applyEuler(new THREE.Euler(-0.4, 0, 0));
      if (dir.z > 0.55 && dir.y < 0.55) continue; // keep the face clear
      B.add(g, new THREE.SphereGeometry(0.035, 8, 6), hairM, [dir.x * 0.112, 0.118 + dir.y * 0.122, -0.012 + dir.z * 0.118], [a, t, 0], [1, 0.5, 1.4]);
    }
    if (style === 'short' || style === 'long') {
      // fringe swept across the brow + sideburns
      B.add(g, new THREE.CapsuleGeometry(0.02, 0.09, 4, 8), hairM, [0.01, 0.178, 0.085], [0, 0, Math.PI / 2 - 0.25], [1, 1, 0.7]);
      for (const sd of [1, -1]) B.add(g, new THREE.BoxGeometry(0.008, 0.035, 0.018), hairM, [0.104 * sd, 0.105, 0.02]);
    }
    if (style === 'long') {
      B.add(g, lathe([[0.075, -0.2], [0.1, -0.08], [0.112, 0.04], [0.11, 0.12]], 16, Math.PI * 0.55, Math.PI * 0.9), hairM, [0, 0.07, -0.02], [0, 0, 0], [1.05, 1, 0.95]);
      for (const sd of [1, -1]) B.add(g, new THREE.CapsuleGeometry(0.022, 0.15, 4, 8), hairM, [0.098 * sd, 0.02, 0.0], [0, 0, 0.08 * sd], [1, 1, 0.8]);
    }
    if (style === 'topknot') {
      B.add(g, new THREE.SphereGeometry(0.045, 12, 10), hairM, [0, 0.25, -0.035]);
      B.add(g, new THREE.SphereGeometry(0.03, 10, 8), hairM, [0, 0.29, -0.04]);
      B.add(g, new THREE.CylinderGeometry(0.022, 0.03, 0.04, 10), this.mats.gold, [0, 0.218, -0.028]);
      B.add(g, new THREE.CapsuleGeometry(0.014, 0.12, 4, 8), hairM, [0, 0.2, -0.1], [0.5, 0, 0]);
    }
    B.flush();
  }

  private buildHelmet(kind: 'vexion' | 'apprentice' | 'scav' | 'nihil' | 'eye', helm: THREE.Material, robe: THREE.Material, gold: THREE.Material, B: Parts, armor: THREE.Material[] = []) {
    const head = this.headGroup;
    const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a10).multiplyScalar(2.2), fog: false });
    this.eyeMats.push(red);
    const glowBit = (geo: THREE.BufferGeometry, p: [number, number, number], r: [number, number, number] = [0, 0, 0]) => {
      const o = new THREE.Mesh(geo, red); o.position.set(...p); o.rotation.set(...r); markBloom(o); head.add(o);
    };
    if (kind === 'nihil') {
      const shell = armor[0] ?? helm, can = armor[2] ?? helm;
      const lens = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a30).multiplyScalar(1.6), fog: false });
      this.eyeMats.push(lens);
      B.add(head, new THREE.SphereGeometry(0.13, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), shell, [0, 0.122, -0.01], [-0.15, 0, 0], [1, 1.05, 1.1]);
      B.add(head, new THREE.SphereGeometry(0.12, 20, 14, -Math.PI * 0.45, Math.PI * 0.9, Math.PI * 0.28, Math.PI * 0.55), helm, [0, 0.112, 0.008]);
      for (const sd of [1, -1]) {
        B.add(head, new THREE.CylinderGeometry(0.027, 0.03, 0.034, 16), helm, [0.042 * sd, 0.132, 0.104], [Math.PI / 2, 0, 0]);
        const l = new THREE.Mesh(new THREE.CircleGeometry(0.021, 16), lens);
        l.position.set(0.042 * sd, 0.132, 0.1215);
        markBloom(l);
        head.add(l);
        B.add(head, new THREE.CylinderGeometry(0.024, 0.024, 0.07, 14), can, [0.07 * sd, 0.045, 0.085], [Math.PI / 2 - 0.4, 0, -0.65 * sd]);
        B.add(head, new THREE.CylinderGeometry(0.026, 0.026, 0.012, 14), helm, [0.088 * sd, 0.03, 0.112], [Math.PI / 2 - 0.4, 0, -0.65 * sd]);
      }
      B.add(head, new THREE.CylinderGeometry(0.03, 0.042, 0.07, 14), helm, [0, 0.058, 0.115], [Math.PI / 2 - 0.35, 0, 0]);
      for (let i = 0; i < 3; i++) B.add(head, new THREE.BoxGeometry(0.04, 0.004, 0.006), can, [0, 0.042 + i * 0.012, 0.146 - i * 0.004], [-0.35, 0, 0]);
      B.add(head, new THREE.TorusGeometry(0.11, 0.012, 6, 16, Math.PI), helm, [0, 0.04, -0.02], [Math.PI / 2 + 0.6, 0, Math.PI], [1, 1, 1]);
    } else if (kind === 'eye') {
      const amber = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a20).multiplyScalar(2.2), fog: false });
      this.eyeMats.push(amber);
      B.add(head, new THREE.SphereGeometry(0.132, 24, 18), helm, [0, 0.122, -0.004], [0, 0, 0], [0.95, 1.12, 1.06]);
      B.add(head, new THREE.BoxGeometry(0.13, 0.08, 0.05), helm, [0, 0.055, 0.1], [0.2, 0, 0]);
      for (const sd of [1, -1]) {
        B.add(head, new THREE.BoxGeometry(0.035, 0.1, 0.09), helm, [0.09 * sd, 0.07, 0.06], [0.1, 0.45 * sd, 0]);
        for (let i = 0; i < 3; i++) B.add(head, new THREE.BoxGeometry(0.004, 0.035, 0.012), gold, [0.105 * sd, 0.05 + i * 0.022, 0.08], [0, 0.45 * sd, 0]);
      }
      B.add(head, new THREE.TorusGeometry(0.036, 0.007, 8, 28), gold, [0, 0.138, 0.13], [0, 0, 0]);
      B.add(head, new THREE.TorusGeometry(0.055, 0.004, 6, 28), gold, [0, 0.138, 0.124], [0, 0, 0]);
      B.add(head, new THREE.ConeGeometry(0.016, 0.16, 8), gold, [0, 0.31, -0.01], [-0.15, 0, 0]);
      for (const sd of [1, -1]) B.add(head, new THREE.ConeGeometry(0.012, 0.1, 8), gold, [0.05 * sd, 0.27, -0.02], [-0.15, 0, -0.45 * sd]);
      const lensM = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24), amber);
      lensM.position.set(0, 0.138, 0.133);
      markBloom(lensM);
      head.add(lensM);
    } else if (kind === 'vexion') {
      B.add(head, new THREE.SphereGeometry(0.135, 24, 18), helm, [0, 0.12, 0], [0, 0, 0], [1, 1.1, 1.05]);
      // sculpted faceplate: brow ridge, cheek guards, angular jaw vents
      B.add(head, new THREE.BoxGeometry(0.17, 0.03, 0.05), helm, [0, 0.15, 0.11], [0.1, 0, 0]);
      B.add(head, new THREE.BoxGeometry(0.16, 0.1, 0.06), helm, [0, 0.07, 0.1], [0.15, 0, 0]);
      for (const sd of [1, -1]) {
        B.add(head, new THREE.BoxGeometry(0.05, 0.12, 0.08), helm, [0.085 * sd, 0.08, 0.075], [0.1, 0.4 * sd, 0]);
        B.add(head, new THREE.ConeGeometry(0.03, 0.2, 10), helm, [0.085 * sd, 0.22, -0.01], [-0.25, 0, -0.7 * sd]);
        B.add(head, new THREE.ConeGeometry(0.018, 0.09, 8), helm, [0.06 * sd, 0.2, -0.09], [-0.9, 0, -0.45 * sd]);
      }
      for (let i = 0; i < 4; i++) B.add(head, new THREE.BoxGeometry(0.006, 0.05, 0.01), gold, [-0.03 + i * 0.02, 0.06, 0.135], [0.15, 0, 0]);
      B.add(head, new THREE.ConeGeometry(0.02, 0.12, 6), gold, [0, 0.27, 0.02], [-0.2, 0, 0]);
      B.add(head, new THREE.CylinderGeometry(0.11, 0.17, 0.1, 18), helm, [0, -0.02, 0]);
      glowBit(new THREE.BoxGeometry(0.14, 0.011, 0.02), [0, 0.128, 0.136]);
    } else if (kind === 'apprentice') {
      B.add(head, new THREE.SphereGeometry(0.155, 24, 16, Math.PI * 0.62, Math.PI * 1.76, 0, Math.PI * 0.72), robe, [0, 0.11, -0.012], [0, 0, 0], [1, 1.1, 1.1]);
      B.add(head, new THREE.CylinderGeometry(0.15, 0.24, 0.2, 22, 1, true, Math.PI * 0.7, Math.PI * 1.6), robe, [0, -0.05, -0.02]);
      B.add(head, new THREE.SphereGeometry(0.12, 18, 12, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.4, Math.PI * 0.42), helm, [0, 0.11, 0.008]);
      for (let i = 0; i < 3; i++) B.add(head, new THREE.BoxGeometry(0.05, 0.005, 0.01), helm, [0, 0.04 + i * 0.015, 0.112]);
      for (const sd of [1, -1]) glowBit(new THREE.BoxGeometry(0.036, 0.01, 0.01), [0.042 * sd, 0.128, 0.11], [0, 0, -0.25 * sd]);
    } else {
      B.add(head, new THREE.SphereGeometry(0.16, 20, 16, Math.PI * 0.68, Math.PI * 1.64, 0, Math.PI * 0.8), robe, [0, 0.1, -0.02], [0, 0, 0], [1.05, 1.25, 1.15]);
      B.add(head, new THREE.ConeGeometry(0.1, 0.16, 12), robe, [0, 0.27, -0.04], [-0.4, 0, 0]);
      B.add(head, new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshStandardMaterial({ color: 0x050407, roughness: 1 }), [0, 0.1, 0.0]);
      B.add(head, new THREE.TorusGeometry(0.15, 0.012, 6, 18), this.mats.leather, [0, -0.02, 0], [Math.PI / 2, 0, 0]);
      // goggles pushed up on the cowl
      for (const sd of [1, -1]) B.add(head, new THREE.CylinderGeometry(0.028, 0.03, 0.03, 12), helm, [0.045 * sd, 0.23, 0.1], [-0.6, 0, 0]);
    }
  }

  setLook(look: { robe: number; skin: number; hair: HairStyle; hairColor: number; saber?: number }) {
    this.mats.robe.color.set(look.robe);
    this.mats.accent.color.set(new THREE.Color(look.robe).multiplyScalar(0.62));
    this.mats.under.color.set(new THREE.Color(look.robe).lerp(new THREE.Color(0x5a4636), 0.55));
    this.mats.skin.color.set(look.skin);
    this.mats.lip.color.set(new THREE.Color(look.skin).multiplyScalar(0.62));
    this.mats.hairM.color.set(look.hairColor);
    this.buildHair(look.hair, this.mats.robe, this.mats.hairM);
    if (look.saber !== undefined) this.saber?.setColor(look.saber);
  }

  onStep(cb: () => void) { this.stepCb = cb; }

  play(name: string, dur: number, loop = false, hold = false) {
    this.action = { clip: CLIPS[name], t: 0, dur, loop, hold, weight: 1 };
  }
  stop() { this.action = null; }
  get actionProgress() { return this.action ? Math.min(1, this.action.t / this.action.dur) : 1; }

  flash(color: number | THREE.Color = 0xffffff, time = 0.09) {
    this.flashT = time;
    this.flashColor.set(color as any);
  }

  private applyPose(pose: Pose, instant = false, dt = 0) {
    const k = instant ? 1 : 1 - Math.exp(-28 * dt);
    for (const name of JOINTS) {
      const tgt = pose[name] ?? (name === 'pivot' || name === 'drop' ? [0, 0, 0] : [0, 0, 0]);
      let c = this.cur[name];
      if (!c) { c = this.cur[name] = [tgt[0], tgt[1], tgt[2]]; }
      if (name === 'pivot' && !instant) {
        // pivot rolls a full circle — do not damp across the wrap
        c[0] = tgt[0]; c[1] = tgt[1]; c[2] = tgt[2];
      } else {
        c[0] += (tgt[0] - c[0]) * k; c[1] += (tgt[1] - c[1]) * k; c[2] += (tgt[2] - c[2]) * k;
      }
      const o = this.j[name];
      if (!o) continue;
      if (name === 'drop') o.position.y = c[0];
      else o.rotation.set(c[0], c[1], c[2]);
    }
  }

  /** Advance locomotion + action animation. speed is m/s of ground movement. */
  update(dt: number, speed: number, runSpeed = 6.5) {
    const s01 = Math.min(1, speed / runSpeed);
    this.speed01 += (s01 - this.speed01) * Math.min(1, dt * 10);
    const sp = this.speed01;
    this.walkPhase += dt * (4 + sp * 7) * (speed > 0.15 ? 1 : 0);
    const ph = this.walkPhase;
    const amp = Math.min(1, sp * 1.4);
    const base: Pose = {};
    const bp = this.basePose;
    for (const k in bp) base[k as JointName] = [...(bp[k as JointName] as Vec3T)] as Vec3T;
    if (!this.sitting) {
      const sw = Math.sin(ph);
      base.thighL = [-sw * 0.75 * amp, 0, 0];
      base.thighR = [sw * 0.75 * amp, 0, 0];
      base.shinL = [Math.max(0, Math.sin(ph + 1.3)) * 1.1 * amp + 0.05, 0, 0];
      base.shinR = [Math.max(0, Math.sin(ph + Math.PI + 1.3)) * 1.1 * amp + 0.05, 0, 0];
      base.drop = [(bp.drop?.[0] ?? 0) - Math.abs(Math.cos(ph)) * 0.05 * amp + Math.sin(performance.now() / 700) * 0.006, 0, 0];
      const sp0 = base.spine ?? [0, 0, 0];
      base.spine = [sp0[0] + 0.12 * amp, sp0[1] + sw * 0.08 * amp, sp0[2]];
      if (bp === P.relaxed) {
        base.armL = [sw * 0.5 * amp + 0.05, 0, 0.12];
        base.armR = [-sw * 0.5 * amp + 0.05, 0, -0.12];
      } else {
        const aL = base.armL ?? [0, 0, 0];
        base.armL = [aL[0] + sw * 0.15 * amp, aL[1], aL[2]];
      }
      const sgn = Math.sign(Math.sin(ph));
      if (amp > 0.2 && sgn !== this.lastStepSign) { this.lastStepSign = sgn; this.stepCb?.(); }
    }
    let pose = base;
    if (this.action) {
      const a = this.action;
      a.t += dt;
      let u = a.t / a.dur;
      if (u >= 1) { if (a.loop) { a.t = 0; u = 0; } else { u = 1; } }
      const ap = sampleClip(a.clip, u, base);
      // lower body from locomotion unless clip drives it
      pose = { ...base, ...ap };
      if (!a.loop && !a.hold && a.t >= a.dur) this.action = null;
    }
    if (this.overlay && this.overlayW > 0.001) {
      const o: Pose = {};
      for (const k in pose) {
        const n = k as JointName;
        const a = pose[n]!, b = this.overlay[n];
        o[n] = b ? [a[0] + (b[0] - a[0]) * this.overlayW, a[1] + (b[1] - a[1]) * this.overlayW, a[2] + (b[2] - a[2]) * this.overlayW] : a;
      }
      for (const k in this.overlay) if (!o[k as JointName]) o[k as JointName] = this.overlay[k as JointName];
      pose = o;
    }
    this.applyPose(pose, false, dt);

    if (this.capeMesh) this.capeMesh.rotation.x = 0.08 + sp * 0.5 + Math.sin(performance.now() / 500) * 0.04;

    // hit flash
    if (this.flashT > 0) {
      this.flashT -= dt;
      const on = this.flashT > 0;
      for (const m of this.flashMats) {
        m.emissive.copy(on ? this.flashColor : new THREE.Color(0));
        m.emissiveIntensity = on ? 1.6 : 0;
      }
    }
    this.saber?.update(dt);
  }

  dispose() {
    this.root.parent?.remove(this.root);
  }
}
