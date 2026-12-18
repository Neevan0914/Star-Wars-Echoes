import * as THREE from 'three';
import type { Ctx, GameScene } from './types';
import { applyEnvironment, buildShip, setEngineGlow } from './env';
import { Effects } from '../game/vfx';
import { markBloom } from '../core/renderer';
import { basaltTex, glowTex, hullTex, metalTex, nebulaTex, patchTex, pbr, withRepeat } from '../core/textures';
import { sfx } from '../core/audio';
import { clamp, rand } from '../core/math';
import { saveProgress } from '../game/save';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const PLAYER_LASER = 0xffe08a;
const NIHIL_LASER = 0xff3a6a;

type CraftKind = 'fighter' | 'bomber' | 'turret' | 'core' | 'bomb';

/** Closest distance from segment ab to point c. */
function segDist(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  _v.subVectors(b, a);
  const l2 = _v.lengthSq();
  const t = l2 > 0 ? clamp(_w.subVectors(c, a).dot(_v) / l2, 0, 1) : 0;
  return _w.copy(a).addScaledVector(_v, t).distanceTo(c);
}

const fwdOf = (q: THREE.Quaternion, out = new THREE.Vector3()) => out.set(0, 0, 1).applyQuaternion(q);

// ------------------------------------------------------------------ models
function nihilFighter(): THREE.Group {
  const g = new THREE.Group();
  const patch = pbr(withRepeat(patchTex(), 1, 1), { color: 0xffffff, metalness: 0.5, roughness: 1, bump: 0.6 });
  const tints = [0x8a3a2a, 0x3e6a6a, 0xb8ae98, 0x4a4a52].sort(() => Math.random() - 0.5);
  const tint = (c: number) => pbr(metalTex(), { color: c, metalness: 0.6, roughness: 0.55 });
  const pod = new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 12), patch);
  pod.scale.set(1, 0.9, 1.7);
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10), new THREE.MeshStandardMaterial({ color: 0x1a1216, metalness: 0.9, roughness: 0.1 }));
  glass.position.set(0, 0.35, 1.25);
  g.add(pod, glass);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i / 3) * Math.PI * 2;
    const arm = new THREE.Group();
    arm.rotation.z = a;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.6 + i * 0.4, 1.8 - i * 0.2), tint(tints[i]));
    wing.position.y = 2.4;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.4, 6), patch);
    spike.position.set(0, 4.4 + i * 0.2, 0.6);
    spike.rotation.x = Math.PI / 2;
    arm.add(wing, spike);
    g.add(arm);
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 1.2, 10), patch);
    eng.position.set(Math.cos(a) * 0.7, Math.sin(a) * 0.7, -1.9);
    eng.rotation.x = Math.PI / 2;
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.28, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(NIHIL_LASER).multiplyScalar(2.4), fog: false }));
    glow.position.set(eng.position.x, eng.position.y, -2.52);
    glow.rotation.y = Math.PI;
    markBloom(glow);
    g.add(eng, glow);
  }
  return g;
}

function nihilBomber(): THREE.Group {
  const g = new THREE.Group();
  const patch = pbr(withRepeat(patchTex(), 1.5, 1), { color: 0xd8d0c0, metalness: 0.5, roughness: 1, bump: 0.6 });
  const rust = pbr(metalTex(), { color: 0x7a3a2a, metalness: 0.6, roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.6, 6, 6, 14), patch);
  body.rotation.x = Math.PI / 2;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11, 0.4, 3), rust);
  wing.position.z = -0.6;
  g.add(body, wing);
  for (const s of [-1, 1]) {
    const rack = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 3, 10), patch);
    rack.rotation.x = Math.PI / 2; rack.position.set(s * 3.2, -0.6, 0.2);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(NIHIL_LASER).multiplyScalar(2.2), fog: false }));
    glow.position.set(s * 1.1, 0, -4.7); glow.rotation.y = Math.PI;
    markBloom(glow);
    g.add(rack, glow);
  }
  return g;
}

function frigateModel(): { g: THREE.Group; spheres: [THREE.Vector3, number][] } {
  const g = new THREE.Group();
  const hull = pbr(withRepeat(hullTex(), 4, 2), { color: 0xffffff, metalness: 0.35, roughness: 1, bump: 0.5 });
  const dark = pbr(metalTex(), { color: 0x4a4e58, metalness: 0.7, roughness: 0.55 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(16, 10, 90), hull);
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0, 8, 26, 4, 1), hull);
  nose.rotation.x = Math.PI / 2; nose.rotation.y = Math.PI / 4; nose.position.z = 58; nose.scale.set(1.4, 1, 0.9);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(8, 7, 12), hull);
  bridge.position.set(0, 8, -22);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(16.3, 1.2, 70), pbr(metalTex(), { color: 0xc9a24f, metalness: 1, roughness: 0.45 }));
  stripe.position.y = 1;
  g.add(body, nose, bridge, stripe);
  for (const [x, y] of [[-5, -3], [5, -3], [-5, 3], [5, 3]]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 10, 16), dark);
    eng.rotation.x = Math.PI / 2; eng.position.set(x, y, -48);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(2.2, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6ad0ff).multiplyScalar(2.2), fog: false }));
    glow.position.set(x, y, -53.1); glow.rotation.y = Math.PI;
    markBloom(glow);
    g.add(eng, glow);
  }
  const spheres: [THREE.Vector3, number][] = [];
  for (let z = -45; z <= 60; z += 15) spheres.push([new THREE.Vector3(0, 0, z), 11]);
  return { g, spheres };
}

function stormshipModel(): { g: THREE.Group; spheres: [THREE.Vector3, number][]; turretMounts: THREE.Vector3[]; coreMount: THREE.Vector3; hangar: THREE.Vector3 } {
  const g = new THREE.Group();
  const patch = pbr(withRepeat(patchTex(), 6, 3), { color: 0xd0c8b8, metalness: 0.5, roughness: 1, bump: 0.8 });
  const rust = pbr(withRepeat(patchTex(), 3, 2), { color: 0x9a5a48, metalness: 0.5, roughness: 1, bump: 0.8 });
  const teal = pbr(withRepeat(patchTex(), 3, 2), { color: 0x5a8a8a, metalness: 0.5, roughness: 1, bump: 0.8 });
  const spine = new THREE.Mesh(new THREE.BoxGeometry(26, 20, 150), patch);
  g.add(spine);
  // Nihil trident: three forward prongs of mismatched plating
  for (const [x, y, m] of [[-16, 0, rust], [0, 6, patch], [16, 0, teal]] as const) {
    const prong = new THREE.Mesh(new THREE.BoxGeometry(7, 7, 70), m);
    prong.position.set(x, y, 100);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(5, 18, 4), m);
    tip.rotation.x = Math.PI / 2; tip.position.set(x, y, 144);
    g.add(prong, tip);
  }
  const mods: [number, number, number, number, number, number, THREE.Material][] = [[18, 8, -20, 14, 12, 40, rust], [-17, -6, 10, 12, 14, 34, teal], [0, 16, -40, 18, 10, 30, rust], [0, -16, 30, 16, 10, 40, teal]];
  for (const [x, y, z, w, h, d, m] of mods) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 12, 14), rust);
    eng.rotation.x = Math.PI / 2; eng.position.set(Math.cos(a) * 9, Math.sin(a) * 7, -80);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(3.8, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(NIHIL_LASER).multiplyScalar(2), fog: false }));
    glow.position.set(eng.position.x, eng.position.y, -86.2); glow.rotation.y = Math.PI;
    markBloom(glow);
    g.add(eng, glow);
  }
  const spheres: [THREE.Vector3, number][] = [];
  for (let z = -80; z <= 70; z += 14) spheres.push([new THREE.Vector3(0, 0, z), 13]);
  for (const x of [-16, 0, 16]) for (let z = 75; z <= 140; z += 16) spheres.push([new THREE.Vector3(x, 0, z), 6]);
  const turretMounts = [new THREE.Vector3(0, 13, 20), new THREE.Vector3(0, -13, -30), new THREE.Vector3(16, 0, 50), new THREE.Vector3(-16, 2, -50)];
  return { g, spheres, turretMounts, coreMount: new THREE.Vector3(0, -12, -5), hangar: new THREE.Vector3(0, -14, 60) };
}

// ------------------------------------------------------------------ entities
class Craft {
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  vel = new THREE.Vector3();
  alive = true;
  state = 'attack';
  stateT = 0;
  fireCd = rand(1, 2.5);
  burst = 0;
  burstT = 0;
  breakDir = new THREE.Vector3();
  flashT = 0;
  shielded = false;
  mats: THREE.MeshStandardMaterial[] = [];
  constructor(public kind: CraftKind, public obj: THREE.Object3D, public hp: number, public radius: number, public speed: number, public xp: number, public attached = false) {
    this.maxHp = hp;
    obj.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; if (m && m.isMeshStandardMaterial && !this.mats.includes(m)) this.mats.push(m); });
  }
  maxHp: number;
  get worldPos() { return this.attached ? this.obj.getWorldPosition(this.pos) : this.pos; }
  flash() { this.flashT = 0.08; }
  tickFlash(dt: number) {
    if (this.flashT <= 0) return;
    this.flashT -= dt;
    for (const m of this.mats) { m.emissive.set(this.flashT > 0 ? 0xffffff : 0x000000); m.emissiveIntensity = this.flashT > 0 ? 1.2 : 0; }
  }
}

interface Bolt { mesh: THREE.Mesh; pos: THREE.Vector3; prev: THREE.Vector3; vel: THREE.Vector3; life: number; dmg: number; friendly: boolean; alive: boolean }
interface Torp { mesh: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; target: Craft | null; life: number; alive: boolean }
interface BigShip { g: THREE.Group; spheres: [THREE.Vector3, number][]; hp: number; maxHp: number }
interface Flash { s: THREE.Sprite; t: number; dur: number; size: number }

export class SpaceScene implements GameScene {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 9000);
  wantsLock = true;
  private fx: Effects;
  private ship = buildShip();
  private pos = new THREE.Vector3(0, 0, 320);
  private quat = new THREE.Quaternion();
  private speed = 60;
  private throttle = 0.65;
  private hull = 100;
  private shield = 60;
  private energy = 100;
  private shieldDelay = 0;
  private rollT = 0;
  private rollDir = 1;
  private rollCd = 0;
  private gun = 0;
  private laserCd = 0;
  private torpCd = 0;
  private lockT = 0;
  private lockTarget: Craft | null = null;
  private lockedBeep = false;
  private aim = new THREE.Vector2();
  private crafts: Craft[] = [];
  private bolts: Bolt[] = [];
  private torps: Torp[] = [];
  private flashes: Flash[] = [];
  private repairs: { mesh: THREE.Object3D; pos: THREE.Vector3; alive: boolean }[] = [];
  private frigate: BigShip;
  private storm: (BigShip & { turrets: Craft[]; core: Craft; hangar: THREE.Vector3; launchCd: number }) | null = null;
  private asteroids: { pos: THREE.Vector3; r: number }[] = [];
  private dust!: THREE.LineSegments;
  private dustPts: THREE.Vector3[] = [];
  private wave = 0;
  private waveStartFrigate = 1500;
  private t = 0;
  private dead = false;
  private finished = false;
  private bumpCd = 0;
  private camPos = new THREE.Vector3();
  private camUp = new THREE.Vector3(0, 1, 0);
  private shake = 0;
  private timers: { t: number; fn: () => void }[] = [];
  private hudEl!: HTMLElement;
  private xhair!: HTMLElement;
  private aimEl!: HTMLElement;
  private leadEl!: HTMLElement;
  private lockRing!: HTMLElement;
  private speedEl!: HTMLElement;
  private warnEl!: HTMLElement;
  private brackets: HTMLElement[] = [];
  private edges: HTMLElement[] = [];
  private intro = 1.6;
  private exitStreaks!: THREE.LineSegments;
  private boundsWarn = false;

  constructor(private ctx: Ctx) {
    applyEnvironment(this.scene, ctx.renderer.renderer, 0.45);
    ctx.renderer.setBloom(0.9, 0.5);
    const s = this.scene;
    s.background = new THREE.Color(0x0b0d18);
    s.fog = new THREE.FogExp2(0x1a2236, 0.00022);
    this.fx = new Effects(s);
    // nebula sky, distant star
    const neb = new THREE.Mesh(new THREE.SphereGeometry(6000, 48, 24), new THREE.MeshBasicMaterial({ map: nebulaTex(), side: THREE.BackSide, fog: false, depthWrite: false }));
    neb.renderOrder = -10;
    s.add(neb);
    const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(0xfff0d0).multiplyScalar(2.5), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    star.position.set(-2600, 900, -3400); star.scale.setScalar(500);
    markBloom(star);
    s.add(star);
    const sun = new THREE.DirectionalLight(0xffe6c8, 2.6);
    sun.position.set(-2600, 900, -3400);
    s.add(sun, new THREE.HemisphereLight(0x7a8ac0, 0x2a2030, 0.7));
    // asteroid belt
    const rockG = new THREE.IcosahedronGeometry(1, 2);
    const rp = rockG.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) { _v.fromBufferAttribute(rp, i); _v.multiplyScalar(1 + Math.sin(_v.x * 5) * 0.12 + Math.cos(_v.y * 4 + _v.z * 3) * 0.12); rp.setXYZ(i, _v.x, _v.y, _v.z); }
    rockG.computeVertexNormals();
    const N = 170;
    const inst = new THREE.InstancedMesh(rockG, pbr(withRepeat(basaltTex(), 1, 1), { color: 0x8a8278, bump: 1.4 }), N);
    for (let i = 0; i < N; i++) {
      const a = rand(0, Math.PI * 2), r = rand(500, 1500);
      const p = new THREE.Vector3(Math.cos(a) * r, rand(-220, 220), Math.sin(a) * r - 300);
      const sc = Math.random() < 0.15 ? rand(18, 40) : rand(3, 14);
      _m.compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6))), new THREE.Vector3(sc, sc * rand(0.6, 1), sc));
      inst.setMatrixAt(i, _m);
      if (sc > 6) this.asteroids.push({ pos: p, r: sc * 1.05 });
    }
    s.add(inst);
    // space dust streaks around the camera for a sense of speed
    const DN = 500;
    const dpos = new Float32Array(DN * 6);
    for (let i = 0; i < DN; i++) this.dustPts.push(new THREE.Vector3(rand(-60, 60), rand(-40, 40), rand(-60, 60) + 320));
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3).setUsage(THREE.DynamicDrawUsage));
    this.dust = new THREE.LineSegments(dg, new THREE.LineBasicMaterial({ color: 0x9aa8c8, transparent: true, opacity: 0.35, depthWrite: false }));
    this.dust.frustumCulled = false;
    s.add(this.dust);
    // arrival streaks (dropping out of hyperspace)
    const ex = new Float32Array(400 * 6);
    for (let i = 0; i < 400; i++) {
      const a = rand(0, Math.PI * 2), r = rand(4, 40);
      ex.set([Math.cos(a) * r, Math.sin(a) * r, rand(-30, 0), Math.cos(a) * r, Math.sin(a) * r, rand(-30, 0) - 160], i * 6);
    }
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(ex, 3));
    this.exitStreaks = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: new THREE.Color(0xbfd8ff).multiplyScalar(2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    markBloom(this.exitStreaks);
    this.camera.add(this.exitStreaks);
    s.add(this.camera);

    // the player's starfighter and the medical frigate
    this.ship.getObjectByName('struts')!.visible = false;
    s.add(this.ship);
    this.quat.setFromEuler(new THREE.Euler(0, Math.PI, 0));
    const fr = frigateModel();
    fr.g.position.set(-60, -30, 80);
    fr.g.rotation.y = 0.35;
    s.add(fr.g);
    this.frigate = { g: fr.g, spheres: fr.spheres, hp: 1500, maxHp: 1500 };
    this.camPos.copy(this.pos).add(new THREE.Vector3(0, 4, 14));
  }

  // ------------------------------------------------------------------ setup
  enter() {
    const h = this.ctx.hud;
    h.show(true);
    h.showCombatUI(true);
    h.setName(this.ctx.look.name, this.ctx.stats.level);
    h.setBarLabels('Hull', 'Shields');
    h.configureAbilities([{ id: 'torp', key: 'RMB', icon: '◎', name: 'Torpedo' }, { id: 'boost', key: '⇧', icon: '»', name: 'Boost' }, { id: 'roll', key: '␣', icon: '↻', name: 'Roll' }]);
    h.setHelp(`<div class="h">STARFIGHTER</div>
      <kbd>Mouse</kbd> Steer &nbsp; <kbd>A</kbd>/<kbd>D</kbd> Roll<br>
      <kbd>W</kbd>/<kbd>S</kbd> Throttle &nbsp; <kbd>Shift</kbd> Boost<br>
      <kbd>LMB</kbd> Lasers &nbsp; <kbd>RMB</kbd> hold: lock · release: torpedo<br>
      <kbd>Space</kbd> Evasive roll &nbsp; <kbd>Tab</kbd> Cycle target<br>
      <kbd>H</kbd> Hide help &nbsp; <kbd>Esc</kbd> Pause`);
    saveProgress(this.ctx, 'space');
    this.hull = this.maxHull;
    this.buildHud();
    sfx.hyperspaceExit();
    h.chapter('Chapter II', 'Ambush on the Paths');
    this.after(2.2, () => h.say('Hesper\u2019s Light', 'Mayday, mayday! Nihil raiders came out of nowhere — they\u2019re tearing through the convoy!', 4.5));
    this.after(5.5, () => this.startWave(1));
  }

  private get maxHull() { return 100 + (this.ctx.stats.level - 1) * 10; }
  private get laserDmg() { return 9 * (1 + (this.ctx.stats.level - 1) * 0.1); }

  private after(t: number, fn: () => void) { this.timers.push({ t, fn }); }

  private buildHud() {
    const el = (cls: string) => { const e = document.createElement('div'); e.className = cls; return e; };
    this.hudEl = el('space-hud');
    this.xhair = el('xhair'); this.aimEl = el('aim'); this.leadEl = el('lead'); this.lockRing = el('lockring');
    this.speedEl = el('speed'); this.warnEl = el('warn');
    this.warnEl.textContent = 'Leaving the combat zone';
    this.hudEl.append(this.xhair, this.aimEl, this.leadEl, this.lockRing, this.speedEl, this.warnEl);
    for (let i = 0; i < 24; i++) { const b = el('tgt'); b.style.display = 'none'; this.hudEl.append(b); this.brackets.push(b); }
    for (let i = 0; i < 3; i++) { const e = el('edge'); e.style.display = 'none'; this.hudEl.append(e); this.edges.push(e); }
    this.ctx.hud.root.append(this.hudEl);
  }

  private spawnCraft(kind: 'fighter' | 'bomber', pos: THREE.Vector3) {
    const obj = kind === 'fighter' ? nihilFighter() : nihilBomber();
    const c = new Craft(kind, obj, kind === 'fighter' ? 40 : 110, kind === 'fighter' ? 5 : 8, kind === 'fighter' ? 92 : 52, kind === 'fighter' ? 18 : 34);
    c.pos.copy(pos);
    _m.lookAt(this.pos, pos, UP);
    c.quat.setFromRotationMatrix(_m);
    obj.position.copy(pos);
    this.scene.add(obj);
    this.crafts.push(c);
    this.fx.sparkBurst(pos, null, 14, 0xff8ab0, 8);
    return c;
  }

  private startWave(n: number) {
    this.wave = n;
    this.waveStartFrigate = this.frigate.hp;
    const h = this.ctx.hud;
    const ahead = (d: number, spread: number) => {
      const f = fwdOf(this.quat);
      return this.pos.clone().addScaledVector(f, d).add(new THREE.Vector3(rand(-spread, spread), rand(-spread * 0.5, spread * 0.5), rand(-spread, spread)));
    };
    if (n === 1) {
      for (let i = 0; i < 6; i++) this.spawnCraft('fighter', ahead(650 + i * 30, 160));
      sfx.pathJump();
      h.say('', 'Nihil Strikers tear out of a Path, right on top of the convoy.', 3.5);
    } else if (n === 2) {
      const fp = this.frigate.g.position;
      for (let i = 0; i < 4; i++) this.spawnCraft('bomber', fp.clone().add(new THREE.Vector3(500 + i * 40, rand(-80, 80), -700 + i * 60)));
      for (let i = 0; i < 3; i++) this.spawnCraft('fighter', fp.clone().add(new THREE.Vector3(450, rand(-60, 60), -620 + i * 40)));
      sfx.pathJump();
      h.toast('Bombers inbound', 'Protect the Hesper\u2019s Light', 2.6);
      h.showBoss('Hesper\u2019s Light', 'Republic medical frigate', 1);
      h.say('Hesper\u2019s Light', 'Bombers on our flank! We can\u2019t take many hits, Jedi!', 3.5);
    } else if (n === 3) {
      this.spawnStormship();
    }
    this.refreshObjective();
    sfx.checkpoint();
  }

  private spawnStormship() {
    const h = this.ctx.hud;
    const m = stormshipModel();
    m.g.position.set(380, 60, -900);
    m.g.lookAt(this.frigate.g.position);
    this.scene.add(m.g);
    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3a6a).multiplyScalar(1.2), fog: false });
    const coreObj = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.TorusGeometry(6, 1.5, 10, 24), pbr(withRepeat(patchTex(), 2, 1), { color: 0x6a6a72, metalness: 0.6, roughness: 1 }));
    const orb = new THREE.Mesh(new THREE.SphereGeometry(4.2, 20, 14), coreMat);
    markBloom(orb);
    coreObj.add(housing, orb);
    coreObj.position.copy(m.coreMount);
    m.g.add(coreObj);
    const core = new Craft('core', coreObj, 700, 7, 0, 220, true);
    core.shielded = true;
    const turrets: Craft[] = [];
    for (const mt of m.turretMounts) {
      const tg = new THREE.Group();
      const dome = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), pbr(metalTex(), { color: 0x7a3a2a, metalness: 0.6, roughness: 0.5 }));
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 7, 10), pbr(metalTex(), { color: 0x3a3a40, metalness: 0.7, roughness: 0.5 }));
      barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 1.6, 3.4);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb020).multiplyScalar(2), fog: false }));
      eye.position.set(0, 2.2, 1.5);
      markBloom(eye);
      tg.add(dome, barrel, eye);
      tg.position.copy(mt);
      if (mt.y < 0) tg.rotation.z = Math.PI;
      else if (Math.abs(mt.x) > 5) tg.rotation.z = -Math.sign(mt.x) * Math.PI / 2;
      m.g.add(tg);
      const t = new Craft('turret', tg, 220, 5, 0, 45, true);
      turrets.push(t);
      this.crafts.push(t);
    }
    this.crafts.push(core);
    this.storm = { g: m.g, spheres: m.spheres, hp: 1, maxHp: 1, turrets, core, hangar: m.hangar, launchCd: 6 };
    sfx.pathJump();
    this.addFlash(m.g.position, 400, 0.9);
    this.shake = Math.max(this.shake, 0.4);
    h.toast('Nihil Stormship', 'Destroy its shield turrets, then the reactor', 3);
    h.hideBoss();
    this.after(1.5, () => h.say('Hesper\u2019s Light', 'A Stormship just jumped in on a Path! Its turrets are shielding the reactor!', 4));
  }

  private refreshObjective() {
    const h = this.ctx.hud;
    const alive = (k: CraftKind) => this.crafts.filter((c) => c.alive && c.kind === k).length;
    if (this.wave === 1) h.setObjective(`Destroy the Nihil Strikers (${alive('fighter')} left)`, 'The Kur Nebula');
    if (this.wave === 2) h.setObjective(`Stop the bombers (${alive('bomber')} left)`, 'Protect the Hesper\u2019s Light');
    if (this.wave === 3 && this.storm) {
      const t = this.storm.turrets.filter((x) => x.alive).length;
      h.setObjective(t ? `Destroy the shield turrets (${4 - t}/4)` : 'Destroy the Stormship\u2019s reactor core', 'Nihil Stormship');
    }
  }

  // ------------------------------------------------------------------ combat helpers
  private fireBolt(from: THREE.Vector3, dir: THREE.Vector3, friendly: boolean, dmg: number, speed: number) {
    let b = this.bolts.find((x) => !x.alive);
    if (!b) {
      const g = new THREE.CapsuleGeometry(0.16, 5, 2, 6);
      g.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ fog: false }));
      markBloom(mesh);
      this.scene.add(mesh);
      b = { mesh, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, dmg: 0, friendly, alive: false };
      this.bolts.push(b);
    }
    (b.mesh.material as THREE.MeshBasicMaterial).color.set(friendly ? PLAYER_LASER : NIHIL_LASER).multiplyScalar(3);
    b.pos.copy(from); b.prev.copy(from);
    b.vel.copy(dir).normalize().multiplyScalar(speed);
    b.life = 1.8; b.dmg = dmg; b.friendly = friendly; b.alive = true;
    b.mesh.visible = true;
    b.mesh.position.copy(from);
    b.mesh.lookAt(_v.copy(from).add(b.vel));
  }

  private addFlash(pos: THREE.Vector3, size: number, dur: number, color = 0xffc890) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(color).multiplyScalar(2.5), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    s.position.copy(pos);
    markBloom(s);
    this.scene.add(s);
    this.flashes.push({ s, t: 0, dur, size });
  }

  private explode(pos: THREE.Vector3, scale = 1) {
    this.fx.sparkBurst(pos, null, Math.round(30 * scale), 0xffb060, 18 * scale);
    for (let i = 0; i < 14 * scale; i++) this.fx.glow.emit({ pos, vel: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(14 * scale), life: rand(0.4, 0.9), size: rand(1.5, 3.5) * scale, color: new THREE.Color(0xff8a3a).multiplyScalar(1.6), drag: 0.2 });
    for (let i = 0; i < 10 * scale; i++) this.fx.dust.emit({ pos, vel: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(6 * scale), life: rand(1.2, 2.2), size: rand(3, 6) * scale, color: new THREE.Color(0x3a3434), alpha: 0.55, drag: 0.3, grow: 1.5 });
    this.addFlash(pos, 30 * scale, 0.35 + 0.15 * scale);
    if (scale > 2) sfx.bigExplosion(); else sfx.explode();
    const d = pos.distanceTo(this.pos);
    if (d < 200) this.shake = Math.max(this.shake, (1 - d / 200) * 0.5 * Math.min(1.5, scale));
  }

  private damageCraft(c: Craft, dmg: number, at: THREE.Vector3) {
    if (!c.alive) return;
    if (c.shielded) {
      this.fx.sparkBurst(at, null, 6, 0xff6aa0, 6);
      if (Math.random() < 0.2) this.ctx.hud.damageNumber(at, this.camera, 'Shielded', 'info');
      return;
    }
    c.hp -= dmg;
    c.flash();
    this.fx.sparkBurst(at, null, 8, 0xffd080, 10);
    if (c.hp <= 0) this.killCraft(c);
  }

  private killCraft(c: Craft) {
    c.alive = false;
    const p = c.worldPos.clone();
    this.explode(p, c.kind === 'core' ? 4 : c.kind === 'bomber' ? 1.6 : c.kind === 'turret' ? 1.4 : c.kind === 'bomb' ? 0.6 : 1);
    if (c.kind !== 'turret' && c.kind !== 'core') c.obj.parent?.remove(c.obj);
    else c.obj.visible = false;
    if (this.lockTarget === c) { this.lockTarget = null; this.lockT = 0; }
    if (c.kind !== 'bomb') {
      this.ctx.stats.kills++;
      const gained = this.ctx.stats.addXp(c.xp);
      this.ctx.hud.damageNumber(p, this.camera, `+${c.xp} XP`, 'info');
      if (gained) {
        sfx.levelUp();
        this.ctx.hud.toast(`Level ${this.ctx.stats.level}`, 'Hull · Lasers strengthened', 2.4);
        this.hull = this.maxHull; this.shield = 60;
        this.ctx.hud.setName(this.ctx.look.name, this.ctx.stats.level);
      }
      if ((c.kind === 'fighter' || c.kind === 'bomber') && Math.random() < 0.3) this.spawnRepair(p);
    }
    if (c.kind === 'turret' && this.storm && this.storm.turrets.every((t) => !t.alive)) {
      this.storm.core.shielded = false;
      ((this.storm.core.obj.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(0xffe8c0).multiplyScalar(2.4);
      this.ctx.hud.toast('Shields down', 'Hit the reactor core', 2.4);
      this.ctx.hud.showBoss('Stormship Reactor', 'Nihil Stormship', 1);
    }
    if (c.kind === 'core') this.victory();
    this.refreshObjective();
  }

  private spawnRepair(p: THREE.Vector3) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3dff8a).multiplyScalar(2.2), fog: false })));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(0x3dff8a), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    halo.scale.setScalar(6);
    g.add(halo);
    markBloom(g);
    g.position.copy(p);
    this.scene.add(g);
    this.repairs.push({ mesh: g, pos: p.clone(), alive: true });
  }

  private hitPlayer(dmg: number) {
    if (this.dead || this.rollT > 0.05) return;
    this.shieldDelay = 2.6;
    if (this.shield > 0) {
      this.shield -= dmg;
      sfx.shieldHit();
      this.fx.ring(this.pos, 0x6ab8ff, 3, 6, 0.25, 0.5, fwdOf(this.quat), 0.08);
      if (this.shield < 0) { this.hull += this.shield; this.shield = 0; }
    } else {
      this.hull -= dmg;
      sfx.hullHit();
      this.ctx.hud.hurtFlash(dmg / 20);
      this.fx.sparkBurst(this.pos, null, 10, 0xffa060, 10);
    }
    this.shake = Math.max(this.shake, 0.25);
    if (this.hull <= 0) this.playerDown();
  }

  private playerDown() {
    if (this.dead) return;
    this.dead = true;
    this.hull = 0;
    this.ctx.stats.deaths++;
    this.explode(this.pos.clone(), 2);
    this.ship.visible = false;
    const h = this.ctx.hud;
    const o = h.overlay('death', `<h1>Starfighter lost</h1><p>You eject and are recovered by the convoy…</p><p style="opacity:.6;font-size:.85em">Restarting the engagement</p>`);
    this.after(2.8, async () => {
      await h.fadeTo(true);
      h.removeOverlay(o);
      this.restartWave();
      await new Promise((r) => setTimeout(r, 250));
      h.fadeTo(false);
    });
  }

  private frigateLost() {
    if (this.dead) return;
    this.explode(this.frigate.g.position.clone(), 5);
    this.dead = true;
    const h = this.ctx.hud;
    const o = h.overlay('death', `<h1>The Hesper\u2019s Light is lost</h1><p>Hundreds of wounded were aboard.</p><p style="opacity:.6;font-size:.85em">Restarting the engagement</p>`);
    this.after(2.8, async () => {
      await h.fadeTo(true);
      h.removeOverlay(o);
      this.restartWave();
      await new Promise((r) => setTimeout(r, 250));
      h.fadeTo(false);
    });
  }

  private restartWave() {
    for (const c of this.crafts) if (!c.attached) c.obj.parent?.remove(c.obj);
    this.crafts = [];
    if (this.storm) { this.scene.remove(this.storm.g); this.storm = null; }
    for (const b of this.bolts) { b.alive = false; b.mesh.visible = false; }
    for (const t of this.torps) { t.alive = false; t.mesh.parent?.remove(t.mesh); }
    this.torps = [];
    this.fx.clear();
    this.frigate.hp = Math.max(this.waveStartFrigate, this.frigate.maxHp * 0.6);
    this.frigate.g.visible = true;
    this.pos.set(0, 0, 320);
    this.quat.setFromEuler(new THREE.Euler(0, Math.PI, 0));
    this.camPos.copy(this.pos).add(new THREE.Vector3(0, 4, 14));
    this.hull = this.maxHull; this.shield = 60; this.energy = 100;
    this.ship.visible = true;
    this.dead = false;
    this.lockTarget = null; this.lockT = 0;
    this.ctx.hud.hideBoss();
    this.startWave(this.wave);
  }

  private victory() {
    if (this.finished || !this.storm) return;
    this.finished = true;
    const st = this.storm;
    const h = this.ctx.hud;
    h.hideBoss();
    for (let i = 0; i < 8; i++) this.after(0.3 + i * 0.35, () => { const p = st.g.localToWorld(new THREE.Vector3(rand(-14, 14), rand(-10, 10), rand(-80, 120))); this.explode(p, 2.2); });
    this.after(3.4, () => { this.explode(st.g.position.clone(), 7); this.addFlash(st.g.position, 900, 1.4, 0xfff0d8); st.g.visible = false; for (const c of this.crafts) if (c.alive) this.killCraft(c); });
    this.after(5.5, () => h.say('Hesper\u2019s Light', 'You did it! The Stormship is down. We owe you every life aboard.', 4));
    this.after(10, () => h.say('Master Kesh Varada', 'We pulled a nav-log from the wreck. Their Path leads to Ithera — and a Republic outpost that went dark.', 5));
    this.after(15.5, () => {
      this.ctx.input.exitLock();
      this.wantsLock = false;
      sfx.victory();
      const o = h.overlay('victory interactive', `
        <div style="color:var(--gold);letter-spacing:.5em;font-size:.8em;text-transform:uppercase">The Stormship is destroyed</div>
        <h1>Storm Over Kur</h1>
        <p>The convoy is safe. The Nihil Path is still warm — and it leads to Ithera.</p>
        <button class="btn">Continue to Chapter III</button>`);
      o.querySelector('button')!.addEventListener('click', () => {
        sfx.uiConfirm();
        h.removeOverlay(o);
        this.ctx.travel = { from: 'nebula', to: 'ithera', next: 'ithera', fromCaption: ['The Kur Nebula', 'Following the Nihil Path'], toCaption: ['Ithera', 'Mid Rim · Outpost Kaleth'] };
        this.ctx.goto('travel');
      });
    });
  }

  // ------------------------------------------------------------------ AI
  private updateCraft(c: Craft, dt: number) {
    c.stateT += dt;
    c.tickFlash(dt);
    if (c.kind === 'turret') {
      const wp = c.worldPos;
      const d = wp.distanceTo(this.pos);
      c.fireCd -= dt;
      if (d < 700 && !this.dead) {
        const barrel = c.obj.children[1];
        barrel.lookAt(this.pos);
        barrel.rotateX(Math.PI / 2);
        if (c.fireCd <= 0) {
          c.fireCd = rand(0.8, 1.4);
          const lead = this.pos.clone().addScaledVector(fwdOf(this.quat), this.speed * d / 240);
          for (let i = 0; i < 2; i++) this.fireBolt(wp, lead.clone().add(new THREE.Vector3(rand(-6, 6), rand(-6, 6), rand(-6, 6))).sub(wp), false, 7, 240);
          sfx.laser(true);
        }
      }
      return;
    }
    if (c.kind === 'core') { (c.obj.children[0] as THREE.Mesh).rotation.z += dt * 0.8; return; }
    const fp = this.frigate.g.position;
    // pick a target point
    let target: THREE.Vector3;
    let targetVel = new THREE.Vector3();
    if (c.kind === 'bomb') target = fp;
    else if (c.kind === 'bomber') target = fp;
    else { target = this.dead ? fp : this.pos; targetVel = this.dead ? targetVel : fwdOf(this.quat).multiplyScalar(this.speed); }
    const dist = c.pos.distanceTo(target);
    let desired: THREE.Vector3;
    if (c.state === 'break') {
      desired = c.breakDir.clone();
      if (c.stateT > 2.6) { c.state = 'attack'; c.stateT = 0; }
    } else {
      const lead = target.clone().addScaledVector(targetVel, dist / 260);
      desired = lead.sub(c.pos).normalize();
      if (c.kind === 'fighter' && dist < 70) {
        c.state = 'break'; c.stateT = 0;
        c.breakDir.set(rand(-1, 1), rand(-0.6, 0.6), rand(-1, 1)).normalize().add(fwdOf(c.quat)).normalize();
      }
      if (c.kind === 'bomber' && dist < 160) {
        c.state = 'break'; c.stateT = -1.5;
        c.breakDir.copy(fwdOf(c.quat)).add(new THREE.Vector3(rand(-0.5, 0.5), rand(-0.3, 0.3), rand(-0.5, 0.5))).normalize();
      }
    }
    // avoid big ships & each other
    const avoid = (center: THREE.Vector3, r: number) => {
      const d = c.pos.distanceTo(center);
      if (d < r) desired.addScaledVector(_v.subVectors(c.pos, center).normalize(), (1 - d / r) * 3);
    };
    avoid(fp, c.kind === 'bomb' ? 0 : 75);
    if (this.storm) avoid(this.storm.g.position, 120);
    for (const o of this.crafts) if (o !== c && o.alive && !o.attached && c.pos.distanceTo(o.pos) < 30) desired.addScaledVector(_v.subVectors(c.pos, o.pos).normalize(), 0.6);
    desired.normalize();
    _m.lookAt(c.pos.clone().add(desired), c.pos, UP);
    _q.setFromRotationMatrix(_m);
    const turn = c.kind === 'fighter' ? 1.5 : c.kind === 'bomb' ? 1.2 : 0.7;
    c.quat.rotateTowards(_q, turn * dt);
    const f = fwdOf(c.quat);
    c.vel.copy(f).multiplyScalar(c.speed);
    c.pos.addScaledVector(c.vel, dt);
    c.obj.position.copy(c.pos);
    c.obj.quaternion.copy(c.quat);
    if (c.kind === 'fighter') c.obj.rotateZ(Math.sin(this.t * 1.7 + c.maxHp) * 0.3);
    // engine trail
    if (Math.random() < 0.5) this.fx.glow.emit({ pos: c.pos.clone().addScaledVector(f, -3), vel: f.clone().multiplyScalar(-8), life: 0.35, size: c.kind === 'bomb' ? 2 : 1.3, color: new THREE.Color(NIHIL_LASER).multiplyScalar(1.2), grow: -0.5 });
    // weapons
    c.fireCd -= dt;
    if (c.kind === 'fighter' && !this.dead && c.state === 'attack') {
      const to = _v.subVectors(this.pos, c.pos);
      const d = to.length();
      if (d < 520 && f.angleTo(to) < 0.12 && c.fireCd <= 0) { c.burst = 3; c.burstT = 0; c.fireCd = rand(1.6, 2.6); }
    }
    if (c.burst > 0) {
      c.burstT -= dt;
      if (c.burstT <= 0) {
        c.burst--; c.burstT = 0.12;
        const to = this.pos.clone().addScaledVector(fwdOf(this.quat), this.speed * c.pos.distanceTo(this.pos) / 260).sub(c.pos).normalize();
        to.add(new THREE.Vector3(rand(-0.03, 0.03), rand(-0.03, 0.03), rand(-0.03, 0.03)));
        this.fireBolt(c.pos.clone().addScaledVector(f, 3), to, false, 6, 260);
        if (c.pos.distanceTo(this.pos) < 400) sfx.laser(true);
      }
    }
    if (c.kind === 'bomber' && c.fireCd <= 0 && dist < 260 && c.state === 'attack') {
      c.fireCd = rand(3.5, 5);
      const b = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3a3a).multiplyScalar(2.4), fog: false }));
      b.add(core); markBloom(b);
      const bomb = new Craft('bomb', b, 12, 3, 75, 0);
      bomb.pos.copy(c.pos).addScaledVector(f, 4);
      bomb.quat.copy(c.quat);
      this.scene.add(b);
      this.crafts.push(bomb);
      sfx.torpedo();
    }
    if (c.kind === 'bomb') {
      for (const [lp, r] of this.frigate.spheres) {
        if (c.pos.distanceTo(this.frigate.g.localToWorld(lp.clone())) < r + 2) {
          c.alive = false; c.obj.parent?.remove(c.obj);
          this.frigate.hp -= 120;
          this.explode(c.pos.clone(), 1.6);
          this.ctx.hud.say('Hesper\u2019s Light', this.frigate.hp > 600 ? 'We\u2019re hit! Shields failing!' : 'Hull breach on three decks! We can\u2019t take another!', 2.5);
          if (this.frigate.hp <= 0) this.frigateLost();
          break;
        }
      }
      if (c.stateT > 14) { c.alive = false; c.obj.parent?.remove(c.obj); }
    }
  }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    this.t += dt;
    const inp = this.ctx.input;
    const h = this.ctx.hud;
    if (inp.wasPressed('KeyH')) h.toggleHelp();
    for (const tm of this.timers) tm.t -= dt;
    const due = this.timers.filter((x) => x.t <= 0);
    this.timers = this.timers.filter((x) => x.t > 0);
    due.forEach((x) => x.fn());

    // arrival streaks collapse
    if (this.intro > 0) {
      this.intro -= dt;
      const k = Math.max(0, this.intro / 1.6);
      this.exitStreaks.scale.set(1, 1, k);
      (this.exitStreaks.material as THREE.LineBasicMaterial).opacity = k;
      this.exitStreaks.visible = k > 0.01;
    }

    // ---- flight controls
    const f = fwdOf(this.quat);
    if (!this.dead) {
      this.aim.x += inp.mouseDX * 0.0032;
      this.aim.y += inp.mouseDY * 0.0032;
      if (this.aim.length() > 1) this.aim.normalize();
      this.aim.multiplyScalar(Math.exp(-1.4 * dt));
      // leaving the arena: steer back toward the fight
      const out = this.pos.length() > 1500;
      if (out !== this.boundsWarn) { this.boundsWarn = out; this.warnEl.classList.toggle('show', out); if (out) sfx.alarm(); }
      let yawRate = -this.aim.x * 1.6, pitchRate = this.aim.y * 1.4;
      if (out) {
        _q.copy(this.quat).invert();
        const local = this.pos.clone().negate().normalize().applyQuaternion(_q);
        yawRate += local.x * 2; pitchRate += -local.y * 2;
      }
      let roll = (inp.isDown('KeyA') ? -2.4 : 0) + (inp.isDown('KeyD') ? 2.4 : 0) + this.aim.x * 1.1;
      this.rollCd -= dt;
      if (inp.wasPressed('Space') && this.rollCd <= 0) { this.rollT = 0.7; this.rollDir = this.aim.x >= 0 ? 1 : -1; this.rollCd = 2.4; sfx.dodge(); }
      if (this.rollT > 0) { this.rollT -= dt; roll += this.rollDir * 9; this.pos.addScaledVector(_v.set(-1, 0, 0).applyQuaternion(this.quat), this.rollDir * 22 * dt); }
      _q.setFromEuler(new THREE.Euler(pitchRate * dt, yawRate * dt, roll * dt, 'YXZ'));
      this.quat.multiply(_q).normalize();
      if (inp.isDown('KeyW')) this.throttle = Math.min(1, this.throttle + dt * 0.6);
      if (inp.isDown('KeyS')) this.throttle = Math.max(0.25, this.throttle - dt * 0.6);
      const boosting = (inp.isDown('ShiftLeft') || inp.isDown('ShiftRight')) && this.energy > 2;
      this.energy = clamp(this.energy + (boosting ? -32 : 18) * dt, 0, 100);
      const want = boosting ? 150 : 40 + this.throttle * 60;
      this.speed += (want - this.speed) * Math.min(1, dt * (boosting ? 3 : 1.6));
      setEngineGlow(this.ship, 0.6 + this.throttle * 0.6 + (boosting ? 1.2 : 0));
      sfx.setEngine(1, this.throttle, boosting ? 1 : 0);
      this.camera.fov += ((boosting ? 74 : 62) - this.camera.fov) * Math.min(1, dt * 3);
      this.camera.updateProjectionMatrix();
      this.pos.addScaledVector(fwdOf(this.quat, _w), this.speed * dt);
      // shields
      this.shieldDelay -= dt;
      if (this.shieldDelay <= 0) this.shield = Math.min(60, this.shield + 18 * dt);
      // lasers
      this.laserCd -= dt;
      if (inp.isDown('Mouse0') && this.laserCd <= 0) {
        this.laserCd = 0.11;
        this.gun = 1 - this.gun;
        const side = this.gun ? 2.2 : -2.2;
        const from = this.ship.localToWorld(new THREE.Vector3(side, -0.1, 2));
        let dir = fwdOf(this.quat);
        // aim assist: lead the target nearest the boresight
        const tgt = this.lockTarget?.alive ? this.lockTarget : this.bestTarget(0.1, 900);
        if (tgt) {
          const tp = tgt.worldPos.clone();
          const lead = tp.addScaledVector(tgt.vel, tp.distanceTo(from) / 420);
          const ld = lead.sub(from).normalize();
          if (ld.angleTo(dir) < 0.12) dir = ld;
        }
        this.fireBolt(from, dir, true, this.laserDmg, 420);
        sfx.laser();
      }
      // torpedo lock: hold RMB on a target, release to fire
      this.torpCd -= dt;
      if (inp.wasPressed('Tab')) { const list = this.crafts.filter((c) => c.alive && c.kind !== 'bomb' && !c.shielded); if (list.length) { const i = this.lockTarget ? list.indexOf(this.lockTarget) : -1; this.lockTarget = list[(i + 1) % list.length]; this.lockT = 0; } }
      if (inp.isDown('Mouse2') && this.torpCd <= 0) {
        const cand = this.lockTarget?.alive && fwdOf(this.quat).angleTo(this.lockTarget.worldPos.clone().sub(this.pos)) < 0.3 ? this.lockTarget : this.bestTarget(0.22, 1000);
        if (cand !== this.lockTarget) { this.lockTarget = cand; this.lockT = 0; this.lockedBeep = false; }
        if (cand) {
          const before = this.lockT;
          this.lockT = Math.min(0.8, this.lockT + dt);
          if (Math.floor(before * 8) !== Math.floor(this.lockT * 8) && this.lockT < 0.8) sfx.lockBeep(false);
          if (this.lockT >= 0.8 && !this.lockedBeep) { this.lockedBeep = true; sfx.lockBeep(true); }
        }
      } else if (inp.wasReleased('Mouse2')) {
        if (this.lockT >= 0.8 && this.lockTarget?.alive) this.fireTorpedo(this.lockTarget);
        this.lockT = 0; this.lockedBeep = false;
      }
    } else {
      sfx.setEngine(0, 0, 0);
    }
    this.ship.position.copy(this.pos);
    this.ship.quaternion.copy(this.quat);
    if (!this.dead) for (const sx of [2.1, -2.1]) this.fx.glow.emit({ pos: this.ship.localToWorld(new THREE.Vector3(sx, 0, -4.7)), vel: fwdOf(this.quat).multiplyScalar(-6), life: 0.22, size: 0.42, color: new THREE.Color(0x6ad0ff).multiplyScalar(0.8), alpha: 0.7, grow: -0.7 });

    // ---- collisions with big ships and asteroids
    this.bumpCd -= dt;
    if (!this.dead) {
      const bump = (center: THREE.Vector3, r: number) => {
        const d = this.pos.distanceTo(center);
        if (d < r + 3) {
          const n = _v.subVectors(this.pos, center).normalize().clone();
          this.pos.copy(center).addScaledVector(n, r + 3);
          // glance off: turn the nose away from the surface
          const f0 = fwdOf(this.quat);
          if (f0.dot(n) < 0.3) {
            const away = f0.clone().addScaledVector(n, -f0.dot(n) + 0.6).normalize();
            _m.lookAt(this.pos.clone().add(away), this.pos, new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat));
            this.quat.rotateTowards(_q.setFromRotationMatrix(_m), 0.5);
          }
          if (this.bumpCd <= 0) { this.bumpCd = 0.6; this.hitPlayer(14); this.fx.sparkBurst(this.pos, null, 20, 0xffd080, 12); }
        }
      };
      for (const [lp, r] of this.frigate.spheres) bump(this.frigate.g.localToWorld(lp.clone()), r);
      if (this.storm && this.storm.g.visible) for (const [lp, r] of this.storm.spheres) bump(this.storm.g.localToWorld(lp.clone()), r);
      for (const a of this.asteroids) if (Math.abs(a.pos.x - this.pos.x) < a.r + 5 && Math.abs(a.pos.z - this.pos.z) < a.r + 5) bump(a.pos, a.r);
    }

    // ---- crafts
    for (const c of this.crafts) if (c.alive) this.updateCraft(c, dt);
    this.crafts = this.crafts.filter((c) => c.alive || c.attached);
    if (this.storm && !this.finished) {
      // the Stormship launches more Strikers while it lives
      this.storm.launchCd -= dt;
      const fighters = this.crafts.filter((c) => c.alive && c.kind === 'fighter').length;
      if (this.storm.launchCd <= 0 && fighters < 4) {
        this.storm.launchCd = 12;
        for (let i = 0; i < 2; i++) this.spawnCraft('fighter', this.storm.g.localToWorld(this.storm.hangar.clone().add(new THREE.Vector3(i * 8 - 4, -6, 0))));
      }
    }
    // frigate point-defense
    if (!this.finished && Math.random() < dt * 2.2) {
      const fp = this.frigate.g.position;
      const tgt = this.crafts.find((c) => c.alive && !c.attached && c.pos.distanceTo(fp) < 420);
      if (tgt) {
        const from = this.frigate.g.localToWorld(new THREE.Vector3(rand(-6, 6), 6, rand(-30, 40)));
        this.fireBolt(from, tgt.pos.clone().addScaledVector(tgt.vel, 0.6).sub(from), true, 4, 300);
      }
    }

    // ---- wave flow
    if (!this.dead && !this.finished) {
      const alive = (k: CraftKind) => this.crafts.some((c) => c.alive && c.kind === k);
      if (this.wave === 1 && !alive('fighter') && this.crafts.length === 0) { this.wave = 1.5; h.toast('Wave cleared', 'Checkpoint', 1.8); this.after(2.5, () => this.startWave(2)); }
      if (this.wave === 2 && !alive('bomber') && !alive('bomb')) { this.wave = 2.5; h.hideBoss(); h.toast('Bombers destroyed', 'Checkpoint', 1.8); this.after(3, () => this.startWave(3)); }
      if (this.wave === 2) h.setBoss(this.frigate.hp / this.frigate.maxHp, 0);
    }

    // ---- bolts
    for (const b of this.bolts) {
      if (!b.alive) continue;
      b.prev.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);
      b.life -= dt;
      b.mesh.position.copy(b.pos);
      if (b.life <= 0) { b.alive = false; b.mesh.visible = false; continue; }
      if (b.friendly) {
        for (const c of this.crafts) {
          if (!c.alive) continue;
          const cp = c.worldPos;
          if (segDist(b.prev, b.pos, cp) < c.radius) { this.damageCraft(c, b.dmg, b.pos.clone()); b.alive = false; b.mesh.visible = false; break; }
        }
      } else if (!this.dead && segDist(b.prev, b.pos, this.pos) < 3.2) {
        this.hitPlayer(b.dmg);
        b.alive = false; b.mesh.visible = false;
      }
    }

    // ---- torpedoes
    for (const tp of this.torps) {
      if (!tp.alive) continue;
      tp.life -= dt;
      if (tp.target?.alive) {
        const want = tp.target.worldPos.clone().sub(tp.pos).normalize().multiplyScalar(210);
        tp.vel.lerp(want, Math.min(1, dt * 3)).setLength(210);
      }
      tp.pos.addScaledVector(tp.vel, dt);
      tp.mesh.position.copy(tp.pos);
      tp.mesh.lookAt(_v.copy(tp.pos).add(tp.vel));
      this.fx.glow.emit({ pos: tp.pos, vel: new THREE.Vector3(), life: 0.4, size: 1.4, color: new THREE.Color(0xffd080).multiplyScalar(1.3), grow: -0.5 });
      const tgt = tp.target;
      if (tgt?.alive && tp.pos.distanceTo(tgt.worldPos) < tgt.radius + 2) {
        this.damageCraft(tgt, tgt.shielded ? 0 : 150, tp.pos.clone());
        this.explode(tp.pos.clone(), 1.2);
        tp.alive = false; tp.mesh.parent?.remove(tp.mesh);
      } else if (tp.life <= 0) { tp.alive = false; tp.mesh.parent?.remove(tp.mesh); }
    }
    this.torps = this.torps.filter((t) => t.alive);

    // ---- repair pickups
    for (const r of this.repairs) {
      if (!r.alive) continue;
      r.mesh.rotation.y += dt * 2;
      if (r.pos.distanceTo(this.pos) < 9 && !this.dead) {
        r.alive = false; r.mesh.parent?.remove(r.mesh);
        this.hull = Math.min(this.maxHull, this.hull + 25); this.shield = 60;
        sfx.pickup();
        h.damageNumber(this.pos.clone(), this.camera, '+Repairs', 'info');
      }
    }

    // ---- flashes
    for (const fl of this.flashes) {
      fl.t += dt;
      const u = fl.t / fl.dur;
      fl.s.scale.setScalar(fl.size * (0.6 + u * 0.8));
      fl.s.material.opacity = Math.max(0, 1 - u);
      if (u >= 1) fl.s.parent?.remove(fl.s);
    }
    this.flashes = this.flashes.filter((x) => x.t < x.dur);

    this.updateCamera(dt);
    this.updateDust();
    this.fx.update(dt, this.camera, this.ctx.renderer.renderer.domElement.height);
    this.updateHud();
  }

  private bestTarget(cone: number, range: number): Craft | null {
    const f = fwdOf(this.quat);
    let best: Craft | null = null, bs = Infinity;
    for (const c of this.crafts) {
      if (!c.alive || c.kind === 'bomb' && cone > 0.15) continue;
      const to = c.worldPos.clone().sub(this.pos);
      const d = to.length();
      if (d > range) continue;
      const a = f.angleTo(to);
      if (a > cone) continue;
      const score = a * 600 + d * 0.3 + (c.shielded ? 400 : 0);
      if (score < bs) { bs = score; best = c; }
    }
    return best;
  }

  private fireTorpedo(target: Craft) {
    this.torpCd = 3.2;
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.6, 4, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd080).multiplyScalar(2.5), fog: false }));
    body.rotation.x = Math.PI / 2;
    g.add(body);
    markBloom(g);
    const from = this.ship.localToWorld(new THREE.Vector3(0, -1.2, 3));
    g.position.copy(from);
    this.scene.add(g);
    this.torps.push({ mesh: g, pos: from.clone(), vel: fwdOf(this.quat).multiplyScalar(140), target, life: 6, alive: true });
    sfx.torpedo();
  }

  private updateCamera(dt: number) {
    const f = fwdOf(this.quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat);
    const desired = this.pos.clone().addScaledVector(f, -13).addScaledVector(up, 3.6);
    this.camPos.lerp(desired, 1 - Math.exp(-9 * dt));
    this.camUp.lerp(up, 1 - Math.exp(-5 * dt)).normalize();
    // keep the chase camera outside capital-ship hulls
    const keepOut = (g: THREE.Group, spheres: [THREE.Vector3, number][]) => {
      for (const [lp, r] of spheres) {
        const c = g.localToWorld(lp.clone());
        const d = this.camPos.distanceTo(c);
        if (d < r + 2) this.camPos.copy(c).addScaledVector(_w.subVectors(this.camPos, c).normalize(), r + 2);
      }
    };
    keepOut(this.frigate.g, this.frigate.spheres);
    if (this.storm && this.storm.g.visible) keepOut(this.storm.g, this.storm.spheres);
    this.camera.position.copy(this.camPos);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(_v.copy(this.pos).addScaledVector(f, 40).addScaledVector(up, 1.5));
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const s = this.shake * this.shake;
    if (s > 0.0001) { this.camera.rotation.x += Math.sin(this.t * 41) * 0.025 * s; this.camera.rotation.y += Math.sin(this.t * 53 + 2) * 0.025 * s; }
  }

  /** World-fixed dust motes wrapped into a box around the camera; drawn as short streaks along our velocity. */
  private updateDust() {
    const attr = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    const c = this.camera.position;
    const v = fwdOf(this.quat).multiplyScalar(this.speed * 0.03);
    const wrap = (x: number, h: number) => ((x + h) % (2 * h) + 2 * h) % (2 * h) - h;
    for (let i = 0; i < this.dustPts.length; i++) {
      const p = this.dustPts[i];
      p.set(c.x + wrap(p.x - c.x, 60), c.y + wrap(p.y - c.y, 40), c.z + wrap(p.z - c.z, 60));
      attr.setXYZ(i * 2, p.x, p.y, p.z);
      attr.setXYZ(i * 2 + 1, p.x - v.x, p.y - v.y, p.z - v.z);
    }
    attr.needsUpdate = true;
  }

  private project(p: THREE.Vector3) {
    const v = p.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, behind: v.z > 1, on: v.z <= 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1, nx: v.x, ny: v.y };
  }

  private updateHud() {
    const h = this.ctx.hud;
    const st = this.ctx.stats;
    h.setBars(this.hull, this.maxHull, this.shield, 60, st.xp, st.xpToNext);
    h.setAbility('torp', Math.max(0, this.torpCd) / 3.2, true);
    h.setAbility('boost', 1 - this.energy / 100, this.energy > 5);
    h.setAbility('roll', Math.max(0, this.rollCd) / 2.4, true);
    const f = fwdOf(this.quat);
    const bore = this.project(this.pos.clone().addScaledVector(f, 300));
    this.xhair.style.left = bore.x + 'px'; this.xhair.style.top = bore.y + 'px';
    this.aimEl.style.left = bore.x + this.aim.x * 120 + 'px'; this.aimEl.style.top = bore.y + this.aim.y * 120 + 'px';
    this.speedEl.textContent = `${Math.round(this.speed * 3.6)} kph · throttle ${Math.round(this.throttle * 100)}%${this.energy < 99 ? ` · boost ${Math.round(this.energy)}` : ''}`;
    // brackets
    let bi = 0;
    const objectives: { p: THREE.Vector3; cls: string }[] = [];
    const place = (p: THREE.Vector3, cls: string) => {
      const s = this.project(p);
      if (!s.on || bi >= this.brackets.length) return false;
      const b = this.brackets[bi++];
      b.style.display = 'block';
      b.className = 'tgt ' + cls;
      b.style.left = s.x + 'px'; b.style.top = s.y + 'px';
      return true;
    };
    for (const c of this.crafts) {
      if (!c.alive) continue;
      const p = c.worldPos;
      const cls = c === this.lockTarget ? 'locked' : c.kind === 'turret' || (c.kind === 'core' && !c.shielded) ? 'obj' : '';
      if (c.kind === 'core' && c.shielded) continue;
      if (!place(p, cls) && (c.kind === 'turret' || c.kind === 'core' || c.kind === 'bomber')) objectives.push({ p, cls: 'obj' });
      else if (!this.project(p).on && c.kind === 'fighter') objectives.push({ p, cls: '' });
    }
    if (!place(this.frigate.g.position, 'ally')) objectives.unshift({ p: this.frigate.g.position, cls: 'ally' });
    for (; bi < this.brackets.length; bi++) this.brackets[bi].style.display = 'none';
    // edge arrows for off-screen things (ally first, then nearest objectives)
    objectives.sort((a, b) => (a.cls === 'ally' ? -1 : 0) - (b.cls === 'ally' ? -1 : 0) || a.p.distanceTo(this.pos) - b.p.distanceTo(this.pos));
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const o = objectives[i];
      if (!o) { e.style.display = 'none'; continue; }
      const s = this.project(o.p);
      let nx = s.nx, ny = s.ny;
      if (s.behind) { nx = -nx; ny = -ny; }
      const ang = Math.atan2(ny, nx);
      const r = 0.82;
      const x = (Math.cos(ang) * r * 0.5 + 0.5) * innerWidth, y = (-Math.sin(ang) * r * 0.5 + 0.5) * innerHeight;
      e.style.display = 'block';
      e.className = 'edge ' + o.cls;
      e.style.left = x + 'px'; e.style.top = y + 'px';
      e.style.transform = `rotate(${-ang + Math.PI / 2}rad)`;
    }
    // lead pip + lock ring
    const lt = this.lockTarget?.alive ? this.lockTarget : this.bestTarget(0.35, 900);
    if (lt) {
      const tp = lt.worldPos.clone();
      const lead = this.project(tp.addScaledVector(lt.vel, tp.distanceTo(this.pos) / 420));
      this.leadEl.style.display = lead.on ? 'block' : 'none';
      this.leadEl.style.left = lead.x + 'px'; this.leadEl.style.top = lead.y + 'px';
    } else this.leadEl.style.display = 'none';
    if (this.lockTarget?.alive && this.lockT > 0) {
      const s = this.project(this.lockTarget.worldPos);
      this.lockRing.style.opacity = s.on ? '1' : '0';
      this.lockRing.style.left = s.x + 'px'; this.lockRing.style.top = s.y + 'px';
      this.lockRing.style.transform = `rotate(${this.lockT / 0.8 * 360}deg) scale(${1.6 - this.lockT / 0.8 * 0.6})`;
      this.lockRing.style.borderColor = this.lockT >= 0.8 ? '#ffd36a' : '';
    } else this.lockRing.style.opacity = '0';
  }

  exit() {
    this.hudEl?.remove();
    sfx.setEngine(0, 0, 0);
    const h = this.ctx.hud;
    h.defaultAbilities();
    h.setHelp(null);
    h.setBarLabels('', '');
    h.hideBoss();
  }
}
