import * as THREE from 'three';
import { markBloom } from '../core/renderer';
import { goldTex, leatherTex, metalTex, pbr } from '../core/textures';
import type { HiltStyle } from './config';

const _v = new THREE.Vector3();

function hdr(color: number, k: number, whiten = 0) {
  const c = new THREE.Color(color);
  c.lerp(new THREE.Color(1, 1, 1), whiten);
  return c.multiplyScalar(k);
}

export class Blade {
  group = new THREE.Group();
  core: THREE.Mesh;
  glow: THREE.Mesh;
  constructor(color: number, public length: number, radius = 1) {
    const coreG = new THREE.CapsuleGeometry(0.0145 * radius, length, 4, 10);
    coreG.translate(0, length / 2, 0);
    const glowG = new THREE.CapsuleGeometry(0.036 * radius, length + 0.02, 4, 12);
    glowG.translate(0, length / 2, 0);
    this.core = new THREE.Mesh(coreG, new THREE.MeshBasicMaterial({ color: hdr(color, 2.2, 0.6), fog: false }));
    this.glow = new THREE.Mesh(glowG, new THREE.MeshBasicMaterial({
      color: hdr(color, 1.6), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    this.core.castShadow = false;
    this.group.add(this.core, this.glow);
    markBloom(this.group);
  }
  setColor(color: number) {
    (this.core.material as THREE.MeshBasicMaterial).color.copy(hdr(color, 2.2, 0.6));
    (this.glow.material as THREE.MeshBasicMaterial).color.copy(hdr(color, 1.6));
  }
}

/** A lightsaber: procedural hilt, emissive bloom blade(s), attached point light and ignition easing. */
export class Lightsaber {
  group = new THREE.Group();
  hilt = new THREE.Group();
  emitter = new THREE.Group();
  blades: Blade[] = [];
  mainBlade: Blade;
  light: THREE.PointLight;
  ignition = 0; // 0..1 eased
  private target = 0;
  color: number;
  doubleBlade: Blade | null = null;
  doubleTarget = 0;
  doubleIgnition = 0;
  flicker = 0;

  constructor(color: number, style: HiltStyle, public bladeLength = 1.05, opts: { staff?: boolean; noLight?: boolean } = {}) {
    this.color = color;
    const metal = pbr(metalTex(), { color: 0xb9bcc4, metalness: 0.9, roughness: 0.55, bump: 0.6 });
    const dark = pbr(leatherTex(), { color: 0x2a2624, metalness: 0.2, roughness: 0.8, bump: 1 });
    const gold = pbr(goldTex(), { color: 0xd4af5a, metalness: 1, roughness: 0.6 });
    const accent = style === 'ornate' ? gold : metal;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.17, 12), dark);
    grip.position.y = -0.02;
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.017, 0.045, 12), accent);
    pommel.position.y = -0.125;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.021, 0.05, 12), metal);
    neck.position.y = 0.085;
    this.hilt.add(grip, pommel, neck);
    for (const y of [-0.075, 0.035]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.004, 6, 16), accent);
      ring.rotation.x = Math.PI / 2; ring.position.y = y; this.hilt.add(ring);
    }
    // emitter shroud
    this.emitter.position.y = 0.11;
    const shroudR = style === 'ornate' ? 0.03 : 0.025;
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(shroudR, 0.022, 0.06, 12, 1, true), style === 'ornate' ? gold : metal);
    shroud.position.y = 0.03;
    (shroud.material as THREE.Material).side = THREE.DoubleSide;
    this.emitter.add(shroud);
    if (style === 'ornate') {
      for (let i = 0; i < 4; i++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.07, 0.02), gold);
        const a = (i / 4) * Math.PI * 2;
        fin.position.set(Math.cos(a) * 0.028, 0.02, Math.sin(a) * 0.028);
        fin.rotation.y = -a;
        this.emitter.add(fin);
      }
    }
    if (style === 'curved') {
      this.emitter.rotation.z = 0.32;
      this.emitter.position.x = -0.006;
    }
    this.hilt.add(this.emitter);

    this.mainBlade = new Blade(color, bladeLength);
    this.mainBlade.group.position.y = 0.06;
    this.emitter.add(this.mainBlade.group);
    this.blades.push(this.mainBlade);

    if (style === 'guard') {
      for (const s of [-1, 1]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.022), metal);
        vent.position.set(0.035 * s, 0.025, 0);
        this.emitter.add(vent);
        const q = new Blade(color, 0.13, 0.7);
        q.group.rotation.z = -s * Math.PI / 2;
        q.group.position.set(0.055 * s, 0.025, 0);
        this.emitter.add(q.group);
        this.blades.push(q);
      }
    }
    if (opts.staff) {
      // second emitter at pommel end (saber-staff), ignited separately
      const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.22, 12), dark);
      ext.position.y = -0.24;
      const em2 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.06, 12), metal);
      em2.position.y = -0.37;
      this.hilt.add(ext, em2);
      this.doubleBlade = new Blade(color, bladeLength * 0.95);
      this.doubleBlade.group.rotation.z = Math.PI;
      this.doubleBlade.group.position.y = -0.4;
      this.hilt.add(this.doubleBlade.group);
      this.doubleBlade.group.scale.set(1, 0.0001, 1);
      this.doubleBlade.group.visible = false;
    }
    this.hilt.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.layers.isEnabled(1)) o.castShadow = true; });
    this.group.add(this.hilt);

    this.light = new THREE.PointLight(color, 0, 7, 2);
    this.light.position.y = 0.6;
    if (!opts.noLight) this.emitter.add(this.light);
    this.setBladeScale(0);
  }

  setOn(on: boolean, instant = false) {
    this.target = on ? 1 : 0;
    if (instant) this.ignition = this.target;
  }
  get isOn() { return this.target > 0.5; }
  setDouble(on: boolean) { this.doubleTarget = on ? 1 : 0; }

  setColor(color: number) {
    this.color = color;
    this.blades.forEach((b) => b.setColor(color));
    this.doubleBlade?.setColor(color);
    this.light.color.set(color);
  }

  private setBladeScale(s: number) {
    for (const b of this.blades) {
      b.group.scale.set(1, Math.max(0.0001, s), 1);
      b.group.visible = s > 0.01;
    }
  }

  update(dt: number) {
    const speed = this.target > this.ignition ? 5 : 6;
    this.ignition += Math.sign(this.target - this.ignition) * Math.min(Math.abs(this.target - this.ignition), dt * speed);
    const e = 1 - Math.pow(1 - this.ignition, 3);
    this.setBladeScale(e);
    this.flicker = 0.92 + Math.random() * 0.08;
    if (this.doubleBlade) {
      this.doubleIgnition += Math.sign(this.doubleTarget - this.doubleIgnition) * Math.min(Math.abs(this.doubleTarget - this.doubleIgnition), dt * 4);
      const d = 1 - Math.pow(1 - this.doubleIgnition, 3);
      this.doubleBlade.group.scale.set(1, Math.max(0.0001, d * e), 1);
      this.doubleBlade.group.visible = d * e > 0.01;
    }
    this.light.intensity = e * 3.2 * this.flicker;
    for (const b of this.blades) (b.glow.material as THREE.MeshBasicMaterial).opacity = 0.38 + Math.random() * 0.08;
  }

  /** World-space positions of the blade base and tip. */
  basePos(out = new THREE.Vector3()) { return this.mainBlade.group.localToWorld(out.set(0, 0, 0)); }
  tipPos(out = new THREE.Vector3()) { return this.mainBlade.group.localToWorld(out.set(0, this.bladeLength, 0)); }
  midPos(out = new THREE.Vector3()) { return this.mainBlade.group.localToWorld(out.set(0, this.bladeLength * 0.6, 0)); }
  staffTipPos(out = new THREE.Vector3()) {
    if (!this.doubleBlade) return this.tipPos(out);
    return this.doubleBlade.group.localToWorld(out.set(0, this.doubleBlade.length, 0));
  }
}

/** Additive ribbon that trails a blade during swings. */
export class SaberTrail {
  mesh: THREE.Mesh;
  private n: number;
  private base: THREE.Vector3[] = [];
  private tip: THREE.Vector3[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private color: THREE.Color;
  intensity = 0;
  private geo: THREE.BufferGeometry;
  private primed = false;

  constructor(scene: THREE.Scene, color: number, segments = 16) {
    this.n = segments;
    this.color = new THREE.Color(color).multiplyScalar(0.8);
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(segments * 2 * 3);
    this.col = new Float32Array(segments * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i < segments - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    markBloom(this.mesh);
    scene.add(this.mesh);
    for (let i = 0; i < segments; i++) { this.base.push(new THREE.Vector3()); this.tip.push(new THREE.Vector3()); }
  }

  setColor(c: number) { this.color.set(c).multiplyScalar(0.8); }

  /** Push the current blade sample; `active` controls visibility strength (0..1). */
  update(base: THREE.Vector3, tip: THREE.Vector3, active: number, dt: number) {
    if (!this.primed) {
      this.primed = true;
      for (let i = 0; i < this.n; i++) { this.base[i].copy(base); this.tip[i].copy(tip); }
    }
    this.intensity += (active - this.intensity) * Math.min(1, dt * (active > this.intensity ? 30 : 10));
    // shift history
    const b0 = this.base.pop()!, t0 = this.tip.pop()!;
    b0.copy(base); t0.copy(tip);
    this.base.unshift(b0); this.tip.unshift(t0);
    if (this.intensity < 0.02) {
      this.mesh.visible = false;
      for (let i = 1; i < this.n; i++) { this.base[i].copy(base); this.tip[i].copy(tip); }
      return;
    }
    this.mesh.visible = true;
    for (let i = 0; i < this.n; i++) {
      const k = i * 6;
      // pull the inner edge toward the tip so the ribbon is tip-weighted
      _v.copy(this.base[i]).lerp(this.tip[i], 0.35);
      this.pos[k] = _v.x; this.pos[k + 1] = _v.y; this.pos[k + 2] = _v.z;
      this.pos[k + 3] = this.tip[i].x; this.pos[k + 4] = this.tip[i].y; this.pos[k + 5] = this.tip[i].z;
      const fade = Math.pow(1 - i / (this.n - 1), 1.6) * this.intensity;
      const ci = this.color;
      this.col[k] = ci.r * fade * 0.08; this.col[k + 1] = ci.g * fade * 0.08; this.col[k + 2] = ci.b * fade * 0.08;
      this.col[k + 3] = ci.r * fade; this.col[k + 4] = ci.g * fade; this.col[k + 5] = ci.b * fade;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.geo.dispose();
  }
}
