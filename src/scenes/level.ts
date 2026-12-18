import * as THREE from 'three';
import type { Ctx, GameScene } from './types';
import { Player } from '../game/player';
import { CombatWorld } from '../game/world';
import { FollowCamera } from '../game/camera';
import { Effects } from '../game/vfx';
import type { Enemy } from '../game/enemy';
import { Noise, mulberry32 } from '../core/noise';
import { blobShadowTex, pbr, rustTex, slateTex, type TexSet, withRepeat } from '../core/textures';
import { markBloom } from '../core/renderer';
import { applyEnvironment, makeLights, makeSky } from './env';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sfx } from '../core/audio';
import { clamp, rand, smoothstep } from '../core/math';
import { saveProgress } from '../game/save';

export interface ZoneSpec { name: string; c: [number, number]; r: number; /** radius of a flat stone floor at the center */ flat?: number }
export interface Zone {
  name: string; c: THREE.Vector2; r: number; flat: number;
  state: 'locked' | 'active' | 'cleared';
  checkpoint: THREE.Vector3; cpYaw: number;
  beacon?: { crystal: THREE.Mesh; ring: THREE.Mesh; lit: boolean };
}
interface Gate { p: THREE.Vector2; n: THREE.Vector2; mesh: THREE.Mesh; open: number; zone: number }
export interface Collider { x: number; z: number; r: number }

export interface LevelTheme {
  horizon: number; skyTop: number; skyGround: number; sunDir: THREE.Vector3; sunColor: number; sunIntensity: number;
  hemiSky: number; hemiGround: number; hemiIntensity: number; fog: number; bloom: [number, number]; env: number;
  ground: { set: TexSet; low: number; high: number; deep: number; bump: number; emissiveMap?: THREE.Texture; emissive?: number };
  rock: THREE.MeshStandardMaterial;
  beaconStone: THREE.MeshStandardMaterial;
  /** dust / footstep particle color */
  foot: number;
  /** ward (gate) color */
  ward: number;
  wardLabel: string;
  wall: number; wallVar: number; far: number; undul: number;
  weather: 'sand' | 'rain' | 'ash';
  start: { pos: THREE.Vector3; yaw: number };
  seed: number;
}

const CORRIDOR_R = 5.5;

/**
 * Shared engine for third-person ground levels: a chain of circular zones joined by corridors,
 * sculpted terrain, Force wards between zones, checkpoint beacons, waves, death/respawn and weather.
 */
export abstract class ZoneLevel implements GameScene {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  wantsLock = true;
  protected cam: FollowCamera;
  protected fx: Effects;
  protected world!: CombatWorld;
  protected player!: Player;
  protected zones: Zone[];
  protected segs: { a: THREE.Vector2; b: THREE.Vector2 }[] = [];
  protected gates: Gate[] = [];
  protected colliders: Collider[] = [];
  protected lights: ReturnType<typeof makeLights>;
  protected cp = 0;
  protected active = -1;
  protected waves: (() => void)[] = [];
  private waveDelay = -1;
  protected spawnTimer = -1;
  protected seen = new Set<string>();
  private timers: { t: number; fn: () => void }[] = [];
  protected cine: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  protected cineLook = new THREE.Vector3();
  protected dead = false;
  protected finished = false;
  protected t = 0;
  protected crystals: THREE.Mesh[] = [];
  protected noise: Noise;
  private rockBatch: THREE.BufferGeometry[] = [];
  private blobBatch: THREE.BufferGeometry[] = [];
  private mesaBatch: THREE.BufferGeometry[] = [];
  private _m = new THREE.Matrix4();
  private rain: THREE.LineSegments | null = null;
  private rainData: Float32Array | null = null;
  private terror = 0;

  constructor(protected ctx: Ctx, protected sceneName: 'arakoa' | 'ithera' | 'vashka', zones: ZoneSpec[], protected theme: LevelTheme) {
    applyEnvironment(this.scene, ctx.renderer.renderer, theme.env);
    this.noise = new Noise(theme.seed);
    const s = this.scene;
    ctx.renderer.setBloom(theme.bloom[0], theme.bloom[1]);
    this.zones = zones.map((z) => ({ name: z.name, c: new THREE.Vector2(...z.c), r: z.r, flat: z.flat ?? 0, state: 'locked' as const, checkpoint: new THREE.Vector3(), cpYaw: Math.PI }));
    for (let i = 0; i < this.zones.length - 1; i++) this.segs.push({ a: this.zones[i].c, b: this.zones[i + 1].c });
    s.add(makeSky(theme.skyTop, theme.horizon, theme.skyGround, theme.sunDir, theme.sunColor));
    s.background = new THREE.Color(theme.horizon);
    s.fog = new THREE.FogExp2(theme.horizon, theme.fog);
    this.lights = makeLights(s, { sunColor: theme.sunColor, sunIntensity: theme.sunIntensity, sunDir: theme.sunDir, skyColor: theme.hemiSky, groundColor: theme.hemiGround, hemiIntensity: theme.hemiIntensity, shadowSize: 30 });
    this.cam = new FollowCamera(innerWidth / innerHeight);
    this.camera = this.cam.camera;
    this.cam.groundAt = (x, z) => this.heightAt(x, z);
    this.fx = new Effects(s);
  }

  // ------------------------------------------------------------------ subclass hooks
  /** Build scenery for every zone (props, landmarks, colliders). */
  protected abstract buildProps(): void;
  /** Start the encounter for zone i (call beginZone first). */
  protected abstract activateZone(i: number): void;
  protected objText(_i: number): string { return ''; }
  protected onEnemyDown(_e: Enemy) {}
  protected onZoneCleared(_i: number) {}
  /** Clear boss references etc. when the player respawns. */
  protected resetEncounter() {}
  protected levelUpdate(_dt: number) {}
  protected currentBoss(): { e: Enemy; phase: number } | null { return null; }
  /** Final zones end through a scripted victory instead of clearing automatically. */
  protected isFinalZone(i: number) { return i === this.zones.length - 1; }
  protected abstract introText(): void;

  /** Call at the end of the subclass constructor. */
  protected build() {
    this.buildTerrain();
    this.buildCheckpointsAndWards();
    this.buildProps();
    this.buildRocks();
    this.flushBatches();
    this.player = new Player(this.scene, this.ctx.look);
    this.player.reset(this.ctx.stats);
    this.world = new CombatWorld(this.scene, this.fx, this.cam, this.ctx.hud, this.ctx.input, this.ctx.stats, this.player, {
      groundAt: (x, z) => this.heightAt(x, z),
      constrain: (p, r) => this.constrain(p, r),
      footColor: this.theme.foot,
      steer: (p, dx, dz) => this.steer(p, dx, dz),
    });
    this.world.onPlayerDeath = () => this.onDeath();
    this.world.onEnemyKilled = (e) => this.onKill(e);
    this.placePlayer(this.zones[0].checkpoint, this.zones[0].cpYaw);
    this.player.setSaber(true, true);
    if (this.theme.weather === 'rain') this.buildRain();
  }

  // ------------------------------------------------------------------ geometry
  protected sdf(x: number, z: number) {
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
    const T = this.theme, n = this.noise;
    const d = this.sdf(x, z);
    let flat = 1;
    for (const zn of this.zones) if (zn.flat > 0) flat = Math.min(flat, smoothstep(zn.flat - 3, zn.flat + 2, Math.hypot(x - zn.c.x, z - zn.c.y)));
    const undul = n.fbm(x * 0.025, z * 0.025, 4) * T.undul * flat;
    const w = smoothstep(-1.5, 14, d);
    const wall = Math.pow(w, 1.4) * (T.wall + T.wallVar * n.fbm(x * 0.012 + 7, z * 0.012, 3));
    const far = smoothstep(18, 90, d) * (T.far * 0.4 + T.far * 0.6 * n.ridge(x * 0.006, z * 0.006, 3));
    return undul + wall + far;
  }

  protected constrain(p: THREE.Vector3, r: number) {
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
    for (const c of this.colliders) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
      if (d < m && d > 1e-4) { p.x = c.x + (dx / d) * m; p.z = c.z + (dz / d) * m; }
    }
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
  steer(p: THREE.Vector3, dx: number, dz: number): [number, number] {
    const l = Math.hypot(dx, dz);
    if (l < 1e-5) return [dx, dz];
    const fx = dx / l, fz = dz / l;
    let sx = 0, sz = 0;
    for (const c of this.colliders) {
      const rx = c.x - p.x, rz = c.z - p.z;
      const ahead = rx * fx + rz * fz;
      if (ahead < 0 || ahead > 5 + c.r) continue;
      const lat = rx * -fz + rz * fx;
      const clear = c.r + 0.9;
      if (Math.abs(lat) > clear) continue;
      const k = (1 - Math.abs(lat) / clear) * (1 - ahead / (5 + c.r)) * 2.5;
      const side = lat >= 0 ? -1 : 1;
      sx += -fz * side * k; sz += fx * side * k;
    }
    return [fx + sx, fz + sz];
  }

  // ------------------------------------------------------------------ construction helpers
  protected bounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const z of this.zones) { minX = Math.min(minX, z.c.x - z.r); maxX = Math.max(maxX, z.c.x + z.r); minZ = Math.min(minZ, z.c.y - z.r); maxZ = Math.max(maxZ, z.c.y + z.r); }
    return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
  }

  private buildTerrain() {
    const b = this.bounds();
    const W = b.maxX - b.minX + 300, H = b.maxZ - b.minZ + 300;
    const g = new THREE.PlaneGeometry(W, H, Math.round(W / 2), Math.round(H / 2));
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const G = this.theme.ground;
    const low = new THREE.Color(G.low), high = new THREE.Color(G.high), deep = new THREE.Color(G.deep);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + b.cx, z = pos.getZ(i) + b.cz;
      const h = this.heightAt(x, z);
      pos.setXYZ(i, x, h, z);
      c.copy(low).lerp(high, clamp(h / 18, 0, 1));
      c.lerp(deep, (this.noise.fbm(x * 0.05 + 3, z * 0.05, 3) * 0.5 + 0.5) * 0.15);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const rep = withRepeat(G.set, W / 5.4, H / 5.4);
    const mat = pbr(rep, { color: 0xffffff, vertexColors: true, bump: G.bump });
    if (G.emissiveMap) {
      const em = G.emissiveMap.clone(); em.repeat.set(W / 5.4, H / 5.4); em.wrapS = em.wrapT = THREE.RepeatWrapping; em.needsUpdate = true;
      mat.emissiveMap = em; mat.emissive = new THREE.Color(G.emissive ?? 0xffffff); mat.emissiveIntensity = 1;
    }
    const terrain = new THREE.Mesh(g, mat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);
  }

  protected makeRock(seed: number, sx: number, sy: number, sz: number, detail = 3) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    const n = this.noise;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const k = n.fbm(v.x * 1.3 + seed, v.y * 1.3 + seed * 0.7, 4) * 0.35 + n.ridge(v.x * 2 + seed, v.z * 2, 3) * 0.15;
      v.multiplyScalar(1 + k + Math.sin(v.y * 9 + seed) * 0.03);
      if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.3;
      pos.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
    }
    g.computeVertexNormals();
    return g;
  }

  /** Static contact shadow, batched into one draw call. */
  protected staticBlob(x: number, y: number, z: number, size: number) {
    const g = new THREE.PlaneGeometry(size, size);
    g.rotateX(-Math.PI / 2);
    g.translate(x, y + 0.03, z);
    this.blobBatch.push(g);
  }

  protected addRock(x: number, z: number, sx: number, sy: number, sz: number, collide = false, shadowBlob = true) {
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
      const rocks = new THREE.Mesh(mergeGeometries(this.rockBatch), this.theme.rock);
      rocks.castShadow = true; rocks.receiveShadow = true;
      this.scene.add(rocks);
      this.rockBatch.forEach((g) => g.dispose());
      this.rockBatch = [];
    }
    if (this.mesaBatch.length) {
      this.scene.add(new THREE.Mesh(mergeGeometries(this.mesaBatch), this.theme.rock));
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
    const rnd = mulberry32(this.theme.seed + 99);
    const b = this.bounds();
    for (let i = 0; i < 560; i++) {
      const x = b.minX - 40 + rnd() * (b.maxX - b.minX + 80), z = b.minZ - 40 + rnd() * (b.maxZ - b.minZ + 80);
      const d = this.sdf(x, z);
      if (d < 3 || d > 26) continue;
      const big = d > 9;
      const s = big ? 4 + rnd() * 5 : 1.4 + rnd() * 2.6;
      this.addRock(x, z, s * (0.8 + rnd() * 0.6), s * (0.5 + rnd() * 0.8), s * (0.8 + rnd() * 0.6), false, !big);
    }
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 140 + rnd() * 160;
      const x = b.cx + Math.sin(a) * r, z = b.cz + Math.cos(a) * r * 1.2;
      const h = 30 + rnd() * 60, w = 20 + rnd() * 40;
      const g = new THREE.CylinderGeometry(w * 0.85, w, h, 20, 8);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const vx = p.getX(k), vy = p.getY(k), vz = p.getZ(k);
        const nn = 1 + this.noise.fbm(vx * 0.08 + i, vy * 0.05, 3) * 0.25 + Math.sin(vy * 0.6) * 0.02;
        p.setXYZ(k, vx * nn, vy, vz * nn);
      }
      g.computeVertexNormals();
      g.translate(x, this.heightAt(x, z) + h / 2 - 6, z);
      this.mesaBatch.push(g.toNonIndexed());
    }
    for (let i = 0; i < 70; i++) {
      const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
      const d = this.sdf(x, z);
      if (d > -2.5 || d < -14) continue;
      let onFloor = false;
      for (const zn of this.zones) if (zn.flat > 0 && Math.hypot(x - zn.c.x, z - zn.c.y) < zn.flat + 1) onFloor = true;
      if (onFloor) continue;
      const s = 0.3 + rnd() * 0.9;
      this.addRock(x, z, s * 1.3, s, s * 1.1, s > 0.8);
    }
  }

  protected crate(x: number, z: number, s = 1, rot = 0, color = 0xb8a088) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 0.9 * s, 1.1 * s), pbr(rustTex(), { color, bump: 1 }));
    const y = this.heightAt(x, z);
    m.position.set(x, y + 0.45 * s, z); m.rotation.y = rot;
    m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m);
    this.staticBlob(x, y, z, 1.9 * s);
    this.colliders.push({ x, z, r: 0.7 * s });
  }

  private beacon(z: Zone) {
    const p = z.checkpoint;
    const side = new THREE.Vector3(Math.cos(z.cpYaw), 0, -Math.sin(z.cpYaw));
    const bp = p.clone().addScaledVector(side, 2.6);
    bp.y = this.heightAt(bp.x, bp.z);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.3, 8), this.theme.beaconStone);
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

  private buildCheckpointsAndWards() {
    const s = this.scene;
    this.zones.forEach((z, i) => {
      if (i === 0) { z.checkpoint.copy(this.theme.start.pos); z.cpYaw = this.theme.start.yaw; }
      else {
        const prev = this.zones[i - 1].c;
        const dir = new THREE.Vector2(z.c.x - prev.x, z.c.y - prev.y).normalize();
        z.checkpoint.set(z.c.x - dir.x * (z.r - 3.5), 0, z.c.y - dir.y * (z.r - 3.5));
        z.cpYaw = Math.atan2(dir.x, dir.y);
      }
      z.checkpoint.y = this.heightAt(z.checkpoint.x, z.checkpoint.z);
      this.beacon(z);
    });
    const wardMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { time: { value: 0 }, color: { value: new THREE.Color(this.theme.ward).multiplyScalar(0.7) } },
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
    const pylonMat = pbr(slateTex(), { color: 0x3b3a5c, bump: 0.6 });
    for (let i = 0; i < this.segs.length; i++) {
      const a = this.zones[i], b = this.zones[i + 1];
      const dir = new THREE.Vector2(b.c.x - a.c.x, b.c.y - a.c.y);
      const L = dir.length(); dir.normalize();
      const mid = a.r + (L - a.r - b.r) / 2;
      const p = new THREE.Vector2(a.c.x + dir.x * mid, a.c.y + dir.y * mid);
      const y = this.heightAt(p.x, p.y);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_R * 2 + 4, 6, 1, 1), wardMat.clone());
      mesh.position.set(p.x, y + 2.8, p.y);
      mesh.rotation.y = Math.atan2(dir.x, dir.y);
      markBloom(mesh);
      s.add(mesh);
      const side = new THREE.Vector2(-dir.y, dir.x);
      for (const sg of [-1, 1]) {
        const px = p.x + side.x * (CORRIDOR_R + 1.6) * sg, pz = p.y + side.y * (CORRIDOR_R + 1.6) * sg;
        const py = this.heightAt(px, pz);
        const pyl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 5, 6), pylonMat);
        pyl.position.set(px, py + 2.3, pz); pyl.castShadow = true;
        const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(this.theme.ward).multiplyScalar(2.5), fog: false }));
        cr.position.set(px, py + 5.2, pz); cr.scale.y = 1.8;
        markBloom(cr);
        this.crystals.push(cr);
        s.add(pyl, cr);
      }
      this.gates.push({ p, n: dir, mesh, open: 0, zone: i });
    }
  }

  private buildRain() {
    const N = 1600;
    const pos = new Float32Array(N * 6);
    this.rainData = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) this.rainData.set([rand(-22, 22), rand(0, 18), rand(-22, 22)], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb8c8d0, transparent: true, opacity: 0.32, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  private updateWeather(dt: number) {
    const pp = this.player.pos;
    const w = this.theme.weather;
    if (w === 'sand' && Math.random() < 0.6) {
      const p = pp.clone().add(new THREE.Vector3(rand(-18, 18), rand(0, 3), rand(-18, 18)));
      p.y = Math.max(p.y, this.heightAt(p.x, p.z) + rand(0.1, 2));
      this.fx.dust.emit({ pos: p, vel: new THREE.Vector3(rand(1.5, 3), rand(-0.1, 0.2), rand(0.5, 1.5)), life: rand(2, 4), size: rand(0.6, 1.4), color: new THREE.Color(this.theme.horizon), alpha: 0.07, drag: 1, grow: 0.5 });
    }
    if (w === 'ash') {
      for (let i = 0; i < 3; i++) {
        const p = pp.clone().add(new THREE.Vector3(rand(-16, 16), rand(2, 9), rand(-16, 16)));
        this.fx.dust.emit({ pos: p, vel: new THREE.Vector3(rand(0.4, 1.2), rand(-0.9, -0.4), rand(-0.3, 0.3)), life: rand(3, 5), size: rand(0.06, 0.14), color: new THREE.Color(0xb0a8a4), alpha: 0.7, drag: 1 });
      }
      if (Math.random() < 0.15) this.fx.glow.emit({ pos: pp.clone().add(new THREE.Vector3(rand(-14, 14), rand(0, 4), rand(-14, 14))), vel: new THREE.Vector3(rand(-0.3, 0.3), rand(0.4, 1), rand(-0.3, 0.3)), life: rand(1.5, 3), size: rand(0.05, 0.09), color: new THREE.Color(0xff7a2a).multiplyScalar(1.4), drag: 0.9 });
    }
    if (w === 'rain' && this.rain && this.rainData) {
      const attr = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      const d = this.rainData;
      const n = d.length / 3;
      for (let i = 0; i < n; i++) {
        d[i * 3 + 1] -= 24 * dt;
        let x = d[i * 3], y = d[i * 3 + 1], z = d[i * 3 + 2];
        const wx = pp.x + x, wz = pp.z + z;
        const gy = this.heightAt(wx, wz) - pp.y;
        if (y < gy) {
          if (Math.random() < 0.02) this.fx.dust.emit({ pos: new THREE.Vector3(wx, pp.y + gy + 0.05, wz), vel: new THREE.Vector3(0, 0.6, 0), life: 0.3, size: 0.15, color: new THREE.Color(0xc8d4d8), alpha: 0.4 });
          y = d[i * 3 + 1] = rand(14, 18); x = d[i * 3] = rand(-22, 22); z = d[i * 3 + 2] = rand(-22, 22);
        }
        attr.setXYZ(i * 2, pp.x + x, pp.y + y, pp.z + z);
        attr.setXYZ(i * 2 + 1, pp.x + x - 0.12, pp.y + y + 0.7, pp.z + z - 0.06);
      }
      attr.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------------ flow
  protected placePlayer(p: THREE.Vector3, yaw: number) {
    const q = p.clone();
    q.y = this.heightAt(q.x, q.z);
    this.player.place(q, yaw);
    this.cam.snapBehind(yaw);
    this.cam.pitch = 0.3;
    this.cam.focus.set(q.x, q.y + 1.5, q.z);
  }

  protected after(t: number, fn: () => void) { this.timers.push({ t, fn }); }

  enter() {
    const h = this.ctx.hud;
    h.show(true);
    h.showCombatUI(true);
    h.setName(this.ctx.look.name, this.ctx.stats.level);
    h.defaultAbilities();
    h.setHelp(null);
    h.setBarLabels('', '');
    saveProgress(this.ctx, this.sceneName);
    if (this.theme.weather === 'rain') sfx.rain(true); else sfx.wind(true);
    this.introText();
  }

  /** Mark zone i active and light its checkpoint. */
  protected beginZone(i: number) {
    const z = this.zones[i];
    z.state = 'active';
    this.active = i;
    this.cp = i;
    if (!z.beacon!.lit) {
      z.beacon!.lit = true;
      if (i > 0) { this.ctx.hud.toast('Checkpoint', z.name, 2.2); sfx.checkpoint(); }
    }
  }

  /** Spawn helper: place an enemy at an angle/distance from the zone center, with a burst. */
  protected spawnAt<T extends Enemy>(i: number, ang: number, dist: number, make: (p: THREE.Vector3) => T): T {
    const z = this.zones[i];
    const p = new THREE.Vector3(z.c.x + Math.sin(ang) * dist, 0, z.c.y + Math.cos(ang) * dist);
    this.constrain(p, 0.5);
    p.y = this.heightAt(p.x, p.z);
    const e = make(p);
    e.yaw = Math.atan2(this.player.pos.x - p.x, this.player.pos.z - p.z);
    this.world.enemies.push(e);
    this.fx.sandPuff(p, 22, 2, this.theme.foot);
    return e;
  }

  protected refreshObjective() {
    if (this.active < 0) return;
    const t = this.objText(this.active);
    if (t) this.ctx.hud.setObjective(t, this.zones[this.active].name);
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
    this.refreshObjective();
    this.onEnemyDown(e);
  }

  private zoneCleared(i: number) {
    this.zones[i].state = 'cleared';
    this.active = -1;
    sfx.checkpoint();
    if (i < this.gates.length) this.ctx.hud.toast('Area Cleared', this.theme.wardLabel, 2.4);
    this.onZoneCleared(i);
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
    this.waves = [];
    this.spawnTimer = -1;
    this.waveDelay = -1;
    this.resetEncounter();
    if (this.active >= 0) this.zones[this.active].state = 'locked';
    this.active = -1;
    this.player.reset(this.ctx.stats);
    this.player.setSaber(true, true);
    const z = this.zones[this.cp];
    this.placePlayer(z.checkpoint, z.cpYaw);
    this.dead = false;
    this.ctx.hud.toast('Checkpoint', z.name, 1.8);
  }

  /** Shared end-of-chapter card; `onContinue` runs when the player clicks the button. */
  protected chapterComplete(kicker: string, title: string, body: string, button: string, onContinue: () => void) {
    const h = this.ctx.hud;
    const st = this.ctx.stats;
    const secs = Math.round((performance.now() - st.startTime) / 1000);
    const time = `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s`;
    this.ctx.input.exitLock();
    this.wantsLock = false;
    sfx.victory();
    const o = h.overlay('victory interactive', `
      <div style="color:var(--gold);letter-spacing:.5em;font-size:.8em;text-transform:uppercase">${kicker}</div>
      <h1>${title}</h1>
      <p>${body}</p>
      <div class="stats"><span>Level</span><span>${st.level}</span><span>Foes defeated</span><span>${st.kills}</span><span>Falls</span><span>${st.deaths}</span><span>Time</span><span>${time}</span></div>
      <button class="btn">${button}</button>`);
    o.querySelector('button')!.addEventListener('click', () => { sfx.uiConfirm(); h.removeOverlay(o); onContinue(); });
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

    const pp = this.player.pos;
    if (!this.dead && !this.finished) {
      this.zones.forEach((z, i) => {
        if (z.state === 'locked' && this.active < 0 && Math.hypot(pp.x - z.c.x, pp.z - z.c.y) < z.r - 2 && (i === 0 || this.zones[i - 1].state === 'cleared')) this.activateZone(i);
      });
      if (this.spawnTimer > 0) { this.spawnTimer -= dt; if (this.spawnTimer <= 0) { this.waves.shift()?.(); this.refreshObjective(); } }
      if (this.active >= 0 && this.spawnTimer <= 0) {
        const alive = this.world.enemies.some((e) => e.alive);
        if (!alive) {
          if (this.waves.length) {
            if (this.waveDelay < 0) this.waveDelay = 1.4;
            this.waveDelay -= dt;
            if (this.waveDelay <= 0) { this.waveDelay = -1; this.waves.shift()!(); this.refreshObjective(); }
          } else if (!this.isFinalZone(this.active)) this.zoneCleared(this.active);
        }
      }
    }
    this.levelUpdate(dt);
    this.world.update(sdt);

    const boss = this.currentBoss();
    if (boss) h.setBoss(boss.e.hp / boss.e.maxHp, boss.phase);

    for (const g of this.gates) {
      const want = this.zones[g.zone].state === 'cleared' ? 1 : 0;
      g.open += (want - g.open) * Math.min(1, dt * 1.5);
      (g.mesh.material as THREE.ShaderMaterial).uniforms.time.value = this.t;
      g.mesh.visible = g.open < 0.98;
      g.mesh.scale.y = Math.max(0.01, 1 - g.open);
      if (g.open < 0.5 && Math.random() < 0.15) this.fx.glow.emit({ pos: new THREE.Vector3(g.mesh.position.x + rand(-5, 5), g.mesh.position.y - 2.6, g.mesh.position.z), vel: new THREE.Vector3(0, rand(0.5, 1.5), 0), life: 0.8, size: 0.12, color: new THREE.Color(this.theme.ward).multiplyScalar(1.5) });
    }
    for (const z of this.zones) {
      const b = z.beacon!;
      (b.crystal.material as THREE.MeshBasicMaterial).color.set(0x3aa2ff).multiplyScalar(b.lit ? 2.2 + Math.sin(this.t * 3) * 0.4 : 0.35);
      b.crystal.rotation.y += dt * (b.lit ? 1.5 : 0.3);
      const rm = b.ring.material as THREE.MeshBasicMaterial;
      rm.opacity += ((b.lit ? 0.35 : 0) - rm.opacity) * Math.min(1, dt * 2);
    }
    for (const c of this.crystals) c.rotation.y += dt * 0.8;
    this.updateWeather(dt);

    // dread while a Force-feeder is near
    const wantTerror = this.world.forceSuppressed ? 1 : 0;
    this.terror += (wantTerror - this.terror) * Math.min(1, dt * 2.5);
    h.setTerror(this.terror);

    this.fx.update(sdt, this.camera, this.ctx.renderer.renderer.domElement.height);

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

    const lk = this.player.lock;
    if (lk && lk.alive) {
      const v = lk.pos.clone().setY(lk.pos.y + lk.height * 0.6).project(this.camera);
      h.setReticle(v.z < 1 ? { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight } : null);
    } else h.setReticle(null);

    const st = this.ctx.stats;
    h.setBars(this.player.hp, st.maxHp, this.player.force, st.maxForce, st.xp, st.xpToNext);
    h.setAbility('push', this.player.pushCd / 1.1, this.player.force >= 30 && !this.world.forceSuppressed);
    h.setAbility('heal', this.player.healCd / 2.5, this.player.force >= 50 && !this.world.forceSuppressed);
    h.setAbility('dodge', this.player.dodgeCd / 0.55, true);
  }

  exit() {
    sfx.wind(false);
    sfx.rain(false);
    sfx.setHum(0, 0);
    this.ctx.hud.setTerror(0);
    this.ctx.hud.hideBoss();
  }
}
