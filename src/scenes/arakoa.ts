import * as THREE from 'three';
import type { Ctx, GameScene } from './types';
import { Player } from '../game/player';
import { CombatWorld } from '../game/world';
import { FollowCamera } from '../game/camera';
import { Effects } from '../game/vfx';
import { Apprentice, Enemy, Scavenger, Vexion } from '../game/enemy';
import { Noise, mulberry32 } from '../core/noise';
import { adobeTex, clothTex, leatherTex, pbr, rustTex, sandTex, sandstoneTex, slateTex, withRepeat } from '../core/textures';
import { markBloom } from '../core/renderer';
import { buildShip, makeLights, makeSky, setEngineGlow, applyEnvironment } from './env';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blobShadowTex } from '../core/textures';
import { sfx } from '../core/audio';
import { clamp, rand, smoothstep } from '../core/math';

const V2 = THREE.Vector2;
interface Zone {
  name: string; c: THREE.Vector2; r: number;
  state: 'locked' | 'active' | 'cleared';
  checkpoint: THREE.Vector3; cpYaw: number;
  beacon?: { crystal: THREE.Mesh; ring: THREE.Mesh; lit: boolean };
}
interface Gate { p: THREE.Vector2; n: THREE.Vector2; mesh: THREE.Mesh; open: number; zone: number }
interface Collider { x: number; z: number; r: number }

const CORRIDOR_R = 5.5;
const noise = new Noise(4242);

const SAND = 0xc9a26e;

/** Arakoa: connected desert zones, checkpoints, scavengers, the apprentice and Darth Vexion. */
export class ArakoaScene implements GameScene {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  wantsLock = true;
  private cam: FollowCamera;
  private fx: Effects;
  private world: CombatWorld;
  private player: Player;
  private zones: Zone[];
  private segs: { a: THREE.Vector2; b: THREE.Vector2 }[] = [];
  private gates: Gate[] = [];
  private colliders: Collider[] = [];
  private lights;
  private cp = 0;
  private active = -1;
  private waves: (() => void)[] = [];
  private waveDelay = -1;
  private spawnTimer = -1;
  private apprentice: Apprentice | null = null;
  private vexion: Vexion | null = null;
  private apprenticeCalled = false;
  private seen = new Set<string>();
  private timers: { t: number; fn: () => void }[] = [];
  private cine: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private cineLook = new THREE.Vector3();
  private dead = false;
  private finished = false;
  private t = 0;
  private reticleTarget: Enemy | null = null;
  private ship!: THREE.Group;
  private gateMat!: THREE.ShaderMaterial;
  private crystals: THREE.Mesh[] = [];
  private fire: THREE.Object3D | null = null;
  private holocron: THREE.Object3D | null = null;

  constructor(private ctx: Ctx) {
    applyEnvironment(this.scene, ctx.renderer.renderer, 0.3);
    const s = this.scene;
    ctx.renderer.setBloom(0.85, 0.45);
    this.zones = [
      { name: 'Landing Flats', c: new V2(0, 0), r: 24 },
      { name: 'Rakkan Scavenger Camp', c: new V2(16, -72), r: 28 },
      { name: 'Ruins of Kesh-Tal', c: new V2(-6, -150), r: 27 },
      { name: "Vexion's Sanctum", c: new V2(0, -232), r: 30 },
    ].map((z) => ({ ...z, state: 'locked' as const, checkpoint: new THREE.Vector3(), cpYaw: Math.PI }));
    for (let i = 0; i < this.zones.length - 1; i++) this.segs.push({ a: this.zones[i].c, b: this.zones[i + 1].c });

    const horizon = 0xe6c597;
    const sunDir = new THREE.Vector3(0.55, 0.62, 0.35).normalize();
    s.add(makeSky(0x5f6c99, horizon, 0xb08a60, sunDir, 0xfff0d0));
    s.background = new THREE.Color(horizon);
    s.fog = new THREE.FogExp2(horizon, 0.0078);
    this.lights = makeLights(s, { sunColor: 0xffdcaa, sunIntensity: 3.3, sunDir, skyColor: 0x8a96c4, groundColor: 0xb07e58, hemiIntensity: 1.05, shadowSize: 30 });

    this.cam = new FollowCamera(innerWidth / innerHeight);
    this.camera = this.cam.camera;
    this.cam.groundAt = (x, z) => this.heightAt(x, z);
    this.fx = new Effects(s);

    this.buildTerrain();
    this.buildZones();
    this.buildRocks();
    this.flushBatches();

    this.player = new Player(s, ctx.look);
    this.player.reset(ctx.stats);
    this.world = new CombatWorld(s, this.fx, this.cam, ctx.hud, ctx.input, ctx.stats, this.player, {
      groundAt: (x, z) => this.heightAt(x, z),
      constrain: (p, r) => this.constrain(p, r),
      footColor: SAND,
      steer: (p, dx, dz) => this.steer(p, dx, dz),
    });
    this.world.onPlayerDeath = () => this.onDeath();
    this.world.onEnemyKilled = (e) => this.onKill(e);
    const z0 = this.zones[0];
    this.placePlayer(z0.checkpoint, z0.cpYaw);
    this.player.setSaber(true, true);
  }

  // ------------------------------------------------------------------ geometry helpers
  private sdf(x: number, z: number) {
    let d = Infinity;
    for (const zn of this.zones) d = Math.min(d, Math.hypot(x - zn.c.x, z - zn.c.y) - zn.r);
    for (const s of this.segs) {
      const abx = s.b.x - s.a.x, abz = s.b.y - s.a.y;
      const t = clamp(((x - s.a.x) * abx + (z - s.a.y) * abz) / (abx * abx + abz * abz), 0, 1);
      d = Math.min(d, Math.hypot(x - (s.a.x + abx * t), z - (s.a.y + abz * t)) - CORRIDOR_R);
    }
    return d;
  }

  heightAt(x: number, z: number) {
    const d = this.sdf(x, z);
    const n = noise.fbm(x * 0.025, z * 0.025, 4);
    // stone floors in ruins + sanctum are flat
    const z2 = this.zones[2].c, z3 = this.zones[3].c;
    const flat = Math.min(smoothstep(18, 23, Math.hypot(x - z2.x, z - z2.y)), smoothstep(20, 25, Math.hypot(x - z3.x, z - z3.y)));
    const undul = n * 0.9 * flat;
    const w = smoothstep(-1.5, 14, d);
    const wall = Math.pow(w, 1.4) * (13 + 9 * noise.fbm(x * 0.012 + 7, z * 0.012, 3));
    const far = smoothstep(18, 90, d) * (12 + 18 * noise.ridge(x * 0.006, z * 0.006, 3));
    return undul + wall + far;
  }

  private constrain(p: THREE.Vector3, r: number) {
    // keep inside the union of zone circles + corridor capsules
    let best = Infinity, bx = p.x, bz = p.z;
    for (const zn of this.zones) {
      const dx = p.x - zn.c.x, dz = p.z - zn.c.y;
      const dist = Math.hypot(dx, dz);
      const R = zn.r - r - 1;
      if (dist <= R) { best = -1; break; }
      const o = dist - R;
      if (o < best) { best = o; bx = zn.c.x + (dx / dist) * R; bz = zn.c.y + (dz / dist) * R; }
    }
    if (best > 0) {
      for (const s of this.segs) {
        const abx = s.b.x - s.a.x, abz = s.b.y - s.a.y;
        const t = clamp(((p.x - s.a.x) * abx + (p.z - s.a.y) * abz) / (abx * abx + abz * abz), 0, 1);
        const cx = s.a.x + abx * t, cz = s.a.y + abz * t;
        const dx = p.x - cx, dz = p.z - cz, dist = Math.hypot(dx, dz);
        const R = CORRIDOR_R - r - 0.5;
        if (dist <= R) { best = -1; break; }
        const o = dist - R;
        if (o < best) { best = o; bx = cx + (dx / dist) * R; bz = cz + (dz / dist) * R; }
      }
    }
    if (best > 0) { p.x = bx; p.z = bz; }
    // props
    for (const c of this.colliders) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
      if (d < m && d > 1e-4) { p.x = c.x + (dx / d) * m; p.z = c.z + (dz / d) * m; }
    }
    // closed gates
    for (const g of this.gates) {
      if (g.open > 0.5) continue;
      const rx = p.x - g.p.x, rz = p.z - g.p.y;
      const along = rx * g.n.x + rz * g.n.y;
      const lat = Math.abs(rx * -g.n.y + rz * g.n.x);
      if (lat < 9 && along > -r - 0.3 && along < 4) {
        const push = along + r + 0.3;
        p.x -= g.n.x * push; p.z -= g.n.y * push;
      }
    }
  }

  /** Bend a desired direction around prop colliders ahead (simple feeler steering). */
  private steer(p: THREE.Vector3, dx: number, dz: number): [number, number] {
    const l = Math.hypot(dx, dz);
    if (l < 1e-5) return [dx, dz];
    const fx = dx / l, fz = dz / l;
    let sx = 0, sz = 0;
    for (const c of this.colliders) {
      const rx = c.x - p.x, rz = c.z - p.z;
      const ahead = rx * fx + rz * fz;
      if (ahead < 0 || ahead > 5 + c.r) continue;
      const lat = rx * -fz + rz * fx; // signed lateral offset (left +)
      const clear = c.r + 0.9;
      if (Math.abs(lat) > clear) continue;
      const k = (1 - Math.abs(lat) / clear) * (1 - ahead / (5 + c.r)) * 2.5;
      const side = lat >= 0 ? -1 : 1; // steer away from the obstacle's side
      sx += -fz * side * k; sz += fx * side * k;
    }
    return [fx + sx, fz + sz];
  }

  // ------------------------------------------------------------------ world building
  private buildTerrain() {
    const W = 380, H = 440, cx = 0, cz = -115;
    const g = new THREE.PlaneGeometry(W, H, 190, 220);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const low = new THREE.Color(0xeadcc6), high = new THREE.Color(0xd6b09a), deep = new THREE.Color(0xb9b4bc);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
      const h = this.heightAt(x, z);
      pos.setXYZ(i, x, h, z);
      const k = clamp(h / 18, 0, 1);
      c.copy(low).lerp(high, k);
      const n = noise.fbm(x * 0.05 + 3, z * 0.05, 3) * 0.5 + 0.5;
      c.lerp(deep, n * 0.15);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const sand = withRepeat(sandTex(), 70, 80);
    const mat = pbr(sand, { color: 0xffffff, vertexColors: true, bump: 1.2 });
    const terrain = new THREE.Mesh(g, mat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);
  }

  private makeRock(seed: number, sx: number, sy: number, sz: number, detail = 3) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n = noise.fbm(v.x * 1.3 + seed, v.y * 1.3 + seed * 0.7, 4) * 0.35 + noise.ridge(v.x * 2 + seed, v.z * 2, 3) * 0.15;
      const strata = Math.sin(v.y * 9 + seed) * 0.03;
      v.multiplyScalar(1 + n + strata);
      if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.3; // flattened base
      pos.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
    }
    g.computeVertexNormals();
    return g;
  }

  private rockMat = pbr(withRepeat(sandstoneTex(), 2, 2), { color: 0xd8b090, bump: 1.6 });

  private rockBatch: THREE.BufferGeometry[] = [];
  private blobBatch: THREE.BufferGeometry[] = [];
  private mesaBatch: THREE.BufferGeometry[] = [];
  private _m = new THREE.Matrix4();

  /** Static contact shadow, batched into one draw call. */
  private staticBlob(x: number, y: number, z: number, size: number) {
    const g = new THREE.PlaneGeometry(size, size);
    g.rotateX(-Math.PI / 2);
    g.translate(x, y + 0.03, z);
    this.blobBatch.push(g);
  }

  private addRock(x: number, z: number, sx: number, sy: number, sz: number, collide = false, shadowBlob = true) {
    const g = this.makeRock(rand(0, 100), sx, sy, sz, sx > 6 ? 3 : 2);
    const y = this.heightAt(x, z);
    this._m.compose(new THREE.Vector3(x, y - sy * 0.15, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand(0, Math.PI * 2), 0)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(this._m);
    this.rockBatch.push(g.index ? g.toNonIndexed() : g);
    if (collide) this.colliders.push({ x, z, r: Math.max(sx, sz) * 0.85 });
    if (shadowBlob) this.staticBlob(x, y, z, Math.max(sx, sz) * 2.6);
  }

  private flushBatches() {
    if (this.rockBatch.length) {
      const rocks = new THREE.Mesh(mergeGeometries(this.rockBatch), this.rockMat);
      rocks.castShadow = true; rocks.receiveShadow = true;
      this.scene.add(rocks);
      this.rockBatch.forEach((g) => g.dispose());
      this.rockBatch = [];
    }
    if (this.mesaBatch.length) {
      // distant silhouettes: no shadow casting (they sit far outside the play space)
      const mesas = new THREE.Mesh(mergeGeometries(this.mesaBatch), this.rockMat);
      mesas.receiveShadow = false;
      this.scene.add(mesas);
      this.mesaBatch = [];
    }
    if (this.blobBatch.length) {
      const blobs = new THREE.Mesh(mergeGeometries(this.blobBatch), new THREE.MeshBasicMaterial({ map: blobShadowTex(), transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      blobs.renderOrder = 1;
      this.scene.add(blobs);
      this.blobBatch = [];
    }
  }

  private buildRocks() {
    const rnd = mulberry32(99);
    // canyon-wall boulders along the walkable boundary
    for (let i = 0; i < 520; i++) {
      const x = -150 + rnd() * 300, z = -290 + rnd() * 360;
      const d = this.sdf(x, z);
      if (d < 3 || d > 26) continue;
      const big = d > 9;
      const s = big ? 4 + rnd() * 5 : 1.4 + rnd() * 2.6;
      this.addRock(x, z, s * (0.8 + rnd() * 0.6), s * (0.5 + rnd() * 0.8), s * (0.8 + rnd() * 0.6), false, !big);
    }
    // distant mesas (silhouettes softened by haze)
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 140 + rnd() * 160;
      const x = Math.sin(a) * r, z = -115 + Math.cos(a) * r * 1.2;
      const h = 30 + rnd() * 60, w = 20 + rnd() * 40;
      const g = new THREE.CylinderGeometry(w * 0.85, w, h, 20, 8);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const vx = p.getX(k), vy = p.getY(k), vz = p.getZ(k);
        const n = 1 + noise.fbm(vx * 0.08 + i, vy * 0.05, 3) * 0.25 + Math.sin(vy * 0.6) * 0.02;
        p.setXYZ(k, vx * n, vy, vz * n);
      }
      g.computeVertexNormals();
      g.translate(x, this.heightAt(x, z) + h / 2 - 6, z);
      this.mesaBatch.push(g.toNonIndexed());
    }
    // scattered small rocks inside the playable area (with contact shadows)
    for (let i = 0; i < 70; i++) {
      const x = -40 + rnd() * 80, z = -265 + rnd() * 290;
      const d = this.sdf(x, z);
      if (d > -2.5 || d < -14) continue;
      const s = 0.3 + rnd() * 0.9;
      this.addRock(x, z, s * 1.3, s, s * 1.1, s > 0.8);
    }
  }

  private beacon(z: Zone) {
    const stone = pbr(withRepeat(sandstoneTex(), 0.5, 1), { color: 0xcbb090, bump: 1 });
    const p = z.checkpoint;
    const side = new THREE.Vector3(Math.cos(z.cpYaw), 0, -Math.sin(z.cpYaw));
    const bp = p.clone().addScaledVector(side, 2.6);
    bp.y = this.heightAt(bp.x, bp.z);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.3, 8), stone);
    col.position.copy(bp).setY(bp.y + 0.65);
    col.castShadow = true;
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3aa2ff).multiplyScalar(0.4), fog: false }));
    crystal.position.copy(bp).setY(bp.y + 1.55);
    crystal.scale.y = 1.6;
    markBloom(crystal);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.12, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3aa2ff).multiplyScalar(0.8), transparent: true, opacity: 0, fog: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(bp).setY(bp.y + 0.05);
    markBloom(ring);
    this.scene.add(col, crystal, ring);
    this.staticBlob(bp.x, bp.y, bp.z, 1.1);
    this.colliders.push({ x: bp.x, z: bp.z, r: 0.4 });
    z.beacon = { crystal, ring, lit: false };
  }

  private buildZones() {
    const s = this.scene;
    // checkpoints at each zone's entrance
    this.zones.forEach((z, i) => {
      if (i === 0) { z.checkpoint.set(-2, 0, 15); z.cpYaw = Math.PI; }
      else {
        const prev = this.zones[i - 1].c;
        const dir = new THREE.Vector2(z.c.x - prev.x, z.c.y - prev.y).normalize();
        z.checkpoint.set(z.c.x - dir.x * (z.r - 3.5), 0, z.c.y - dir.y * (z.r - 3.5));
        z.cpYaw = Math.atan2(dir.x, dir.y);
      }
      z.checkpoint.y = this.heightAt(z.checkpoint.x, z.checkpoint.z);
      this.beacon(z);
    });

    // gates (Sith wards) between zones
    this.gateMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { time: { value: 0 }, color: { value: new THREE.Color(0xff3a1a).multiplyScalar(0.7) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float time; uniform vec3 color; varying vec2 vUv;
        void main(){
          float scan = 0.5 + 0.5 * sin(vUv.y * 90.0 - time * 6.0);
          float hex = 0.5 + 0.5 * sin(vUv.x * 60.0 + sin(vUv.y * 30.0 + time) * 2.0);
          float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) * smoothstep(1.0, 0.7, vUv.y);
          float a = (0.18 + scan * 0.25 + hex * 0.12) * edge;
          a += (1.0 - smoothstep(0.0, 0.04, vUv.y)) * 0.8;
          gl_FragColor = vec4(color * a, 1.0);
        }`,
    });
    for (let i = 0; i < this.segs.length; i++) {
      const a = this.zones[i], b = this.zones[i + 1];
      const dir = new THREE.Vector2(b.c.x - a.c.x, b.c.y - a.c.y);
      const L = dir.length(); dir.normalize();
      const mid = (a.r + (L - a.r - b.r) / 2);
      const p = new THREE.Vector2(a.c.x + dir.x * mid, a.c.y + dir.y * mid);
      const y = this.heightAt(p.x, p.y);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_R * 2 + 4, 6, 1, 1), this.gateMat.clone());
      mesh.position.set(p.x, y + 2.8, p.y);
      mesh.rotation.y = Math.atan2(dir.x, dir.y);
      markBloom(mesh);
      s.add(mesh);
      // pylons
      const side = new THREE.Vector2(-dir.y, dir.x);
      for (const sg of [-1, 1]) {
        const px = p.x + side.x * (CORRIDOR_R + 1.6) * sg, pz = p.y + side.y * (CORRIDOR_R + 1.6) * sg;
        const py = this.heightAt(px, pz);
        const pyl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 5, 6), pbr(slateTex(), { color: 0x3b3a5c, bump: 0.6 }));
        pyl.position.set(px, py + 2.3, pz); pyl.castShadow = true;
        const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a10).multiplyScalar(2.5), fog: false }));
        cr.position.set(px, py + 5.2, pz); cr.scale.y = 1.8;
        markBloom(cr);
        this.crystals.push(cr);
        s.add(pyl, cr);
      }
      this.gates.push({ p, n: dir, mesh, open: 0, zone: i });
    }

    this.buildLanding();
    this.buildCamp();
    this.buildRuins();
    this.buildSanctum();
    this.buildBones();
  }

  private crate(x: number, z: number, s = 1, rot = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 0.9 * s, 1.1 * s), pbr(rustTex(), { color: 0xb8a088, bump: 1 }));
    const y = this.heightAt(x, z);
    m.position.set(x, y + 0.45 * s, z); m.rotation.y = rot;
    m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m);
    this.staticBlob(x, y, z, 1.9 * s);
    this.colliders.push({ x, z, r: 0.7 * s });
  }

  private buildLanding() {
    const ship = buildShip();
    const x = 10, z = 8;
    ship.position.set(x, this.heightAt(x, z) + 1.95, z);
    ship.rotation.y = -0.6;
    this.ship = ship;
    setEngineGlow(ship, 0.15);
    this.scene.add(ship);
    this.staticBlob(x, this.heightAt(x, z), z, 12);
    this.colliders.push({ x, z, r: 2.4 }, { x: x - 3 * Math.cos(0.6), z: z - 3 * Math.sin(0.6), r: 1.8 }, { x: x + 3 * Math.cos(0.6), z: z + 3 * Math.sin(0.6), r: 1.8 });
    this.crate(3, 10, 0.9, 0.3); this.crate(4.2, 11.2, 0.7, 1.1);
  }

  private buildCamp() {
    const s = this.scene;
    const c = this.zones[1].c;
    // wrecked crawler hull
    const rust = pbr(withRepeat(rustTex(), 3, 2), { color: 0xd0b8a0, metalness: 0.35, bump: 1.2 });
    const hull = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(14, 7, 8), rust);
    body.position.y = 3.2;
    const top = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 6.5), rust);
    top.position.set(-1, 8, 0);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(15, 1.8, 2.2), pbr(withRepeat(rustTex(), 4, 1), { color: 0x6a5a4a, metalness: 0.4 }));
    tread.position.set(0, 0.6, 3.8);
    const tread2 = tread.clone(); tread2.position.z = -3.8;
    hull.add(body, top, tread, tread2);
    hull.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    const hx = c.x + 12, hz = c.y - 4;
    hull.position.set(hx, this.heightAt(hx, hz) - 1.2, hz);
    hull.rotation.set(0.05, -0.9, 0.12);
    s.add(hull);
    this.staticBlob(hx, this.heightAt(hx, hz), hz, 20);
    const dir = new THREE.Vector2(Math.cos(0.9), Math.sin(0.9));
    for (let k = -2; k <= 2; k++) this.colliders.push({ x: hx + dir.x * k * 3, z: hz + dir.y * k * 3, r: 4.2 });
    // tents
    const cloth = pbr(clothTex(), { color: 0xa0643c, side: THREE.DoubleSide, bump: 0.6 });
    const cloth2 = pbr(clothTex(), { color: 0x8a7a5a, side: THREE.DoubleSide, bump: 0.6 });
    const tentPts: [number, number][] = [[-10, 6], [-14, -6], [-4, -14], [6, 14]];
    tentPts.forEach(([dx, dz], i) => {
      const x = c.x + dx, z = c.y + dz;
      const y = this.heightAt(x, z);
      const tent = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3.2, 7, 1, true), i % 2 ? cloth : cloth2);
      tent.position.set(x, y + 1.55, z); tent.rotation.y = rand(0, 3);
      tent.castShadow = true; tent.receiveShadow = true;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), pbr(leatherTex(), { color: 0x5a3c26 }));
      pole.position.set(x, y + 2, z);
      s.add(tent, pole);
      this.staticBlob(x, y, z, 6.5);
      this.colliders.push({ x, z, r: 2.3 });
    });
    // campfire embers (hazard-bright)
    const fx = c.x - 3, fz = c.y + 2;
    const fy = this.heightAt(fx, fz);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), this.rockMat);
      st.position.set(fx + Math.cos(a) * 0.7, fy + 0.1, fz + Math.sin(a) * 0.7);
      st.castShadow = true;
      s.add(st);
    }
    const ember = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.6, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7a1a).multiplyScalar(2), fog: false }));
    ember.position.set(fx, fy + 0.3, fz);
    ember.name = 'fire';
    markBloom(ember);
    s.add(ember);
    this.colliders.push({ x: fx, z: fz, r: 0.9 });
    for (const [dx, dz, r] of [[6, 8, 0.3], [7, 9.3, 1.4], [-8, -2, 0.8], [-6.8, -3, 2.2], [2, -10, 0.2]] as const) this.crate(c.x + dx, c.y + dz, 0.9, r);
    // scrap towers
    for (const [dx, dz] of [[-18, 4], [3, 20]]) {
      const x = c.x + dx, z = c.y + dz, y = this.heightAt(x, z);
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 6, 8), rust);
      tw.position.set(x, y + 3, z); tw.castShadow = true;
      const dish = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 6, 0, Math.PI * 2, 0, 1.2), rust);
      dish.position.set(x, y + 6.2, z); dish.rotation.x = 0.6; dish.castShadow = true;
      s.add(tw, dish);
      this.staticBlob(x, y, z, 2.6);
      this.colliders.push({ x, z, r: 0.9 });
    }
  }

  private buildRuins() {
    const s = this.scene;
    const c = this.zones[2].c;
    const slab = pbr(withRepeat(adobeTex(), 10), { color: 0xd8c0a0, bump: 1.2 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(21, 64), slab);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(c.x, this.heightAt(c.x, c.y) + 0.03, c.y);
    floor.receiveShadow = true;
    s.add(floor);
    const stone = pbr(withRepeat(sandstoneTex(), 1, 2), { color: 0xe0c4a0, bump: 1.4 });
    // two rows of pillars, some broken
    const rnd = mulberry32(5);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        const x = c.x + side * 11, z = c.y + 14 - k * 7;
        const broken = rnd() < 0.4;
        const h = broken ? 2 + rnd() * 3 : 8;
        const y = this.heightAt(x, z);
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, h, 14), stone);
        p.position.set(x, y + h / 2, z);
        p.castShadow = true; p.receiveShadow = true;
        const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 2.1), stone);
        base.position.set(x, y + 0.25, z); base.castShadow = true;
        s.add(p, base);
        if (!broken) {
          const capM = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.6, 2.2), stone);
          capM.position.set(x, y + h + 0.3, z); capM.castShadow = true;
          s.add(capM);
        } else {
          const chunk = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.4, 14), stone);
          chunk.position.set(x + side * -2.2, y + 0.7, z + rnd() * 2 - 1);
          chunk.rotation.set(Math.PI / 2, rnd() * 2, 0);
          chunk.castShadow = true;
          s.add(chunk);
          this.colliders.push({ x: chunk.position.x, z: chunk.position.z, r: 1.1 });
        }
        this.staticBlob(x, y, z, 3.4);
        this.colliders.push({ x, z, r: 1.05 });
      }
    }
    // great arch at the far end
    const ax = c.x, az = c.y - 22;
    const ay = this.heightAt(ax, az);
    for (const sd of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(2.2, 11, 2.2), stone);
      leg.position.set(ax + sd * 5, ay + 5.5, az); leg.castShadow = true; leg.receiveShadow = true;
      s.add(leg);
      this.colliders.push({ x: ax + sd * 5, z: az, r: 1.6 });
    }
    const lint = new THREE.Mesh(new THREE.BoxGeometry(13, 2, 2.6), stone);
    lint.position.set(ax, ay + 12, az); lint.castShadow = true;
    s.add(lint);
    // weathered statue of a robed figure
    const st = new THREE.Mesh(new THREE.CapsuleGeometry(1.1, 4, 6, 12), stone);
    st.position.set(c.x - 16, this.heightAt(c.x - 16, c.y) + 3, c.y);
    st.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 10), stone);
    head.position.copy(st.position).add(new THREE.Vector3(0, 3.6, 0));
    head.castShadow = true;
    s.add(st, head);
    this.colliders.push({ x: c.x - 16, z: c.y, r: 1.6 });
  }

  private buildSanctum() {
    const s = this.scene;
    const c = this.zones[3].c;
    const dark = pbr(withRepeat(slateTex(), 8), { color: 0x6a6680, bump: 1 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(23, 72), dark);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(c.x, this.heightAt(c.x, c.y) + 0.04, c.y);
    floor.receiveShadow = true;
    s.add(floor);
    const obsidian = pbr(withRepeat(slateTex(), 1, 3), { color: 0x3b3a5c, metalness: 0.3, roughness: 0.6, bump: 0.8 });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35;
      const x = c.x + Math.sin(a) * 24, z = c.y + Math.cos(a) * 24;
      if (Math.cos(a) > 0.92) continue; // leave the entrance open
      const y = this.heightAt(x, z);
      const h = 7 + (i % 3) * 2;
      const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1.3, h, 4), obsidian);
      ob.position.set(x, y + h / 2, z); ob.rotation.y = a;
      ob.castShadow = true; ob.receiveShadow = true;
      const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1a1a).multiplyScalar(2.6), fog: false }));
      cr.position.set(x, y + h + 0.8, z); cr.scale.y = 1.7;
      markBloom(cr);
      this.crystals.push(cr);
      s.add(ob, cr);
      this.staticBlob(x, y, z, 3.6);
      this.colliders.push({ x, z, r: 1.2 });
    }
    // altar
    const ay = this.heightAt(c.x, c.y - 14);
    const altar = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 2.2), obsidian);
    altar.position.set(c.x, ay + 0.6, c.y - 14); altar.castShadow = true; altar.receiveShadow = true;
    const holo = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a2a).multiplyScalar(2), fog: false }));
    holo.position.set(c.x, ay + 2.2, c.y - 14);
    holo.name = 'holocron';
    markBloom(holo);
    s.add(altar, holo);
    this.staticBlob(c.x, ay, c.y - 14, 5);
    this.colliders.push({ x: c.x - 1.2, z: c.y - 14, r: 1.3 }, { x: c.x + 1.2, z: c.y - 14, r: 1.3 });
    // inlaid red ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(17.7, 18, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a1a).multiplyScalar(0.8), transparent: true, opacity: 0.7, fog: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(c.x, this.heightAt(c.x, c.y) + 0.06, c.y);
    markBloom(ring);
    s.add(ring);
  }

  private buildBones() {
    // great beast skeleton in the first canyon corridor
    const s = this.scene;
    const bone = pbr(adobeTex(), { color: 0xf0e4cc, roughness: 0.8, bump: 0.5 });
    const a = this.zones[0].c, b = this.zones[1].c;
    const dir = new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
    const base = new THREE.Vector2(a.x + dir.x * 33, a.y + dir.y * 33);
    const yaw = Math.atan2(dir.x, dir.y);
    for (let i = 0; i < 6; i++) {
      const x = base.x + dir.x * i * 1.6 + 3.8 * -dir.y, z = base.y + dir.y * i * 1.6 + 3.8 * dir.x;
      const rib = new THREE.Mesh(new THREE.TorusGeometry(2.6 - Math.abs(i - 2.5) * 0.25, 0.14, 6, 18, Math.PI * 0.85), bone);
      rib.position.set(x, this.heightAt(x, z) - 0.1, z);
      rib.rotation.set(0, yaw + Math.PI / 2, 0.25);
      rib.castShadow = true;
      s.add(rib);
    }
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), bone);
    skull.scale.set(1, 0.7, 1.6);
    const kx = base.x + dir.x * 11 + 3.5 * -dir.y, kz = base.y + dir.y * 11 + 3.5 * dir.x;
    skull.position.set(kx, this.heightAt(kx, kz) + 0.4, kz);
    skull.rotation.y = yaw;
    skull.castShadow = true;
    s.add(skull);
    this.staticBlob(kx, this.heightAt(kx, kz), kz, 3.5);
    this.colliders.push({ x: kx, z: kz, r: 1.3 });
  }

  // ------------------------------------------------------------------ flow
  private placePlayer(p: THREE.Vector3, yaw: number) {
    const q = p.clone();
    q.y = this.heightAt(q.x, q.z);
    this.player.place(q, yaw);
    this.cam.snapBehind(yaw);
    this.cam.pitch = 0.3;
    this.cam.focus.set(q.x, q.y + 1.5, q.z);
  }

  private after(t: number, fn: () => void) { this.timers.push({ t, fn }); }

  enter() {
    const h = this.ctx.hud;
    h.show(true);
    h.showCombatUI(true);
    h.setName(this.ctx.look.name, this.ctx.stats.level);
    h.toast('Arakoa', 'Outer Rim · Landing Flats', 3.2);
    h.setObjective('Investigate the landing site', this.zones[0].name);
    sfx.wind(true);
    this.after(2.5, () => h.say('Master Kesh Varada', 'Arakoa. Vexion\u2019s scavenger clans are near — keep your blade close, Knight.', 5));
  }

  private activateZone(i: number) {
    const z = this.zones[i];
    z.state = 'active';
    this.active = i;
    const h = this.ctx.hud;
    if (this.cp !== i || !z.beacon!.lit) {
      this.cp = i;
      if (!z.beacon!.lit) {
        z.beacon!.lit = true;
        if (i > 0) { h.toast('Checkpoint', z.name, 2.2); sfx.checkpoint(); }
      }
    }
    const S = (kind: 'melee' | 'blaster', ang: number, dist: number) => () => {
      const p = new THREE.Vector3(z.c.x + Math.sin(ang) * dist, 0, z.c.y + Math.cos(ang) * dist);
      this.constrain(p, 0.5);
      p.y = this.heightAt(p.x, p.z);
      const e = new Scavenger(this.scene, p, kind);
      e.yaw = Math.atan2(this.player.pos.x - p.x, this.player.pos.z - p.z);
      this.world.enemies.push(e);
      this.fx.sandPuff(p, 26, 2.2, SAND);
      this.fx.directionalSand(p, new THREE.Vector3(0, 1, 0), 10, SAND);
    };
    const pAng = Math.atan2(this.player.pos.x - z.c.x, this.player.pos.z - z.c.y);
    const far = pAng + Math.PI;
    if (i === 0) {
      this.waves = [() => { [S('melee', far, 12), S('melee', far + 0.6, 13), S('melee', far - 0.6, 13)].forEach((f) => f()); }];
      this.spawnTimer = 5;
      this.after(4.4, () => h.say('', 'Something stirs beneath the dunes…', 2.5));
    } else if (i === 1) {
      this.waves = [
        () => { [S('melee', far, 12), S('melee', far + 0.5, 10), S('melee', far - 0.7, 12), S('blaster', far + 0.3, 20), S('blaster', far - 0.3, 20)].forEach((f) => f()); },
        () => { [S('melee', pAng + 1.6, 14), S('melee', pAng - 1.6, 14), S('blaster', far + 0.6, 20), S('blaster', far - 0.6, 20), S('blaster', far, 22)].forEach((f) => f()); h.say('', 'More Rakkans pour out of the crawler!', 3); },
      ];
      this.spawnTimer = 1.2;
      h.say('Rakkan Scavenger', 'Kreeta! Jedi-scrap! Take the glowstick!', 3, true);
    } else if (i === 2) {
      this.waves = [];
      this.spawnTimer = -1;
      this.apprenticeCalled = false;
      const ap = new Apprentice(this.scene, new THREE.Vector3(z.c.x, this.heightAt(z.c.x, z.c.y - 12), z.c.y - 12));
      this.apprentice = ap;
      this.world.enemies.push(ap);
      S('blaster', far + 0.5, 18)(); S('blaster', far - 0.5, 18)();
      const quick = this.seen.has('app');
      this.seen.add('app');
      h.say('Vael Morrin', 'A Jedi, alone, so far from the light? My master said you would come crawling.', quick ? 2.2 : 4, true);
      this.after(quick ? 1.6 : 3.6, () => {
        if (!ap.alive) return;
        ap.ignite();
        ap.intro = false;
        h.showBoss(ap.name, 'The Apprentice', 1);
        sfx.bossIntro();
        if (!quick) h.say('Vael Morrin', 'Let us see what the Republic\u2019s finest is worth.', 3, true);
      });
      h.setObjective('Defeat the Sith Apprentice', z.name);
    } else if (i === 3) {
      this.waves = [];
      this.spawnTimer = -1;
      const vp = new THREE.Vector3(z.c.x, 0, z.c.y - 10);
      vp.y = this.heightAt(vp.x, vp.z);
      const vx = new Vexion(this.scene, vp);
      this.vexion = vx;
      this.world.enemies.push(vx);
      vx.onPhase = (ph) => {
        h.setBoss(vx.hp / vx.maxHp, ph);
        if (ph === 1) { h.toast('Phase II', 'The staff ignites', 2); h.say('Darth Vexion', 'You mistake my patience for weakness.', 3.2, true); }
        if (ph === 2) { h.toast('Phase III', 'The Sanctum awakens', 2); h.say('Darth Vexion', 'Then burn with the rest of your Order!', 3.2, true); }
        this.fx.clear();
      };
      const quick = this.seen.has('vex');
      this.seen.add('vex');
      this.world.inputLocked = true;
      this.player.lock = null;
      const lines = quick ? 2.5 : 7.5;
      this.cine = {
        pos: vp.clone().add(new THREE.Vector3(3.5, 2.4, 9)),
        look: vp.clone().add(new THREE.Vector3(0, 1.8, 0)),
      };
      this.cineLook.copy(this.cam.focus);
      sfx.bossIntro();
      h.setObjective('Defeat Darth Vexion', z.name);
      h.say('Darth Vexion', quick ? 'Again? Your persistence is almost admirable.' : `So the Council sends a lone Knight. ${this.ctx.look.name}, is it? Your Order shines so brightly it cannot see its own shadow.`, quick ? 2.4 : 4.2, true);
      if (!quick) this.after(4.0, () => h.say('Darth Vexion', 'Kneel, and I will make your end quick.', 3, true));
      this.after(lines - 1.2, () => { vx.ignite(); this.cam.shake(0.2); });
      this.after(lines, () => {
        this.cine = null;
        this.world.inputLocked = false;
        vx.intro = false;
        h.showBoss(vx.name, 'Dark Lord of the Sith', 3);
        h.toast('Darth Vexion', 'Dark Lord of the Sith', 2.2);
      });
    }
    if (i < 2) h.setObjective(this.objText(i), z.name);
  }

  private objText(i: number) {
    const alive = this.world.enemies.filter((e) => e.alive).length;
    if (i === 0) return alive ? `Defeat the scavengers (${alive} remaining)` : 'Investigate the landing site';
    if (i === 1) return alive ? `Clear the scavenger camp (${alive} remaining)` : 'Clear the scavenger camp';
    return '';
  }

  private onKill(e: Enemy) {
    const h = this.ctx.hud;
    const st = this.ctx.stats;
    const gained = st.addXp(e.xp);
    h.damageNumber(e.pos.clone().setY(e.pos.y + 2.2), this.camera, `+${e.xp} XP`, 'info');
    if (gained) {
      sfx.levelUp();
      h.toast(`Level ${st.level}`, 'Health · Saber damage · Force regen increased', 2.6);
      this.player.hp = st.maxHp;
      this.player.force = st.maxForce;
      this.fx.ring(this.player.pos.clone().setY(this.player.pos.y + 0.1), 0xe3c27a, 0.4, 3, 0.8, 0.9);
      this.fx.aura(this.player.pos, 0xffe0a0, 30, 0.8, 2.5);
      h.setName(this.ctx.look.name, st.level);
    }
    if (this.active >= 0 && this.active < 2) h.setObjective(this.objText(this.active), this.zones[this.active].name);
    if (e === this.apprentice) {
      this.world.slowMotion(0.35, 1.2);
      h.hideBoss();
      h.say('Vael Morrin', 'Master… forgive… me…', 3, true);
      // clear remaining minions dramatically
      this.after(1.2, () => this.world.enemies.forEach((x) => x.alive && x !== e && x.die(this.world)));
    }
    if (e === this.vexion) this.victory();
  }

  private zoneCleared(i: number) {
    const z = this.zones[i];
    z.state = 'cleared';
    this.active = -1;
    const h = this.ctx.hud;
    sfx.checkpoint();
    if (i < this.gates.length) {
      h.toast('Area Cleared', 'The Sith ward collapses', 2.4);
      const next = ['Follow the canyon to the scavenger camp', 'Head for the ancient ruins', 'Confront Darth Vexion in his Sanctum'][i];
      h.setObjective(next, z.name);
      if (i === 0) this.after(2.6, () => h.say('Master Kesh Varada', 'Those scavengers bore Vexion\u2019s mark. Follow their tracks north.', 4.5));
      if (i === 2) this.after(2.6, () => h.say('Master Tova Lien', 'The apprentice has fallen. Vexion will feel it. Go — now.', 4));
    }
  }

  private onDeath() {
    if (this.dead) return;
    this.dead = true;
    const h = this.ctx.hud;
    this.ctx.stats.deaths++;
    this.world.slowMotion(0.4, 1.4);
    this.player.lock = null;
    h.hideBoss();
    const o = h.overlay('death', `<h1>You have fallen</h1><p>The Force will guide you back…</p><p style="opacity:.6;font-size:.85em">Returning to the last checkpoint</p>`);
    this.after(2.8, async () => {
      await h.fadeTo(true);
      h.removeOverlay(o);
      this.respawn();
      await new Promise((r) => setTimeout(r, 250));
      h.fadeTo(false);
    });
  }

  private respawn() {
    this.world.clearCombat();
    this.timers = [];
    this.cine = null;
    this.world.inputLocked = false;
    this.apprentice = null;
    this.vexion = null;
    this.waves = [];
    this.spawnTimer = -1;
    this.waveDelay = -1;
    if (this.active >= 0) this.zones[this.active].state = 'locked';
    this.active = -1;
    this.player.reset(this.ctx.stats);
    this.player.setSaber(true, true);
    const z = this.zones[this.cp];
    this.placePlayer(z.checkpoint, z.cpYaw);
    this.dead = false;
    this.ctx.hud.toast('Checkpoint', z.name, 1.8);
  }

  private victory() {
    if (this.finished) return;
    this.finished = true;
    const h = this.ctx.hud;
    this.world.slowMotion(0.25, 2.5);
    h.hideBoss();
    this.cam.shake(0.6);
    h.say('Darth Vexion', 'The light… was never… yours alone…', 4, true);
    const vx = this.vexion!;
    this.after(0.4, () => { this.fx.ring(vx.pos.clone().setY(vx.pos.y + 1), 0xff3020, 0.5, 14, 1.2, 0.8); sfx.explode(); });
    this.crystals.forEach((c) => ((c.material as THREE.MeshBasicMaterial).color.set(0x3aa2ff).multiplyScalar(1.5)));
    this.after(4.5, () => {
      sfx.victory();
      const st = this.ctx.stats;
      const secs = Math.round((performance.now() - st.startTime) / 1000);
      const time = `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s`;
      this.ctx.input.exitLock();
      this.wantsLock = false;
      const o = h.overlay('victory interactive', `
        <div style="color:var(--gold);letter-spacing:.5em;font-size:.8em;text-transform:uppercase">Darth Vexion has fallen</div>
        <h1>The Light Endures</h1>
        <p>Arakoa is free. Your name — <b>${this.ctx.look.name}</b> — will be spoken in the halls of the Temple.</p>
        <div class="stats"><span>Level</span><span>${st.level}</span><span>Foes defeated</span><span>${st.kills}</span><span>Falls</span><span>${st.deaths}</span><span>Time</span><span>${time}</span></div>
        <button class="btn">Play Again</button>`);
      o.querySelector('button')!.addEventListener('click', () => location.reload());
    });
  }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    this.t += dt;
    const inp = this.ctx.input;
    const h = this.ctx.hud;
    if (inp.wasPressed('KeyH')) h.toggleHelp();
    const sdt = this.world.step(dt);

    for (const tm of this.timers) tm.t -= dt;
    const due = this.timers.filter((t) => t.t <= 0);
    this.timers = this.timers.filter((t) => t.t > 0);
    due.forEach((t) => t.fn());

    // zone triggers
    const pp = this.player.pos;
    if (!this.dead && !this.finished) {
      this.zones.forEach((z, i) => {
        if (z.state === 'locked' && this.active < 0 && Math.hypot(pp.x - z.c.x, pp.z - z.c.y) < z.r - 2 && (i === 0 || this.zones[i - 1].state === 'cleared')) this.activateZone(i);
      });
      if (this.spawnTimer > 0) { this.spawnTimer -= dt; if (this.spawnTimer <= 0) { this.waves.shift()?.(); if (this.active >= 0 && this.active < 2) h.setObjective(this.objText(this.active), this.zones[this.active].name); } }
      if (this.active >= 0 && this.spawnTimer <= 0) {
        const alive = this.world.enemies.some((e) => e.alive);
        if (!alive) {
          if (this.waves.length) {
            if (this.waveDelay < 0) this.waveDelay = 1.4;
            this.waveDelay -= dt;
            if (this.waveDelay <= 0) { this.waveDelay = -1; this.waves.shift()!(); h.setObjective(this.objText(this.active), this.zones[this.active].name); }
          } else if (this.active !== 3) this.zoneCleared(this.active);
        }
      }
      // apprentice calls for help at half health
      const ap = this.apprentice;
      if (ap && ap.alive && !this.apprenticeCalled && ap.hp < ap.maxHp * 0.5) {
        this.apprenticeCalled = true;
        h.say('Vael Morrin', 'Rakkans — to me!', 2.5, true);
        const z = this.zones[2];
        for (const a of [0.8, -0.8]) {
          const p = new THREE.Vector3(z.c.x + Math.sin(a) * 16, 0, z.c.y + Math.cos(a) * 16);
          p.y = this.heightAt(p.x, p.z);
          const e = new Scavenger(this.scene, p, 'melee');
          this.world.enemies.push(e);
          this.fx.sandPuff(p, 24, 2, SAND);
        }
      }
    }

    this.world.update(sdt);

    // boss bar
    const boss = this.vexion?.alive && !this.vexion.intro ? this.vexion : this.apprentice?.alive && !this.apprentice.intro ? this.apprentice : null;
    if (boss) h.setBoss(boss.hp / boss.maxHp, boss === this.vexion ? this.vexion.phaseIndex : 0);

    // gates
    for (const g of this.gates) {
      const want = this.zones[g.zone].state === 'cleared' ? 1 : 0;
      g.open += (want - g.open) * Math.min(1, dt * 1.5);
      const m = g.mesh.material as THREE.ShaderMaterial;
      m.uniforms.time.value = this.t;
      g.mesh.visible = g.open < 0.98;
      g.mesh.scale.y = Math.max(0.01, 1 - g.open);
      if (g.open < 0.5 && Math.random() < 0.15) this.fx.glow.emit({ pos: new THREE.Vector3(g.mesh.position.x + rand(-5, 5), g.mesh.position.y - 2.6, g.mesh.position.z), vel: new THREE.Vector3(0, rand(0.5, 1.5), 0), life: 0.8, size: 0.12, color: new THREE.Color(0xff5a2a).multiplyScalar(1.5) });
    }
    // beacons
    for (const z of this.zones) {
      const b = z.beacon!;
      const cm = b.crystal.material as THREE.MeshBasicMaterial;
      cm.color.set(0x3aa2ff).multiplyScalar(b.lit ? 2.2 + Math.sin(this.t * 3) * 0.4 : 0.35);
      b.crystal.rotation.y += dt * (b.lit ? 1.5 : 0.3);
      const rm = b.ring.material as THREE.MeshBasicMaterial;
      rm.opacity += ((b.lit ? 0.35 : 0) - rm.opacity) * Math.min(1, dt * 2);
    }
    for (const c of this.crystals) c.rotation.y += dt * 0.8;
    const fire = this.fire ??= this.scene.getObjectByName('fire') ?? null;
    if (fire) {
      fire.scale.y = 1 + Math.sin(this.t * 13) * 0.15;
      if (Math.random() < 0.5) this.fx.glow.emit({ pos: fire.position.clone().add(new THREE.Vector3(rand(-0.2, 0.2), 0.2, rand(-0.2, 0.2))), vel: new THREE.Vector3(rand(-0.2, 0.2), rand(1, 2), rand(-0.2, 0.2)), life: rand(0.4, 0.9), size: rand(0.06, 0.14), color: new THREE.Color(0xff8a2a).multiplyScalar(1.8), drag: 0.6 });
    }
    const holo = this.holocron ??= this.scene.getObjectByName('holocron') ?? null;
    if (holo) { holo.rotation.y += dt; holo.position.y += Math.sin(this.t * 2) * 0.003; }
    // drifting sand haze around the player
    if (Math.random() < 0.6) {
      const p = pp.clone().add(new THREE.Vector3(rand(-18, 18), rand(0, 3), rand(-18, 18)));
      p.y = Math.max(p.y, this.heightAt(p.x, p.z) + rand(0.1, 2));
      this.fx.dust.emit({ pos: p, vel: new THREE.Vector3(rand(1.5, 3), rand(-0.1, 0.2), rand(0.5, 1.5)), life: rand(2, 4), size: rand(0.6, 1.4), color: new THREE.Color(0xe6c597), alpha: 0.07, drag: 1, grow: 0.5 });
    }

    this.fx.update(sdt, this.camera, this.ctx.renderer.renderer.domElement.height);

    // camera
    this.cam.lockTarget = this.player.lock ? this.player.lock.pos : null;
    if (this.cine) {
      const c = this.camera;
      c.position.lerp(this.cine.pos, 1 - Math.exp(-2.5 * dt));
      this.cineLook.lerp(this.cine.look, 1 - Math.exp(-3 * dt));
      c.lookAt(this.cineLook);
    } else {
      this.cam.update(dt, this.world.inputLocked ? null : inp, this.player.pos, 1.5);
    }
    this.lights.follow(this.player.pos);

    // lock-on reticle
    const lk = this.player.lock;
    if (lk && lk.alive) {
      const v = lk.pos.clone().setY(lk.pos.y + lk.height * 0.6).project(this.camera);
      h.setReticle(v.z < 1 ? { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight } : null);
    } else h.setReticle(null);
    void this.reticleTarget;

    // HUD bars
    const st = this.ctx.stats;
    h.setBars(this.player.hp, st.maxHp, this.player.force, st.maxForce, st.xp, st.xpToNext);
    h.setAbility('push', this.player.pushCd / 1.1, this.player.force >= 30);
    h.setAbility('heal', this.player.healCd / 2.5, this.player.force >= 50);
    h.setAbility('dodge', this.player.dodgeCd / 0.55, true);
  }

  exit() {
    sfx.wind(false);
    sfx.setHum(0, 0);
  }
}
