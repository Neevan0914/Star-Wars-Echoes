import * as THREE from 'three';
import { clothTex, goldTex, leatherTex, metalTex, pbr, skinTex } from '../core/textures';
import { markBloom } from '../core/renderer';
import { Lightsaber } from './saber';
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
  helmet?: 'vexion' | 'apprentice' | 'scav' | null;
  eyeGlow?: number;
  cape?: number;
  goldTrim?: boolean;
  saberLight?: boolean;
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
    const bulk = opts.bulk ?? 1;
    const robe = pbr(clothTex(), { color: opts.robe, roughness: 0.95, bump: 0.8 });
    const accent = pbr(clothTex(), { color: opts.robeAccent ?? new THREE.Color(opts.robe).multiplyScalar(0.62).getHex(), roughness: 0.95, bump: 0.8 });
    const skin = pbr(skinTex(), { color: opts.skin, roughness: 0.62, bump: 0.3 });
    const leather = pbr(leatherTex(), { color: 0x3a2a20, roughness: 0.7, bump: 0.8 });
    const hairM = pbr(clothTex(), { color: opts.hairColor ?? 0x2a1d15, roughness: 0.75, bump: 1.5 });
    const gold = pbr(goldTex(), { color: 0xc9a24f, metalness: 1, roughness: 0.45 });
    const helm = pbr(metalTex(), { color: 0x1d1c22, metalness: 0.85, roughness: 0.38, bump: 0.4 });
    this.mats = { robe, accent, skin, leather, hairM, gold, helm };
    this.flashMats.push(robe, accent, skin, leather, hairM, gold, helm);

    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      o.receiveShadow = true;
      parent.add(o);
      return o;
    };

    this.root.add(this.pivot);
    this.pivot.position.y = 0.95;
    this.pivot.add(this.hips);
    const J = this.j;
    J.pivot = this.pivot;
    J.drop = this.hips;

    // pelvis + belt
    const pelvis = mesh(new THREE.CapsuleGeometry(0.15, 0.08, 4, 12), accent, this.hips, 0, 0.02, 0);
    pelvis.scale.set(1.15 * bulk, 1, 0.8 * bulk);
    const belt = mesh(new THREE.CylinderGeometry(0.175 * bulk, 0.175 * bulk, 0.07, 16), leather, this.hips, 0, 0.09, 0);
    belt.scale.z = 0.78;
    const buckle = mesh(new THREE.BoxGeometry(0.07, 0.05, 0.02), opts.goldTrim === false ? leather : gold, this.hips, 0, 0.09, 0.14 * bulk);
    void buckle;
    // skirt (lower robe) — lathe profile
    const skirtPts = [new THREE.Vector2(0.17, 0.08), new THREE.Vector2(0.2, -0.1), new THREE.Vector2(0.25, -0.35), new THREE.Vector2(0.3, -0.56)];
    const skirtG = new THREE.LatheGeometry(skirtPts.map((p) => new THREE.Vector2(p.x * bulk, p.y)), 20);
    const skirt = mesh(skirtG, robe, this.hips);
    skirt.scale.z = 0.85;
    (robe as THREE.MeshStandardMaterial).side = THREE.DoubleSide;

    // legs
    for (const side of [1, -1]) {
      const thigh = new THREE.Group();
      thigh.position.set(0.095 * side * bulk, -0.02, 0);
      this.hips.add(thigh);
      mesh(new THREE.CapsuleGeometry(0.072 * bulk, 0.3, 4, 10), accent, thigh, 0, -0.21, 0);
      const shin = new THREE.Group();
      shin.position.y = -0.44;
      thigh.add(shin);
      mesh(new THREE.CapsuleGeometry(0.062 * bulk, 0.3, 4, 10), leather, shin, 0, -0.2, 0);
      const boot = mesh(new THREE.BoxGeometry(0.11 * bulk, 0.07, 0.22), leather, shin, 0, -0.41, 0.04);
      boot.geometry.translate(0, 0, 0);
      if (side === 1) { J.thighL = thigh; J.shinL = shin; } else { J.thighR = thigh; J.shinR = shin; }
    }

    // torso
    const spine = new THREE.Group();
    spine.position.y = 0.1;
    this.hips.add(spine);
    J.spine = spine;
    const chest = mesh(new THREE.CapsuleGeometry(0.16, 0.26, 4, 14), robe, spine, 0, 0.26, 0);
    chest.scale.set(1.28 * bulk, 1, 0.82 * bulk);
    // crossed tunic panels (tabard)
    const tab = mesh(new THREE.BoxGeometry(0.16 * bulk, 0.52, 0.02), accent, spine, 0, 0.18, 0.13 * bulk);
    tab.rotation.x = -0.06;
    const tabB = mesh(new THREE.BoxGeometry(0.16 * bulk, 0.5, 0.02), accent, spine, 0, 0.18, -0.13 * bulk);
    void tabB;
    if (opts.goldTrim) {
      const trim = mesh(new THREE.BoxGeometry(0.03, 0.5, 0.012), gold, spine, 0.085 * bulk, 0.18, 0.142 * bulk);
      const trim2 = mesh(new THREE.BoxGeometry(0.03, 0.5, 0.012), gold, spine, -0.085 * bulk, 0.18, 0.142 * bulk);
      trim.rotation.x = trim2.rotation.x = -0.06;
    }
    // shoulders / mantle
    const mantle = mesh(new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), robe, spine, 0, 0.42, 0);
    mantle.scale.set(1.35 * bulk, 0.55, 0.95 * bulk);

    // neck + head
    const neck = new THREE.Group();
    neck.position.y = 0.54;
    spine.add(neck);
    mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), skin, neck, 0, 0.02, 0);
    const head = new THREE.Group();
    head.position.y = 0.07;
    head.scale.setScalar(opts.headScale ?? 1);
    neck.add(head);
    J.head = neck;
    this.headGroup = head;
    const skull = mesh(new THREE.SphereGeometry(0.115, 20, 16), skin, head, 0, 0.11, 0);
    skull.scale.set(0.92, 1.08, 0.98);
    const jaw = mesh(new THREE.SphereGeometry(0.085, 14, 10), skin, head, 0, 0.05, 0.025);
    jaw.scale.set(0.95, 0.8, 0.95);
    const nose = mesh(new THREE.ConeGeometry(0.016, 0.045, 6), skin, head, 0, 0.1, 0.113);
    nose.rotation.x = Math.PI / 2;
    // eyes
    const glow = opts.eyeGlow;
    const eyeMat: THREE.Material = glow !== undefined
      ? new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).multiplyScalar(3), fog: false })
      : new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: 0.2 });
    this.eyeMats.push(eyeMat);
    for (const side of [1, -1]) {
      const eye = mesh(new THREE.SphereGeometry(glow !== undefined ? 0.02 : 0.013, 8, 6), eyeMat, head, 0.04 * side, 0.125, 0.1);
      if (glow !== undefined) { eye.scale.set(1.3, 0.8, 0.6); markBloom(eye); eye.castShadow = false; }
      const brow = mesh(new THREE.BoxGeometry(0.035, 0.008, 0.01), hairM, head, 0.042 * side, 0.152, 0.104);
      brow.rotation.z = 0.12 * side;
      if (opts.helmet === 'scav') brow.visible = false;
    }
    head.add(this.hairGroup);
    this.buildHair(opts.hair, robe, hairM);
    if (opts.helmet) this.buildHelmet(opts.helmet, helm, robe, gold);

    // arms
    for (const side of [1, -1]) {
      const arm = new THREE.Group();
      arm.rotation.order = 'YXZ';
      arm.position.set(0.215 * side * bulk, 0.45, 0);
      spine.add(arm);
      mesh(new THREE.CapsuleGeometry(0.055 * bulk, 0.2, 4, 10), robe, arm, 0, -0.14, 0);
      const fore = new THREE.Group();
      fore.position.y = -0.29;
      arm.add(fore);
      mesh(new THREE.CapsuleGeometry(0.047 * bulk, 0.18, 4, 10), accent, fore, 0, -0.12, 0);
      const sleeve = mesh(new THREE.CylinderGeometry(0.062 * bulk, 0.078 * bulk, 0.2, 12, 1, true), robe, fore, 0, -0.15, 0);
      void sleeve;
      mesh(new THREE.SphereGeometry(0.045, 10, 8), skin, fore, 0, -0.28, 0.0);
      const wrist = new THREE.Group();
      wrist.position.y = -0.28;
      fore.add(wrist);
      if (side === 1) { J.armL = arm; J.foreL = fore; J.wristL = wrist; } else { J.armR = arm; J.foreR = fore; J.wristR = wrist; }
    }

    // cape
    if (opts.cape !== undefined) {
      const capeM = pbr(clothTex(), { color: opts.cape, roughness: 0.9, side: THREE.DoubleSide });
      this.flashMats.push(capeM);
      const g = new THREE.PlaneGeometry(0.62 * bulk, 1.25, 6, 10);
      g.translate(0, -0.62, 0);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i);
        pos.setZ(i, -Math.cos((x / (0.62 * bulk)) * Math.PI) * 0.06 - y * 0.06);
        pos.setX(i, x * (1 + -y * 0.35));
      }
      g.computeVertexNormals();
      const cape = new THREE.Mesh(g, capeM);
      cape.castShadow = true;
      cape.position.set(0, 0.5, -0.17 * bulk);
      spine.add(cape);
      this.capeMesh = cape;
    }

    // weapon
    const weapon = opts.weapon ?? 'none';
    if (weapon === 'saber' || weapon === 'staff') {
      this.saber = new Lightsaber(opts.saberColor ?? 0x2f7bff, opts.hilt ?? 'classic', 1.05, { staff: weapon === 'staff', noLight: opts.saberLight === false });
      this.saber.group.position.set(0, -0.01, 0.0);
      J.wristR.add(this.saber.group);
    } else if (weapon === 'blaster') {
      const g = new THREE.Group();
      const metal = pbr(metalTex(), { color: 0x4a4440, metalness: 0.7, roughness: 0.55 });
      this.flashMats.push(metal);
      const body = mesh(new THREE.BoxGeometry(0.05, 0.06, 0.34), metal, g, 0, 0, 0.1);
      void body;
      mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8), metal, g, 0, 0.012, 0.36).rotation.x = Math.PI / 2;
      mesh(new THREE.BoxGeometry(0.03, 0.1, 0.05), leather, g, 0, -0.06, 0.0);
      const tip = new THREE.Object3D(); tip.position.set(0, 0.012, 0.48); g.add(tip);
      this.weaponTip = tip;
      g.rotation.x = -Math.PI / 2;
      g.rotation.x = 0;
      // orient: arm points forward when raised; gun along arm direction (-Y of wrist)
      g.rotation.set(Math.PI / 2, 0, 0);
      g.position.set(0, -0.02, 0.0);
      J.wristR.add(g);
    } else if (weapon === 'prod') {
      const g = new THREE.Group();
      const wood = pbr(leatherTex(), { color: 0x5a3c26, roughness: 0.85 });
      this.flashMats.push(wood);
      mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.2, 8), wood, g, 0, 0.25, 0);
      const tipM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa31a).multiplyScalar(2.5), fog: false });
      const tip = mesh(new THREE.OctahedronGeometry(0.05), tipM, g, 0, 0.88, 0);
      markBloom(tip); tip.castShadow = false;
      this.weaponTip = tip;
      J.wristR.add(g);
    }
    this.root.scale.setScalar(s);
    this.applyPose(this.basePose, true);
  }

  private buildHair(style: HairStyle, robe: THREE.Material, hairM: THREE.Material) {
    const g = this.hairGroup;
    g.clear();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o;
    };
    if (style === 'hood') {
      const hood = add(new THREE.SphereGeometry(0.155, 20, 14, Math.PI * 0.62, Math.PI * 1.76, 0, Math.PI * 0.72), robe, 0, 0.11, -0.012);
      hood.scale.set(1, 1.1, 1.1);
      const drape = add(new THREE.CylinderGeometry(0.15, 0.24, 0.2, 18, 1, true, Math.PI * 0.7, Math.PI * 1.6), robe, 0, -0.04, -0.02);
      void drape;
      // shadowed face inside hood
      const shade = add(new THREE.SphereGeometry(0.118, 16, 12, -Math.PI * 0.4, Math.PI * 0.8, 0.2, 1.4), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }), 0, 0.11, 0.004);
      shade.castShadow = false;
    } else if (style === 'short' || style === 'long' || style === 'topknot') {
      const cap = add(new THREE.SphereGeometry(0.122, 20, 12, 0, Math.PI * 2, 0, style === 'topknot' ? 1.0 : 1.45), hairM, 0, 0.115, -0.01);
      cap.scale.set(0.97, 1.1, 1.04);
      cap.rotation.x = -0.35;
      if (style === 'long') {
        const back = add(new THREE.CapsuleGeometry(0.075, 0.2, 4, 10), hairM, 0, 0.02, -0.075);
        back.scale.set(1.35, 1, 0.6);
      }
      if (style === 'topknot') {
        add(new THREE.SphereGeometry(0.045, 10, 8), hairM, 0, 0.245, -0.03);
        add(new THREE.CylinderGeometry(0.02, 0.03, 0.05, 8), this.mats.gold, 0, 0.21, -0.025);
      }
    }
  }

  private buildHelmet(kind: 'vexion' | 'apprentice' | 'scav', helm: THREE.Material, robe: THREE.Material, gold: THREE.Material) {
    const head = this.headGroup;
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; head.add(o); return o;
    };
    const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a10).multiplyScalar(3.2), fog: false });
    this.eyeMats.push(red);
    if (kind === 'vexion') {
      const dome = add(new THREE.SphereGeometry(0.135, 20, 16), helm, 0, 0.12, 0);
      dome.scale.set(1, 1.1, 1.05);
      const faceplate = add(new THREE.BoxGeometry(0.17, 0.12, 0.06), helm, 0, 0.07, 0.1);
      faceplate.rotation.x = 0.15;
      const visor = add(new THREE.BoxGeometry(0.16, 0.018, 0.02), red, 0, 0.13, 0.135);
      markBloom(visor); visor.castShadow = false;
      for (const s of [1, -1]) {
        const horn = add(new THREE.ConeGeometry(0.025, 0.2, 8), helm, 0.1 * s, 0.24, -0.02);
        horn.rotation.z = -0.55 * s; horn.rotation.x = -0.4;
      }
      const crest = add(new THREE.ConeGeometry(0.02, 0.12, 6), gold, 0, 0.27, 0.02);
      crest.rotation.x = -0.2;
      const collar = add(new THREE.CylinderGeometry(0.11, 0.16, 0.1, 14), helm, 0, -0.02, 0);
      void collar;
    } else if (kind === 'apprentice') {
      const hood = add(new THREE.SphereGeometry(0.155, 20, 14, Math.PI * 0.62, Math.PI * 1.76, 0, Math.PI * 0.72), robe, 0, 0.11, -0.012);
      hood.scale.set(1, 1.1, 1.1);
      const mask = add(new THREE.SphereGeometry(0.118, 16, 12, -Math.PI * 0.4, Math.PI * 0.8, Math.PI * 0.42, Math.PI * 0.4), helm, 0, 0.11, 0.008);
      void mask;
      for (const s of [1, -1]) {
        const slit = add(new THREE.BoxGeometry(0.035, 0.01, 0.01), red, 0.042 * s, 0.13, 0.112);
        slit.rotation.z = -0.25 * s; markBloom(slit); slit.castShadow = false;
      }
    } else {
      // scavenger hood: deep conical cowl with void face
      const hood = add(new THREE.SphereGeometry(0.16, 18, 14, Math.PI * 0.68, Math.PI * 1.64, 0, Math.PI * 0.8), robe, 0, 0.1, -0.02);
      hood.scale.set(1.05, 1.25, 1.15);
      const tip = add(new THREE.ConeGeometry(0.1, 0.16, 12), robe, 0, 0.27, -0.04);
      tip.rotation.x = -0.4;
      const voidFace = add(new THREE.SphereGeometry(0.12, 14, 10), new THREE.MeshStandardMaterial({ color: 0x050407, roughness: 1 }), 0, 0.1, 0.0);
      void voidFace;
      const band = add(new THREE.TorusGeometry(0.15, 0.012, 6, 18), this.mats.leather, 0, -0.02, 0);
      band.rotation.x = Math.PI / 2;
    }
  }

  setLook(look: { robe: number; skin: number; hair: HairStyle; hairColor: number; saber?: number }) {
    this.mats.robe.color.set(look.robe);
    this.mats.accent.color.set(new THREE.Color(look.robe).multiplyScalar(0.62));
    this.mats.skin.color.set(look.skin);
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
