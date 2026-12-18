import * as THREE from 'three';
import type { Ctx, GameScene } from './types';
import { applyEnvironment } from './env';
import { Humanoid, P } from '../game/humanoid';
import { HAIR_COLORS, HAIR_STYLES, HILT_STYLES, ROBE_COLORS, SABER_COLORS, SKIN_TONES, type JediLook } from '../game/config';
import { goldTex, pbr, slateTex, withRepeat } from '../core/textures';
import { BlobShadow } from '../game/vfx';
import { sfx } from '../core/audio';
import { clamp, damp, dampAngle } from '../core/math';
import { CHAPTERS, loadProgress, restoreProgress } from '../game/save';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

type Tab = 'identity' | 'appearance' | 'saber';
type Shot = 'full' | 'face' | 'saber';

/** Look-at target, distance and height offset for each camera framing. */
const SHOTS: Record<Shot, { target: THREE.Vector3; dist: number; lift: number }> = {
  full: { target: new THREE.Vector3(0, 1.02, 0), dist: 5.4, lift: 0.3 },
  face: { target: new THREE.Vector3(0, 1.66, 0), dist: 2.35, lift: 0.08 },
  saber: { target: new THREE.Vector3(0, 1.3, 0), dist: 3.9, lift: 0.15 },
};

const HILT_NOTES: Record<string, string> = {
  classic: 'Standard Temple issue. Balanced and reliable.',
  curved: 'Angled emitter favoured by duelists.',
  guard: 'Vented quillons project a short crossguard.',
  ornate: 'Gilded ceremonial hilt of the High Republic.',
};

const NAMES = ['Kaelen Tor', 'Ysra Venn', 'Doran Achis', 'Mirae Solus', 'Tavi Orrin', 'Seren Kast', 'Joss Amari', 'Liora Fen', 'Bastian Rook', 'Nyra Coll', 'Edrin Vale', 'Ama Teskin'];

/** Character creator: quiet studio set, framed preview, three-section panel. */
export class CreatorScene implements GameScene {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 200);
  wantsLock = false;
  private model!: Humanoid;
  private root = new THREE.Group();
  private els: HTMLElement[] = [];
  private panel!: HTMLElement;
  private plateName!: HTMLElement;
  private look: JediLook;
  private tab: Tab = 'identity';
  private shot: Shot = 'full';
  private yaw = -0.38;
  private yawVel = 0;
  private dragging = false;
  private lastX = 0;
  private idleT = 0;
  private zoom = 1;
  private camTarget = SHOTS.full.target.clone();
  private camDist = SHOTS.full.dist;
  private camLift = SHOTS.full.lift;
  private offsetW = -1;
  private offsetH = -1;

  constructor(private ctx: Ctx) {
    applyEnvironment(this.scene, ctx.renderer.renderer, 0.28);
    this.look = { ...ctx.look };
    const s = this.scene;
    const bg = 0x0c0d11;
    s.background = new THREE.Color(bg);
    s.fog = new THREE.Fog(bg, 6, 13);
    ctx.renderer.setBloom(0.22, 0.08);

    // studio floor and a low stone plinth with a thin, unlit gold inlay
    const floor = new THREE.Mesh(new THREE.CircleGeometry(24, 64), pbr(withRepeat(slateTex(), 10), { color: 0x30333b, bump: 0.25 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const stone = pbr(withRepeat(slateTex(), 2, 0.3), { color: 0x3a3d45, bump: 0.6 });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.12, 0.16, 72), stone);
    plinth.position.y = 0.08;
    plinth.castShadow = true; plinth.receiveShadow = true;
    const inlay = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.007, 6, 120), pbr(goldTex(), { color: 0xc9a45c, metalness: 1, roughness: 0.45 }));
    inlay.rotation.x = Math.PI / 2;
    inlay.position.y = 0.161;
    s.add(floor, plinth, inlay, this.root);
    new BlobShadow(s, 1.5, 0.55).set(0, 0.16, 0);

    // warm key, cool rim, low fill
    const key = new THREE.DirectionalLight(0xffe2bf, 2.5);
    key.position.set(3.5, 6, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 20 });
    key.shadow.radius = 6; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight(0xa9c2ff, 2.2);
    rim.position.set(-4, 3.5, -5);
    const fill = new THREE.HemisphereLight(0x7d8aa8, 0x2a241e, 0.55);
    s.add(key, rim, fill);

    this.buildModel();
    this.updateCamera(1, true);
  }

  private buildModel() {
    const keepAction = this.model?.basePose;
    if (this.model) this.root.remove(this.model.root);
    const L = this.look;
    this.model = new Humanoid({ robe: L.robe, skin: L.skin, hair: L.hair, hairColor: L.hairColor, weapon: 'saber', saberColor: L.saber, hilt: L.hilt, goldTrim: true });
    const armed = this.tab === 'saber';
    this.model.basePose = keepAction ?? (armed ? P.guardSaber : P.relaxed);
    this.model.saber!.setOn(armed, true);
    this.model.root.position.y = 0.16;
    this.model.root.rotation.y = this.yaw;
    this.root.add(this.model.root);
  }

  // ------------------------------------------------------------------ UI
  enter() {
    const ui = this.ctx.hud.root;
    this.ctx.hud.show(false);
    const L = this.look;
    const save = loadProgress();
    const swatches = (key: keyof JediLook, list: { name: string; hex: number }[], shot: Shot) =>
      `<div class="cc-sw">${list.map((c) => `<button class="${L[key] === c.hex ? 'sel' : ''}" data-k="${key}" data-v="${c.hex}" data-shot="${shot}" data-name="${c.name}" title="${c.name}" style="background:${hex(c.hex)}"></button>`).join('')}</div>`;
    const nameOf = (list: { name: string; hex?: number; id?: string }[], v: unknown) => list.find((c) => c.hex === v || c.id === v)?.name ?? '';
    const row = (label: string, key: keyof JediLook, list: { name: string; hex?: number; id?: string }[], inner: string) =>
      `<div class="cc-row" data-rowshot="${key === 'robe' ? 'full' : key === 'saber' || key === 'hilt' ? 'saber' : 'face'}"><div class="cc-row-h"><span class="cc-lbl">${label}</span><span class="cc-val" data-val="${key}">${nameOf(list, L[key])}</span></div>${inner}</div>`;

    const p = document.createElement('aside');
    p.className = 'cc interactive';
    p.innerHTML = `
      <header class="cc-head">
        <div class="cc-eyebrow">Echoes of the Light</div>
        <h1>Create your Jedi</h1>
      </header>
      <nav class="cc-tabs">
        <button data-tab="identity" class="on">Identity</button>
        <button data-tab="appearance">Appearance</button>
        <button data-tab="saber">Lightsaber</button>
        <span class="ink"></span>
      </nav>
      <div class="cc-body">
        <section class="cc-pane on" data-pane="identity">
          <div class="cc-row">
            <div class="cc-row-h"><span class="cc-lbl">Name</span></div>
            <div class="cc-name"><input type="text" maxlength="22" value="${L.name}" spellcheck="false" aria-label="Name"/><button class="cc-link" data-act="random">Randomize</button></div>
          </div>
          <p class="cc-copy">The Republic is at the height of its golden age. On the frontier, outposts are falling silent. The High Council has summoned a Knight to find out why. That Knight is <b>you</b>.</p>
        </section>
        <section class="cc-pane" data-pane="appearance">
          ${row('Robes', 'robe', ROBE_COLORS, swatches('robe', ROBE_COLORS, 'full'))}
          ${row('Skin', 'skin', SKIN_TONES, swatches('skin', SKIN_TONES, 'face'))}
          ${row('Hair', 'hair', HAIR_STYLES, `<div class="cc-seg">${HAIR_STYLES.map((h) => `<button class="${L.hair === h.id ? 'sel' : ''}" data-k="hair" data-v="${h.id}" data-shot="face" data-name="${h.name}">${h.name}</button>`).join('')}</div>`)}
          ${row('Hair color', 'hairColor', HAIR_COLORS, swatches('hairColor', HAIR_COLORS, 'face'))}
        </section>
        <section class="cc-pane" data-pane="saber">
          ${row('Kyber crystal', 'saber', SABER_COLORS, swatches('saber', SABER_COLORS, 'saber'))}
          ${row('Hilt', 'hilt', HILT_STYLES, `<div class="cc-list">${HILT_STYLES.map((h) => `<button class="${L.hilt === h.id ? 'sel' : ''}" data-k="hilt" data-v="${h.id}" data-shot="saber" data-name="${h.name}"><span class="t">${h.name}</span><span class="d">${HILT_NOTES[h.id]}</span></button>`).join('')}</div>`)}
        </section>
      </div>
      <footer class="cc-foot">
        <button class="cc-begin">Begin <span>→</span></button>
        ${save ? `<button class="cc-continue"><span>Continue as ${save.look.name}</span><small>${CHAPTERS[save.scene]}</small></button>` : ''}
        <div class="cc-hint"><span>Drag to rotate</span><span>Scroll to zoom</span></div>
      </footer>`;
    const plate = document.createElement('div');
    plate.className = 'cc-plate';
    plate.innerHTML = `<div class="cc-eyebrow">Jedi Knight</div><div class="nm"></div><div class="sub">Order of the High Republic</div>`;
    const brand = document.createElement('div');
    brand.className = 'cc-brand';
    brand.textContent = 'A High Republic Tale';
    ui.append(p, plate, brand);
    this.els = [p, plate, brand];
    this.panel = p;
    this.plateName = plate.querySelector('.nm')!;
    this.plateName.textContent = L.name;
    requestAnimationFrame(() => requestAnimationFrame(() => { this.els.forEach((e) => e.classList.add('show')); this.moveInk(); }));

    // hovering a row frames the relevant part of the character
    p.querySelectorAll<HTMLElement>('[data-rowshot]').forEach((r) => r.addEventListener('pointerenter', () => { this.shot = r.dataset.rowshot as Shot; }));
    // tabs
    p.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as Tab)));

    // options
    p.addEventListener('click', (e) => {
      sfx.init();
      const t = (e.target as HTMLElement).closest('[data-k]') as HTMLElement | null;
      if (!t) return;
      const k = t.dataset.k as keyof JediLook;
      const v = t.dataset.v!;
      (this.look as any)[k] = k === 'hair' || k === 'hilt' ? v : Number(v);
      p.querySelectorAll(`[data-k="${k}"]`).forEach((x) => x.classList.toggle('sel', x === t));
      const val = p.querySelector(`[data-val="${k}"]`);
      if (val) val.textContent = t.dataset.name ?? '';
      this.shot = (t.dataset.shot as Shot) ?? this.shot;
      sfx.ui();
      if (k === 'hilt') { this.buildModel(); if (this.tab === 'saber') { this.model.saber!.setOn(false, true); this.model.saber!.setOn(true); sfx.ignite(); } }
      else if (k === 'saber') { this.model.setLook(this.look); this.model.saber!.setOn(false, true); this.model.saber!.setOn(true); sfx.ignite(); }
      else this.model.setLook(this.look);
    });

    const input = p.querySelector('input')!;
    input.addEventListener('input', () => {
      this.look.name = input.value.trim() || 'Unnamed Knight';
      this.plateName.textContent = this.look.name;
    });
    input.addEventListener('focus', () => { this.shot = 'full'; });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    p.querySelector('[data-act="random"]')!.addEventListener('click', () => {
      const options = NAMES.filter((n) => n !== this.look.name);
      this.look.name = options[Math.floor(Math.random() * options.length)];
      input.value = this.look.name;
      this.plateName.textContent = this.look.name;
      sfx.ui();
    });
    p.querySelector('.cc-continue')?.addEventListener('click', () => {
      sfx.init();
      sfx.uiConfirm();
      restoreProgress(this.ctx, save!);
      this.ctx.goto(save!.scene);
    });
    p.querySelector('.cc-begin')!.addEventListener('click', () => {
      sfx.init();
      sfx.uiConfirm();
      this.ctx.look = { ...this.look, name: this.look.name.trim() || 'Unnamed Knight' };
      this.ctx.goto('council');
    });

    const cv = this.ctx.renderer.renderer.domElement;
    cv.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    cv.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('resize', this.moveInk);
  }

  private setTab(tab: Tab) {
    if (tab === this.tab) return;
    this.tab = tab;
    sfx.ui();
    this.panel.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll<HTMLElement>('[data-pane]').forEach((s) => s.classList.toggle('on', s.dataset.pane === tab));
    this.moveInk();
    this.shot = tab === 'saber' ? 'saber' : tab === 'appearance' ? 'full' : 'full';
    const armed = tab === 'saber';
    if (armed !== this.model.saber!.isOn) {
      this.model.saber!.setOn(armed);
      this.model.basePose = armed ? P.guardSaber : P.relaxed;
      armed ? sfx.ignite() : sfx.retract();
    }
  }

  private moveInk = () => {
    const on = this.panel?.querySelector<HTMLElement>('.cc-tabs button.on');
    const ink = this.panel?.querySelector<HTMLElement>('.ink');
    if (!on || !ink) return;
    ink.style.width = on.offsetWidth + 'px';
    ink.style.transform = `translateX(${on.offsetLeft}px)`;
  };

  private onDown = (e: PointerEvent) => { this.dragging = true; this.lastX = e.clientX; this.yawVel = 0; };
  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    this.lastX = e.clientX;
    this.yaw += dx * 0.009;
    this.yawVel = dx * 0.5;
    this.idleT = 0;
  };
  private onUp = () => { this.dragging = false; };
  private onWheel = (e: WheelEvent) => { this.zoom = clamp(this.zoom + Math.sign(e.deltaY) * 0.08, 0.7, 1.35); };

  // ------------------------------------------------------------------ camera
  private updateCamera(dt: number, instant = false) {
    // Shift the projection so the character is centered in the space right of the panel.
    const w = innerWidth, h = innerHeight;
    if (w !== this.offsetW || h !== this.offsetH) {
      this.offsetW = w; this.offsetH = h;
      const panelW = this.panel?.getBoundingClientRect().width ?? Math.min(430, Math.max(340, w * 0.29));
      this.camera.aspect = w / h;
      this.camera.setViewOffset(w, h, -panelW / 2, 0, w, h);
      this.camera.updateProjectionMatrix();
    }
    const shot = SHOTS[this.shot];
    const k = instant ? 1 : 1 - Math.exp(-4 * dt);
    this.camTarget.lerp(shot.target, k);
    this.camDist = instant ? shot.dist : damp(this.camDist, shot.dist * this.zoom, 4, dt);
    this.camLift = instant ? shot.lift : damp(this.camLift, shot.lift, 4, dt);
    const dir = new THREE.Vector3(-0.18, 0, 1).normalize();
    this.camera.position.copy(this.camTarget).addScaledVector(dir, this.camDist);
    this.camera.position.y += this.camLift;
    this.camera.lookAt(this.camTarget);
  }

  update(dt: number) {
    if (!this.dragging) {
      this.yaw += this.yawVel * dt;
      this.yawVel *= Math.pow(0.03, dt);
      this.idleT += dt;
      // settle back to the three-quarter pose after a while
      if (this.idleT > 4) this.yaw = dampAngle(this.yaw, -0.38, 1.2, dt);
    }
    this.model.root.rotation.y = this.yaw;
    this.model.update(dt, 0);
    if (document.activeElement?.tagName !== 'INPUT' && this.panel && !this.panel.matches(':hover') && this.shot !== 'full' && this.tab !== 'saber') {
      // drift back to the full-body shot once the cursor leaves the panel
      this.shot = 'full';
    }
    this.updateCamera(dt);
  }

  exit() {
    this.els.forEach((e) => e.remove());
    this.camera.clearViewOffset();
    const cv = this.ctx.renderer.renderer.domElement;
    cv.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    cv.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.moveInk);
  }
}
