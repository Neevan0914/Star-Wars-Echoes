import * as THREE from 'three';
import type { Ctx, GameScene, TravelPlan } from './types';
import { buildShip, setEngineGlow, applyEnvironment } from './env';
import { planetTex, glowTex, nebulaTex, type PlanetKind } from '../core/textures';
import { markBloom } from '../core/renderer';
import { sfx } from '../core/audio';
import { easeInOutCubic, rand } from '../core/math';
import { Effects } from '../game/vfx';

const atmoMat = (color: number, power = 3) => new THREE.ShaderMaterial({
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
  uniforms: { color: { value: new THREE.Color(color) }, power: { value: power } },
  vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 color; uniform float power; varying vec3 vN; varying vec3 vV;
    void main(){ float f = pow(1.0 - abs(dot(vN, vV)), power); gl_FragColor = vec4(color * f * 1.4, 1.0); }`,
});

const ATMO: Record<PlanetKind, [number, number]> = { coruscant: [0x6fa0ff, 2.5], arakoa: [0xffc890, 2.2], ithera: [0x8fd8ff, 2.3], vashka: [0xff7a4a, 2.6] };

function makePlanet(kind: PlanetKind, r: number) {
  const g = new THREE.Group();
  const tx = planetTex(kind);
  const mat = new THREE.MeshStandardMaterial({ map: tx.map, roughness: 0.9, metalness: 0.05 });
  if (tx.emissive) { mat.emissiveMap = tx.emissive; mat.emissive = new THREE.Color(kind === 'vashka' ? 0xff6a2a : 0xffa860); mat.emissiveIntensity = 0.9; }
  g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 96, 64), mat));
  g.add(new THREE.Mesh(new THREE.SphereGeometry(r * 1.04, 64, 48), atmoMat(ATMO[kind][0], ATMO[kind][1])));
  return g;
}

/** A hyperspace hop: departure, the jump, and (optionally) arrival over the destination world. */
export class TravelScene implements GameScene {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 6000);
  wantsLock = false;
  private ship = buildShip();
  private t = 0;
  private fromGroup = new THREE.Group();
  private toGroup = new THREE.Group();
  private stars!: THREE.Points;
  private streaks!: THREE.LineSegments;
  private streakData: { z: number; x: number; y: number; s: number }[] = [];
  private flash = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, fog: false }));
  private caption!: HTMLElement;
  private bars: HTMLElement[] = [];
  private skipEl!: HTMLElement;
  private phase = -1;
  private done = false;
  private sun: THREE.DirectionalLight;
  private fx: Effects;
  private DUR = 16;
  private plan: TravelPlan;
  private jumped = false;

  constructor(private ctx: Ctx) {
    applyEnvironment(this.scene, ctx.renderer.renderer, 0.25);
    const s = this.scene;
    s.background = new THREE.Color(0x02030a);
    ctx.renderer.setBloom(0.9, 0.5);
    this.fx = new Effects(s);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 3);
    this.sun.position.set(-80, 40, 60);
    s.add(this.sun, new THREE.HemisphereLight(0x8fa3c8, 0x221a14, 0.35));

    // stars
    const N = 4000, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(2500, 3500));
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.6, sizeAttenuation: false, fog: false }));
    s.add(this.stars);

    const plan = ctx.travel;
    this.plan = plan;
    this.DUR = plan.to ? 16 : 8.75;
    if (plan.from === 'nebula') {
      const neb = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), new THREE.MeshBasicMaterial({ map: nebulaTex(), side: THREE.BackSide, fog: false }));
      this.fromGroup.add(neb);
      s.add(this.fromGroup);
    } else {
      const fromP = makePlanet(plan.from, 400);
      this.fromGroup.add(fromP);
      this.fromGroup.position.set(0, -470, -120);
      s.add(this.fromGroup);
    }
    if (plan.to) {
      const toP = makePlanet(plan.to, 380);
      const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(0xfff0c8).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      sunSprite.scale.setScalar(380);
      sunSprite.position.set(-1500, 700, -2600);
      markBloom(sunSprite);
      this.toGroup.add(toP, sunSprite);
      this.toGroup.position.set(150, -420, -900);
      this.toGroup.visible = false;
      s.add(this.toGroup);
    }

    // hyperspace streaks
    const SN = 900;
    const lp = new Float32Array(SN * 6), lc = new Float32Array(SN * 6);
    for (let i = 0; i < SN; i++) {
      const a = rand(0, Math.PI * 2), r = rand(3, 40);
      this.streakData.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, z: rand(-600, 0), s: rand(0.6, 1.4) });
      const c = new THREE.Color().setHSL(0.58 + rand(-0.04, 0.06), 0.6, 0.75).multiplyScalar(2.2);
      lc.set([c.r, c.g, c.b, c.r * 0.2, c.g * 0.2, c.b * 0.3], i * 6);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
    this.streaks = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.streaks.frustumCulled = false;
    this.streaks.visible = false;
    markBloom(this.streaks);
    s.add(this.streaks);

    s.add(this.ship);
    this.ship.getObjectByName('struts')!.visible = false;
    this.flash.position.z = -1;
    this.camera.add(this.flash);
    s.add(this.camera);
  }

  enter() {
    const ui = this.ctx.hud.root;
    this.ctx.hud.show(false);
    for (const k of ['top', 'bot']) {
      const b = document.createElement('div'); b.className = 'cine ' + k; ui.append(b); this.bars.push(b);
      requestAnimationFrame(() => requestAnimationFrame(() => b.classList.add('on')));
    }
    this.caption = document.createElement('div');
    this.caption.className = 'caption';
    ui.append(this.caption);
    this.skipEl = document.createElement('div');
    this.skipEl.className = 'skip';
    this.skipEl.innerHTML = 'Press <kbd>Space</kbd> to skip';
    ui.append(this.skipEl);
    sfx.engine(3);
  }

  private setCaption(a: string, b: string) {
    this.caption.classList.remove('show');
    setTimeout(() => { this.caption.innerHTML = `<div class="a">${a}</div><div class="b">${b}</div>`; this.caption.classList.add('show'); }, 400);
  }

  update(dt: number) {
    if (this.done) return;
    this.t += dt;
    const t = this.t;
    const inp = this.ctx.input;
    if (inp.anyPressed('Space', 'Enter', 'Escape') || t > this.DUR) { this.finish(); return; }
    const flashM = this.flash.material as THREE.MeshBasicMaterial;
    const ship = this.ship;
    const cam = this.camera;
    let ph = 0;
    if (t > 4.2) ph = 1;
    if (t > 8.6 && this.plan.to) ph = 2;
    // spool the motivator so the jump's "thoom" lands on the white flash
    if (!this.jumped && t > 3.05) { this.jumped = true; sfx.hyperspace(); }
    if (ph !== this.phase) {
      this.phase = ph;
      if (ph === 0) this.setCaption(...this.plan.fromCaption);
      if (ph === 1) this.caption.classList.remove('show');
      if (ph === 2) { this.setCaption(...this.plan.toCaption); sfx.hyperspaceExit(); sfx.engine(4); }
    }
    if (ph === 0) {
      const u = t / 4.2;
      ship.position.set(0, 0, -u * u * 60);
      ship.rotation.set(0, Math.PI, Math.sin(t * 0.8) * 0.05);
      const e0 = easeInOutCubic(u);
      cam.position.set(7 - e0 * 5, 2.6 + e0 * 0.6, ship.position.z + 9 + (1 - e0) * 5);
      cam.lookAt(ship.position.x, ship.position.y, ship.position.z - 8);
      setEngineGlow(ship, 0.8 + u * 0.6);
      this.fromGroup.rotation.y += dt * 0.01;
      flashM.opacity = Math.max(0, (t - 3.7) / 0.5);
      if (Math.random() < 0.8) this.engineTrail();
    } else if (ph === 1) {
      const u = (t - 4.2) / 4.4;
      flashM.opacity = Math.max(0, 1 - (t - 4.2) / 0.5) + Math.max(0, (t - 8.1) / 0.5);
      this.fromGroup.visible = false;
      this.stars.visible = false;
      this.streaks.visible = true;
      ship.position.set(Math.sin(t * 1.3) * 0.3, Math.cos(t * 1.7) * 0.2, 0);
      ship.rotation.set(0, Math.PI, Math.sin(t * 2) * 0.06);
      cam.position.set(Math.sin(t * 0.6) * 2.5, 2.2, 11 - easeInOutCubic(u) * 2);
      cam.lookAt(0, 0, -8);
      cam.fov = 50 + Math.sin(Math.min(1, u * 4) * Math.PI / 2) * 25 - Math.max(0, u - 0.85) * 100;
      cam.updateProjectionMatrix();
      const attr = this.streaks.geometry.attributes.position as THREE.BufferAttribute;
      const stretch = 8 + Math.min(1, u * 3) * 60;
      for (let i = 0; i < this.streakData.length; i++) {
        const d = this.streakData[i];
        d.z += dt * 900 * d.s;
        if (d.z > 30) d.z -= 630;
        attr.setXYZ(i * 2, d.x, d.y, d.z);
        attr.setXYZ(i * 2 + 1, d.x, d.y, d.z - stretch * d.s);
      }
      attr.needsUpdate = true;
      setEngineGlow(ship, 2);
    } else {
      const u = Math.min(1, (t - 8.6) / (this.DUR - 8.6));
      if (cam.fov !== 50) { cam.fov = 50; cam.updateProjectionMatrix(); }
      flashM.opacity = Math.max(0, 1 - (t - 8.6) / 0.6);
      this.streaks.visible = false;
      this.fromGroup.visible = false;
      this.stars.visible = true;
      this.toGroup.visible = true;
      this.toGroup.rotation.y += dt * 0.008;
      const e = easeInOutCubic(u);
      ship.position.set(0, -e * 140, -e * 420);
      ship.rotation.set(-0.15 - e * 0.25, Math.PI, Math.sin(t * 0.7) * 0.08);
      cam.position.set(-14 + e * 6, 5 - e * 120, 18 - e * 400);
      cam.lookAt(ship.position.x, ship.position.y, ship.position.z);
      setEngineGlow(ship, 1.2);
      if (Math.random() < 0.6) this.engineTrail();
    }
    this.fx.update(dt, cam, this.ctx.renderer.renderer.domElement.height);
  }

  private engineTrail() {
    for (const sx of [2.1, -2.1]) {
      const p = new THREE.Vector3(sx, 0, -4.5).applyMatrix4(this.ship.matrixWorld);
      this.fx.glow.emit({ pos: p, vel: new THREE.Vector3(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3)), life: 0.4, size: 0.8, color: new THREE.Color(0x6ad0ff).multiplyScalar(1.2), grow: -0.6 });
    }
  }

  private finish() {
    if (this.done) return;
    this.done = true;
    this.ctx.goto(this.plan.next);
  }

  exit() {
    this.caption.remove();
    this.skipEl.remove();
    this.bars.forEach((b) => { b.classList.remove('on'); setTimeout(() => b.remove(), 900); });
  }
}
