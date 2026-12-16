import * as THREE from 'three';
import { markBloom } from '../core/renderer';
import { blobShadowTex } from '../core/textures';
import { rand } from '../core/math';

const PVERT = /* glsl */ `
attribute float size; attribute vec4 pcolor; varying vec4 vColor; uniform float uScale;
void main(){ vColor = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_PointSize = size * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
const PFRAG = /* glsl */ `
varying vec4 vColor; uniform float uSoft;
void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = mix(1.0 - smoothstep(0.0, 1.0, d), pow(max(0.0, 1.0 - d), 2.2), uSoft);
  if (a <= 0.0) discard; gl_FragColor = vec4(vColor.rgb, vColor.a * a); }`;

interface PInit {
  pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number; color: THREE.Color; alpha?: number;
  gravity?: number; drag?: number; grow?: number;
}

/** GPU point particles; additive = emissive/bloom, otherwise normal-blended dust. */
export class ParticleSystem {
  points: THREE.Points;
  private n: number;
  private pos: Float32Array; private vel: Float32Array; private col: Float32Array; private size: Float32Array;
  private life: Float32Array; private maxLife: Float32Array; private baseSize: Float32Array; private grav: Float32Array; private drag: Float32Array; private grow: Float32Array; private baseCol: Float32Array;
  private cursor = 0;
  material: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, capacity: number, additive: boolean) {
    this.n = capacity;
    this.pos = new Float32Array(capacity * 3); this.vel = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 4); this.size = new Float32Array(capacity);
    this.life = new Float32Array(capacity); this.maxLife = new Float32Array(capacity);
    this.baseSize = new Float32Array(capacity); this.grav = new Float32Array(capacity);
    this.drag = new Float32Array(capacity); this.grow = new Float32Array(capacity); this.baseCol = new Float32Array(capacity * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: PVERT, fragmentShader: PFRAG,
      uniforms: { uScale: { value: 600 }, uSoft: { value: additive ? 0.0 : 1.0 } },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 4;
    if (additive) markBloom(this.points);
    scene.add(this.points);
  }

  emit(p: PInit) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.n;
    this.pos[i * 3] = p.pos.x; this.pos[i * 3 + 1] = p.pos.y; this.pos[i * 3 + 2] = p.pos.z;
    this.vel[i * 3] = p.vel.x; this.vel[i * 3 + 1] = p.vel.y; this.vel[i * 3 + 2] = p.vel.z;
    this.life[i] = this.maxLife[i] = p.life;
    this.baseSize[i] = p.size;
    this.grav[i] = p.gravity ?? 0; this.drag[i] = p.drag ?? 1; this.grow[i] = p.grow ?? 0;
    this.baseCol[i * 4] = p.color.r; this.baseCol[i * 4 + 1] = p.color.g; this.baseCol[i * 4 + 2] = p.color.b; this.baseCol[i * 4 + 3] = p.alpha ?? 1;
  }

  update(dt: number, scale: number) {
    this.material.uniforms.uScale.value = scale;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      const d = Math.pow(this.drag[i], dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt; this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const fade = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9;
      this.size[i] = this.baseSize[i] * (1 + this.grow[i] * t);
      this.col[i * 4] = this.baseCol[i * 4]; this.col[i * 4 + 1] = this.baseCol[i * 4 + 1]; this.col[i * 4 + 2] = this.baseCol[i * 4 + 2];
      this.col[i * 4 + 3] = this.baseCol[i * 4 + 3] * Math.max(0, fade);
      if (this.life[i] <= 0) this.size[i] = 0;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.pcolor.needsUpdate = true; g.attributes.size.needsUpdate = true;
  }

  clear() { this.life.fill(0); }
}

/** Streaking spark lines (additive, bloom). */
class SparkLines {
  lines: THREE.LineSegments;
  private n: number;
  private p: Float32Array; private v: Float32Array; private c: Float32Array; private life: Float32Array; private max: Float32Array; private base: Float32Array;
  private pos: Float32Array; private col: Float32Array; private cur = 0;
  constructor(scene: THREE.Scene, n: number) {
    this.n = n;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.c = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.base = new Float32Array(n * 3);
    this.pos = new Float32Array(n * 6); this.col = new Float32Array(n * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false;
    markBloom(this.lines);
    scene.add(this.lines);
  }
  emit(pos: THREE.Vector3, vel: THREE.Vector3, life: number, color: THREE.Color) {
    const i = this.cur; this.cur = (this.cur + 1) % this.n;
    this.p[i * 3] = pos.x; this.p[i * 3 + 1] = pos.y; this.p[i * 3 + 2] = pos.z;
    this.v[i * 3] = vel.x; this.v[i * 3 + 1] = vel.y; this.v[i * 3 + 2] = vel.z;
    this.life[i] = this.max[i] = life;
    this.base[i * 3] = color.r; this.base[i * 3 + 1] = color.g; this.base[i * 3 + 2] = color.b;
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      const k = i * 6;
      if (this.life[i] <= 0) { for (let j = 0; j < 6; j++) this.col[k + j] = 0; continue; }
      this.life[i] -= dt;
      this.v[i * 3 + 1] -= 9 * dt;
      this.v[i * 3] *= 0.96; this.v[i * 3 + 2] *= 0.96;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const f = Math.max(0, this.life[i] / this.max[i]);
      const L = 0.035;
      this.pos[k] = this.p[i * 3]; this.pos[k + 1] = this.p[i * 3 + 1]; this.pos[k + 2] = this.p[i * 3 + 2];
      this.pos[k + 3] = this.p[i * 3] - this.v[i * 3] * L; this.pos[k + 4] = this.p[i * 3 + 1] - this.v[i * 3 + 1] * L; this.pos[k + 5] = this.p[i * 3 + 2] - this.v[i * 3 + 2] * L;
      for (let j = 0; j < 3; j++) { this.col[k + j] = this.base[i * 3 + j] * f * 3; this.col[k + 3 + j] = this.base[i * 3 + j] * f * 0.6; }
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
  clear() { this.life.fill(0); }
}

interface Ring { mesh: THREE.Mesh; t: number; dur: number; r0: number; r1: number; alpha: number; active: boolean }
interface Bolt { line: THREE.Line; t: number; dur: number; a: THREE.Vector3; b: THREE.Vector3; active: boolean }
export interface Telegraph { mesh: THREE.Mesh; fill: THREE.Mesh; t: number; dur: number; radius: number; pos: THREE.Vector3; onDone: () => void; active: boolean }

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** All transient visual effects for a scene. */
export class Effects {
  glow: ParticleSystem;
  dust: ParticleSystem;
  sparks: SparkLines;
  private rings: Ring[] = [];
  private bolts: Bolt[] = [];
  telegraphs: Telegraph[] = [];
  private scene: THREE.Scene;
  scale = 600;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.glow = new ParticleSystem(scene, 1200, true);
    this.dust = new ParticleSystem(scene, 900, false);
    this.sparks = new SparkLines(scene, 400);
  }

  update(dt: number, camera: THREE.PerspectiveCamera, viewportH: number) {
    this.scale = viewportH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    this.glow.update(dt, this.scale);
    this.dust.update(dt, this.scale);
    this.sparks.update(dt);
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const u = Math.min(1, r.t / r.dur);
      const e = 1 - Math.pow(1 - u, 3);
      const s = r.r0 + (r.r1 - r.r0) * e;
      r.mesh.scale.set(s, s, s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.alpha * (1 - u);
      if (u >= 1) { r.active = false; r.mesh.visible = false; }
    }
    for (const b of this.bolts) {
      if (!b.active) continue;
      b.t += dt;
      if (b.t >= b.dur) { b.active = false; b.line.visible = false; continue; }
      this.jag(b);
    }
    for (const tg of this.telegraphs) {
      if (!tg.active) continue;
      tg.t += dt;
      const u = Math.min(1, tg.t / tg.dur);
      tg.fill.scale.setScalar(Math.max(0.01, u));
      const pulse = 0.55 + Math.sin(tg.t * 20) * 0.2;
      (tg.mesh.material as THREE.MeshBasicMaterial).opacity = pulse;
      if (u >= 1) {
        tg.active = false; tg.mesh.visible = false;
        tg.onDone();
      }
    }
  }

  clear() {
    this.glow.clear(); this.dust.clear(); this.sparks.clear();
    for (const r of this.rings) { r.active = false; r.mesh.visible = false; }
    for (const b of this.bolts) { b.active = false; b.line.visible = false; }
    for (const t of this.telegraphs) { t.active = false; t.mesh.visible = false; }
  }

  // ------------------------------------------------ emitters
  sparkBurst(pos: THREE.Vector3, dir: THREE.Vector3 | null, count: number, color: number | THREE.Color, speed = 6) {
    const c = new THREE.Color(color as any);
    const hot = c.clone().lerp(new THREE.Color(1, 1, 1), 0.5);
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize();
      if (dir) v.lerp(dir, 0.6).normalize();
      v.multiplyScalar(speed * rand(0.4, 1.3));
      this.sparks.emit(pos, v, rand(0.2, 0.5), hot);
    }
    for (let i = 0; i < Math.ceil(count / 3); i++) {
      this.glow.emit({ pos, vel: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(1.2), life: rand(0.1, 0.25), size: rand(0.25, 0.45), color: hot.clone().multiplyScalar(1.5), drag: 0.1 });
    }
  }

  hitBurst(pos: THREE.Vector3, dir: THREE.Vector3, color: number) {
    const c = new THREE.Color(color);
    this.sparkBurst(pos, dir, 14, c, 7);
    for (let i = 0; i < 6; i++) {
      this.glow.emit({ pos, vel: dir.clone().multiplyScalar(rand(1, 3)).add(new THREE.Vector3(rand(-1, 1), rand(0, 1.5), rand(-1, 1))), life: rand(0.15, 0.35), size: rand(0.12, 0.25), color: c.clone().multiplyScalar(2), drag: 0.05 });
    }
  }

  sandPuff(pos: THREE.Vector3, count = 6, strength = 1, color = 0xc9a26e) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      this.dust.emit({
        pos: _a.copy(pos).add(_b.set(rand(-0.2, 0.2), rand(0, 0.1), rand(-0.2, 0.2))),
        vel: new THREE.Vector3(rand(-1, 1) * strength, rand(0.3, 1.2) * strength, rand(-1, 1) * strength),
        life: rand(0.5, 1.1), size: rand(0.25, 0.55) * strength, color: c.clone().multiplyScalar(rand(0.85, 1.1)),
        alpha: 0.45, gravity: 0.6, drag: 0.2, grow: 1.5,
      });
    }
  }

  directionalSand(pos: THREE.Vector3, dir: THREE.Vector3, count = 10, color = 0xc9a26e) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const v = dir.clone().multiplyScalar(rand(1.5, 4)).add(new THREE.Vector3(rand(-1, 1), rand(0.5, 2), rand(-1, 1)));
      this.dust.emit({ pos, vel: v, life: rand(0.5, 1), size: rand(0.2, 0.5), color: c, alpha: 0.5, gravity: 3, drag: 0.3, grow: 1.2 });
    }
  }

  ambientMote(pos: THREE.Vector3, color: number, size = 0.08) {
    this.glow.emit({ pos, vel: new THREE.Vector3(rand(-0.2, 0.2), rand(0.1, 0.4), rand(-0.2, 0.2)), life: rand(1.5, 3), size, color: new THREE.Color(color), alpha: 0.6, drag: 0.8 });
  }

  aura(pos: THREE.Vector3, color: number, count = 3, radius = 0.5, up = 1.5) {
    const c = new THREE.Color(color).multiplyScalar(1.5);
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const p = new THREE.Vector3(pos.x + Math.cos(a) * radius, pos.y + rand(0, 1.6), pos.z + Math.sin(a) * radius);
      this.glow.emit({ pos: p, vel: new THREE.Vector3(-Math.cos(a) * 0.3, rand(0.5, 1) * up, -Math.sin(a) * 0.3), life: rand(0.5, 1), size: rand(0.08, 0.18), color: c, drag: 0.5 });
    }
  }

  ring(pos: THREE.Vector3, color: number, r0: number, r1: number, dur: number, alpha = 0.8, vertical: THREE.Vector3 | null = null, thickness = 0.12) {
    let r = this.rings.find((x) => !x.active);
    if (!r) {
      const mesh = new THREE.Mesh(new THREE.RingGeometry(1 - thickness, 1, 48), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      markBloom(mesh);
      this.scene.add(mesh);
      r = { mesh, t: 0, dur: 1, r0: 0, r1: 1, alpha: 1, active: false };
      this.rings.push(r);
    }
    const m = r.mesh.material as THREE.MeshBasicMaterial;
    m.color.set(color).multiplyScalar(1.6);
    r.mesh.position.copy(pos);
    r.mesh.rotation.set(0, 0, 0);
    if (vertical) r.mesh.lookAt(_a.copy(pos).add(vertical));
    else r.mesh.rotation.x = -Math.PI / 2;
    Object.assign(r, { t: 0, dur, r0, r1, alpha, active: true });
    r.mesh.visible = true;
    r.mesh.scale.setScalar(r0);
  }

  lightning(a: THREE.Vector3, b: THREE.Vector3, dur = 0.12, color = 0xb36bff) {
    let bolt = this.bolts.find((x) => !x.active);
    if (!bolt) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      line.frustumCulled = false;
      markBloom(line);
      this.scene.add(line);
      bolt = { line, t: 0, dur, a: new THREE.Vector3(), b: new THREE.Vector3(), active: false };
      this.bolts.push(bolt);
    }
    (bolt.line.material as THREE.LineBasicMaterial).color.set(color).multiplyScalar(3);
    bolt.a.copy(a); bolt.b.copy(b); bolt.t = 0; bolt.dur = dur; bolt.active = true; bolt.line.visible = true;
    this.jag(bolt);
  }

  private jag(b: Bolt) {
    const attr = b.line.geometry.attributes.position as THREE.BufferAttribute;
    const n = attr.count;
    const len = b.a.distanceTo(b.b);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      _a.copy(b.a).lerp(b.b, u);
      const j = Math.sin(u * Math.PI) * len * 0.08;
      if (i > 0 && i < n - 1) _a.add(_b.set(rand(-j, j), rand(-j, j), rand(-j, j)));
      attr.setXYZ(i, _a.x, _a.y, _a.z);
    }
    attr.needsUpdate = true;
  }

  /** Ground warning circle that fills over `dur`, then fires onDone. */
  telegraph(pos: THREE.Vector3, radius: number, dur: number, color: number, onDone: () => void) {
    let tg = this.telegraphs.find((x) => !x.active);
    if (!tg) {
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      fill.position.z = 0.01;
      mesh.add(fill);
      mesh.rotation.x = -Math.PI / 2;
      markBloom(mesh);
      this.scene.add(mesh);
      tg = { mesh, fill, t: 0, dur, radius, pos: new THREE.Vector3(), onDone, active: false };
      this.telegraphs.push(tg);
    }
    (tg.mesh.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(1.5);
    (tg.fill.material as THREE.MeshBasicMaterial).color.set(color);
    tg.mesh.position.copy(pos).y += 0.06;
    tg.mesh.scale.setScalar(radius);
    Object.assign(tg, { t: 0, dur, radius, onDone, active: true });
    tg.pos.copy(pos);
    tg.mesh.visible = true;
  }
}

/** Soft radial contact shadow decal that sits on the ground under an entity or prop. */
export class BlobShadow {
  mesh: THREE.Mesh;
  constructor(parent: THREE.Object3D, size = 1, opacity = 0.75) {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: blobShadowTex(), transparent: true, depthWrite: false, opacity, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.scale.setScalar(size);
    this.mesh.renderOrder = 1;
    parent.add(this.mesh);
  }
  set(x: number, y: number, z: number, size?: number, opacity?: number) {
    this.mesh.position.set(x, y + 0.02, z);
    if (size !== undefined) this.mesh.scale.setScalar(size);
    if (opacity !== undefined) (this.mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  }
  dispose() { this.mesh.parent?.remove(this.mesh); }
}
