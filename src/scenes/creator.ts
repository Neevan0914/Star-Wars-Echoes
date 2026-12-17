import * as THREE from 'three';
import type { Ctx, GameScene } from './types';
import { applyEnvironment } from './env';
import { Humanoid, P } from '../game/humanoid';
import { HAIR_COLORS, HAIR_STYLES, HILT_STYLES, ROBE_COLORS, SABER_COLORS, SKIN_TONES, type JediLook } from '../game/config';
import { goldTex, marbleTex, pbr, slateTex, withRepeat } from '../core/textures';
import { BlobShadow, Effects } from '../game/vfx';
import { SaberTrail } from '../game/saber';
import { markBloom } from '../core/renderer';
import { sfx } from '../core/audio';
import { rand } from '../core/math';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** Character creator with a live, rotating 3D preview. */
export class CreatorScene implements GameScene {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 200);
  wantsLock = false;
  private model!: Humanoid;
  private trail!: SaberTrail;
  private root = new THREE.Group();
  private panel!: HTMLElement;
  private title!: HTMLElement;
  private rotY = 0.5;
  private rotVel = 0.35;
  private dragging = false;
  private lastX = 0;
  private t = 0;
  private nextFlourish = 3;
  private fx: Effects;
  private look: JediLook;
  private ring!: THREE.Mesh;

  constructor(private ctx: Ctx) {
    applyEnvironment(this.scene, ctx.renderer.renderer, 0.35);
    this.look = { ...ctx.look };
    this.fx = new Effects(this.scene);
    const s = this.scene;
    s.background = new THREE.Color(0x14131a);
    s.fog = new THREE.FogExp2(0x14131a, 0.045);
    ctx.renderer.setBloom(0.8, 0.4);

    // studio: marble pedestal, slate floor, gold ring
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), pbr(withRepeat(slateTex(), 8), { color: 0x7a7f8c, bump: 0.8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.25, 64), pbr(withRepeat(marbleTex(), 1.5), { color: 0xffffff, bump: 0.2 }));
    ped.position.y = 0.125; ped.receiveShadow = true; ped.castShadow = true;
    const gold = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.03, 8, 80), pbr(goldTex(), { color: 0xd9b35e, metalness: 1, roughness: 0.4 }));
    gold.rotation.x = Math.PI / 2; gold.position.y = 0.25;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.42, 1.47, 80), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe3c27a).multiplyScalar(0.9), transparent: true, opacity: 0.6, fog: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.01;
    markBloom(this.ring);
    s.add(floor, ped, gold, this.ring, this.root);
    const shadow = new BlobShadow(s, 1.3, 0.7);
    shadow.set(0, 0.25, 0);

    // backdrop columns (muted)
    const colMat = pbr(withRepeat(marbleTex(), 1, 4), { color: 0x8c8678 });
    for (let i = 0; i < 9; i++) {
      const a = -1.2 + i * 0.3;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 12, 20), colMat);
      c.position.set(Math.sin(a) * 9 - 1, 6, -Math.cos(a) * 9);
      c.castShadow = true; c.receiveShadow = true;
      s.add(c);
    }

    // lighting: warm key, cool fill, rim
    const key = new THREE.DirectionalLight(0xffd8a8, 2.6);
    key.position.set(4, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 30 });
    key.shadow.radius = 5; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.8);
    rim.position.set(-5, 4, -6);
    const hemi = new THREE.HemisphereLight(0x8a9fc8, 0x3a2e24, 0.7);
    s.add(key, rim, hemi);

    this.buildModel();
    this.camera.position.set(-1.25, 1.55, 6.2);
    this.camera.lookAt(-0.6, 1.05, 0);
  }

  private buildModel() {
    if (this.model) { this.root.remove(this.model.root); this.trail.dispose(); }
    const L = this.look;
    this.model = new Humanoid({ robe: L.robe, skin: L.skin, hair: L.hair, hairColor: L.hairColor, weapon: 'saber', saberColor: L.saber, hilt: L.hilt, goldTrim: true });
    this.model.basePose = P.guardSaber;
    this.model.saber!.setOn(true, true);
    this.model.root.position.y = 0.25;
    this.root.add(this.model.root);
    this.trail = new SaberTrail(this.scene, L.saber);
  }

  enter() {
    const ui = this.ctx.hud.root;
    this.ctx.hud.show(false);
    const p = document.createElement('div');
    p.className = 'creator interactive';
    const L = this.look;
    const swatches = (key: keyof JediLook, list: { name: string; hex: number }[], glow = false) =>
      `<div class="swatches">${list.map((c) => `<div class="sw ${glow ? 'glow' : ''} ${L[key] === c.hex ? 'sel' : ''}" data-k="${key}" data-v="${c.hex}" title="${c.name}" style="background:${hex(c.hex)};color:${hex(c.hex)}"></div>`).join('')}</div>`;
    const chips = (key: keyof JediLook, list: { name: string; id: string }[]) =>
      `<div class="chips">${list.map((c) => `<button class="chip ${L[key] === c.id ? 'sel' : ''}" data-k="${key}" data-v="${c.id}">${c.name}</button>`).join('')}</div>`;
    p.innerHTML = `
      <div class="tag">The High Republic</div>
      <h1>Forge your Jedi</h1>
      <div class="sec"><label>Name</label><input type="text" maxlength="22" value="${L.name}" spellcheck="false"/></div>
      <div class="sec"><label>Robes</label>${swatches('robe', ROBE_COLORS)}</div>
      <div class="sec"><label>Skin</label>${swatches('skin', SKIN_TONES)}</div>
      <div class="sec"><label>Hair / Hood</label>${chips('hair', HAIR_STYLES)}</div>
      <div class="sec"><label>Hair Color</label>${swatches('hairColor', HAIR_COLORS)}</div>
      <div class="sec"><label>Kyber Crystal</label>${swatches('saber', SABER_COLORS, true)}</div>
      <div class="sec"><label>Hilt</label>${chips('hilt', HILT_STYLES)}</div>
      <div class="go"><button class="btn">Begin the Hunt</button></div>
      <div class="hint">Drag the preview to rotate. Click anywhere to enable sound.</div>`;
    ui.append(p);
    this.panel = p;
    const title = document.createElement('div');
    title.className = 'title-card';
    title.innerHTML = `<div class="b">A High Republic Tale</div><div class="a">Echoes of the Light</div>`;
    ui.append(title);
    this.title = title;
    requestAnimationFrame(() => requestAnimationFrame(() => { p.classList.add('show'); title.classList.add('show'); }));

    p.addEventListener('click', (e) => {
      sfx.init();
      const t = (e.target as HTMLElement).closest('[data-k]') as HTMLElement | null;
      if (!t) return;
      const k = t.dataset.k as keyof JediLook;
      const v = t.dataset.v!;
      (this.look as any)[k] = k === 'hair' || k === 'hilt' ? v : Number(v);
      p.querySelectorAll(`[data-k="${k}"]`).forEach((x) => x.classList.toggle('sel', x === t));
      sfx.ui();
      if (k === 'saber' || k === 'hilt') { this.buildModel(); sfx.ignite(); this.flourish(); }
      else this.model.setLook(this.look);
    });
    const input = p.querySelector('input')!;
    input.addEventListener('input', () => { this.look.name = input.value.trim() || 'Unnamed Knight'; });
    p.querySelector('.btn')!.addEventListener('click', () => {
      sfx.init();
      sfx.uiConfirm();
      this.ctx.look = { ...this.look, name: this.look.name.trim() || 'Unnamed Knight' };
      this.ctx.goto('council');
    });

    const cv = this.ctx.renderer.renderer.domElement;
    cv.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
  }

  private onDown = (e: PointerEvent) => { this.dragging = true; this.lastX = e.clientX; };
  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    this.lastX = e.clientX;
    this.rotY += dx * 0.01;
    this.rotVel = dx * 0.6;
  };
  private onUp = () => { this.dragging = false; };

  private flourish() {
    const clips = ['slash1', 'slash2', 'slash3'];
    this.model.play(clips[Math.floor(Math.random() * 3)], 0.7);
  }

  update(dt: number) {
    this.t += dt;
    if (!this.dragging) {
      this.rotVel += (0.35 - this.rotVel) * Math.min(1, dt * 1.5);
      this.rotY += this.rotVel * dt;
    }
    this.model.root.rotation.y = this.rotY;
    this.model.update(dt, 0);
    this.nextFlourish -= dt;
    if (this.nextFlourish <= 0) { this.flourish(); this.nextFlourish = rand(4, 7); }
    this.model.root.updateMatrixWorld(true);
    const s = this.model.saber!;
    const b = s.basePos(), t = s.tipPos();
    this.trail.update(b, t, this.model.action ? 1 : 0, dt);
    if (Math.random() < 0.15) this.fx.ambientMote(new THREE.Vector3(rand(-2, 2), rand(0, 0.4), rand(-2, 2)), 0xe3c27a, 0.05);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(this.t * 2) * 0.15;
    this.fx.update(dt, this.camera, this.ctx.renderer.renderer.domElement.height);
  }

  exit() {
    this.panel.remove();
    this.title.remove();
    const cv = this.ctx.renderer.renderer.domElement;
    cv.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
  }
}
