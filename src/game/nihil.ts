import * as THREE from 'three';
import { Humanoid, P } from './humanoid';
import { Duelist, Enemy, type EnemyModel, type Step } from './enemy';
import { adobeTex, pbr, skinTex } from '../core/textures';
import { markBloom } from '../core/renderer';
import { angleDiff, distXZ, pick, rand, yawTo } from '../core/math';
import { sfx } from '../core/audio';
import type { CombatWorld } from './world';

const _v = new THREE.Vector3();
const NIHIL_BOLT = 0xff3a6a;
const ARMOR = [0x8a3a2a, 0x3e6a6a, 0xb8ae98, 0x4a4a52, 0x6a5a3a, 0x7a2a3a, 0x9a7a3a];
const mismatched = () => [...ARMOR].sort(() => Math.random() - 0.5).slice(0, 3);

/** Lob a grenade on a ballistic arc so it lands near `target`. */
export function throwGrenade(w: CombatWorld, from: THREE.Vector3, target: THREE.Vector3, dmg: number, owner: Enemy) {
  const dx = target.x - from.x, dz = target.z - from.z;
  const d = Math.hypot(dx, dz);
  const T = THREE.MathUtils.clamp(d / 12, 0.55, 1.3);
  const ty = w.groundAt(target.x, target.z) - from.y;
  const vel = new THREE.Vector3(dx / T, ty / T + 0.5 * 16 * T, dz / T);
  w.spawnProjectile('grenade', from, vel, dmg, owner);
  sfx.grenadeThrow();
}

// =================================================================== Raiders
export type RaiderKind = 'striker' | 'reaver' | 'gasser';

export class NihilRaider extends Enemy {
  declare model: Humanoid;
  kind: RaiderKind;
  private cooldown = rand(0.6, 1.6);
  private shots = 0;
  private shotT = 0;
  private hitStep = 0;
  private aggro = false;

  constructor(scene: THREE.Scene, pos: THREE.Vector3, kind: RaiderKind) {
    const model = new Humanoid({
      robe: pick([0x3a3430, 0x2e3338, 0x4a3a30, 0x3a2e2e]), robeAccent: 0x241f1c, skin: 0x8a7060, hair: 'bald',
      helmet: 'nihil', armor: mismatched(), weapon: kind === 'striker' ? 'blaster' : kind === 'reaver' ? 'prod' : 'none',
      scale: rand(0.96, 1.05), bulk: kind === 'reaver' ? 1.14 : 1, goldTrim: false,
    });
    model.basePose = kind === 'striker' ? P.blaster : kind === 'reaver' ? P.prod : P.relaxed;
    super(scene, model, kind === 'reaver' ? 78 : kind === 'striker' ? 56 : 48, pos);
    this.kind = kind;
    this.name = kind === 'striker' ? 'Nihil Strike' : kind === 'reaver' ? 'Nihil Marauder' : 'Nihil Gas-runner';
    this.xp = kind === 'reaver' ? 36 : 32;
    this.radius = 0.45;
    this.height = 1.75;
    this.maxPoise = kind === 'reaver' ? 30 : 0;
    this.yaw = rand(0, Math.PI * 2);
  }

  protected onDamaged(w: CombatWorld, dmg: number) {
    this.aggro = true;
    if (this.kind === 'reaver') { super.onDamaged(w, dmg); return; }
    if (this.state === 'windup' && this.stateT > 0.3 && this.stateT < 0.7) return;
    this.stagger(w, 0.4);
  }

  protected think(dt: number, w: CombatWorld) {
    const pl = w.player;
    const { dx, dz, d } = this.toPlayer(w);
    if (!pl.alive) { this.brake(dt); this.releaseToken(); return; }
    if (!this.aggro && d < 26) this.aggro = true;
    this.cooldown -= dt;
    switch (this.state) {
      case 'idle':
        this.brake(dt);
        if (this.aggro) this.setState('chase');
        break;
      case 'stagger':
        this.brake(dt, 4);
        if (this.stateT > this.staggerTime) this.setState('chase');
        break;
      case 'chase': {
        this.faceToward(pl.pos.x, pl.pos.z, dt, 9);
        if (this.kind === 'reaver') {
          const want = this.holdsToken || w.attackTokens < 2;
          const ideal = want ? 1.6 : 4.2;
          if (d > ideal + 0.4) this.moveToward(dx, dz, want ? 5.2 : 3.6, dt);
          else if (d < ideal - 0.6) this.moveToward(-dx, -dz, 2.5, dt);
          else this.moveToward(-dz * this.strafeDir, dx * this.strafeDir, 2, dt);
          if (Math.random() < dt * 0.3) this.strafeDir *= -1;
          if (d < 2.3 && this.cooldown <= 0 && want) {
            this.holdsToken = true;
            this.hitStep = 0;
            this.setState('windup');
            this.model.play('jab', 0.85);
          }
        } else {
          const ideal = this.kind === 'striker' ? 11 : 12;
          if (d > ideal + 3) this.moveToward(dx, dz, 4, dt);
          else if (d < ideal - 4) this.moveToward(-dx, -dz, 3.8, dt);
          else this.moveToward(-dz * this.strafeDir, dx * this.strafeDir, 2.6, dt);
          if (Math.random() < dt * 0.4) this.strafeDir *= -1;
          if (this.cooldown <= 0 && d < 22) {
            if (this.kind === 'striker') this.setState('aim');
            else { this.setState('throw'); this.model.play('throw', 0.8); }
          }
        }
        break;
      }
      case 'windup': {
        // two-strike electro-axe combo
        this.brake(dt);
        const tip = this.model.weaponTip;
        this.faceToward(pl.pos.x, pl.pos.z, dt, this.stateT < 0.35 ? 10 : 2);
        if (tip) tip.scale.setScalar(1 + Math.sin(this.stateT * 40) * 0.3 + this.stateT * 0.6);
        const swinging = this.hitStep === 0 || this.hitStep === 2;
        const hitAt = this.hitStep < 2 ? 0.48 : 0.36;
        if (swinging && this.stateT > hitAt - 0.15 && this.stateT < hitAt) this.vel.addScaledVector(_v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), dt * 28);
        if (swinging && this.stateT >= hitAt) {
          this.hitStep++;
          sfx.swing(0.7);
          const r = this.strike(w, 2.1, 70, 11, { knock: 4 });
          if (r === 'hit' && tip) { tip.getWorldPosition(_v); w.fx.sparkBurst(_v, null, 12, 0x7ad8ff, 5); }
          if (this.state !== 'windup') break;
        }
        if (this.hitStep === 1 && this.stateT >= 0.7) { this.hitStep = 2; this.stateT = 0; this.model.play('slash2', 0.62); }
        else if (this.hitStep === 3 && this.stateT >= 0.62) {
          if (tip) tip.scale.setScalar(1);
          this.releaseToken();
          this.cooldown = rand(1.3, 2.4);
          this.setState('chase');
        }
        break;
      }
      case 'aim': {
        this.brake(dt);
        this.faceToward(pl.pos.x, pl.pos.z, dt, 10);
        const tip = this.model.weaponTip!;
        if (Math.random() < 0.6) { tip.getWorldPosition(_v); w.fx.glow.emit({ pos: _v, vel: new THREE.Vector3(), life: 0.12, size: 0.12 + this.stateT * 0.3, color: new THREE.Color(NIHIL_BOLT).multiplyScalar(2) }); }
        if (this.stateT >= 0.55) { this.setState('burst'); this.shots = 3; this.shotT = 0; }
        break;
      }
      case 'burst': {
        this.brake(dt);
        this.faceToward(pl.pos.x, pl.pos.z, dt, 6);
        this.shotT -= dt;
        if (this.shotT <= 0 && this.shots > 0) {
          this.shots--;
          this.shotT = 0.14;
          const tip = this.model.weaponTip!;
          tip.getWorldPosition(_v);
          const target = pl.pos.clone().setY(pl.pos.y + 1.1).addScaledVector(pl.vel, d / 24 * 0.5);
          target.x += rand(-0.5, 0.5); target.z += rand(-0.5, 0.5);
          w.spawnProjectile('bolt', _v, target.sub(_v).normalize().multiplyScalar(24), 9, this, NIHIL_BOLT);
          sfx.blaster();
          this.model.play('shoot', 0.2);
        }
        if (this.shots <= 0 && this.shotT <= 0) { this.cooldown = rand(1.8, 3.0); this.setState('chase'); }
        break;
      }
      case 'throw': {
        this.brake(dt);
        this.faceToward(pl.pos.x, pl.pos.z, dt, 9);
        if (this.stateT >= 0.42 && this.shots === 0) {
          this.shots = 1;
          this.model.j.wristR.getWorldPosition(_v);
          throwGrenade(w, _v.clone(), pl.pos.clone().addScaledVector(pl.vel, 0.6), 9, this);
        }
        if (this.stateT >= 0.8) { this.shots = 0; this.cooldown = rand(3.2, 4.6); this.setState('chase'); }
        break;
      }
    }
  }
}

// =================================================================== The Nameless (creature)
class BeastModel implements EnemyModel {
  root = new THREE.Group();
  readonly scale: number;
  saber = null;
  weaponTip = null;
  private body = new THREE.Group();
  private neck = new THREE.Group();
  private head = new THREE.Group();
  private jaw = new THREE.Group();
  private legs: { hip: THREE.Group; knee: THREE.Group; front: boolean; side: number }[] = [];
  private tendrils: THREE.Group[] = [];
  private tail: THREE.Group[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];
  private flashT = 0;
  private flashColor = new THREE.Color();
  private phase = 0;
  private action: { name: string; t: number; dur: number; hold: boolean } | null = null;
  private dead = false;

  constructor(scale = 1) {
    this.scale = scale;
    const skin = pbr(skinTex(), { color: 0x4c4656, roughness: 0.55, bump: 1.2 });
    const dark = pbr(skinTex(), { color: 0x2a2630, roughness: 0.7, bump: 1 });
    const bone = pbr(adobeTex(), { color: 0xcfc5b4, roughness: 0.6, bump: 0.6 });
    this.mats.push(skin, dark, bone);
    const maw = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xa86bff).multiplyScalar(1.4), fog: false });
    const m = (g: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, p: [number, number, number], r: [number, number, number] = [0, 0, 0], s: [number, number, number] = [1, 1, 1]) => {
      const o = new THREE.Mesh(g, mat); o.position.set(...p); o.rotation.set(...r); o.scale.set(...s); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
    };
    this.root.add(this.body);
    this.body.position.y = 1.45;
    // torso: hunched, ribbed
    m(new THREE.CapsuleGeometry(0.55, 1.6, 6, 16), skin, this.body, [0, 0, 0], [Math.PI / 2, 0, 0], [1, 1, 0.8]);
    m(new THREE.SphereGeometry(0.6, 16, 12), skin, this.body, [0, 0.15, 0.7], [0, 0, 0], [1.05, 0.9, 1]);
    for (let i = 0; i < 6; i++) m(new THREE.TorusGeometry(0.5, 0.045, 6, 16, Math.PI), dark, this.body, [0, -0.05, 0.6 - i * 0.28], [0, Math.PI / 2, Math.PI / 2], [1, 0.82, 1]);
    for (let i = 0; i < 9; i++) m(new THREE.ConeGeometry(0.06, 0.35 - Math.abs(i - 3) * 0.03, 6), bone, this.body, [0, 0.5 + Math.sin(i) * 0.02, 0.9 - i * 0.24], [-0.5, 0, 0]);
    // legs: long digitigrade limbs
    const legPos: [number, number, boolean][] = [[0.45, 0.7, true], [-0.45, 0.7, true], [0.42, -0.75, false], [-0.42, -0.75, false]];
    for (const [x, z, front] of legPos) {
      const hip = new THREE.Group(); hip.position.set(x, -0.1, z); this.body.add(hip);
      m(new THREE.CapsuleGeometry(0.13, 0.7, 4, 10), skin, hip, [0, -0.42, 0]);
      const knee = new THREE.Group(); knee.position.y = -0.85; hip.add(knee);
      m(new THREE.CapsuleGeometry(0.09, 0.55, 4, 8), dark, knee, [0, -0.32, 0]);
      for (let c = -1; c <= 1; c++) m(new THREE.ConeGeometry(0.035, 0.2, 6), bone, knee, [c * 0.06, -0.66, 0.1], [1.6, 0, 0]);
      this.legs.push({ hip, knee, front, side: Math.sign(x) });
    }
    // neck & eyeless head
    this.neck.position.set(0, 0.25, 1.15); this.body.add(this.neck);
    m(new THREE.CapsuleGeometry(0.22, 0.6, 4, 10), skin, this.neck, [0, 0.15, 0.3], [1.1, 0, 0]);
    this.head.position.set(0, 0.38, 0.72); this.neck.add(this.head);
    m(new THREE.SphereGeometry(0.32, 16, 12), skin, this.head, [0, 0.05, 0.1], [0, 0, 0], [0.8, 0.7, 1.5]);
    m(new THREE.ConeGeometry(0.18, 0.5, 10), bone, this.head, [0, 0.12, -0.3], [-2.0, 0, 0]);
    for (const sd of [1, -1]) m(new THREE.ConeGeometry(0.05, 0.35, 6), bone, this.head, [0.16 * sd, 0.18, -0.2], [-1.9, 0, 0.4 * sd]);
    this.jaw.position.set(0, -0.08, 0.15); this.head.add(this.jaw);
    m(new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), dark, this.jaw, [0, 0.02, 0.25], [0, 0, 0], [0.9, 0.6, 1.5]);
    const inner = m(new THREE.SphereGeometry(0.15, 12, 8), maw, this.head, [0, -0.05, 0.3], [0, 0, 0], [0.8, 0.5, 1.4]);
    inner.castShadow = false; markBloom(inner);
    for (let i = 0; i < 6; i++) {
      const tg = new THREE.Group();
      const a = (i / 5 - 0.5) * 1.4;
      tg.position.set(Math.sin(a) * 0.18, -0.05, 0.35 + Math.cos(a) * 0.05);
      this.jaw.add(tg);
      m(new THREE.CapsuleGeometry(0.025, 0.45, 4, 6), dark, tg, [0, -0.25, 0]);
      this.tendrils.push(tg);
    }
    // tail
    let parent: THREE.Object3D = this.body;
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.05 : 0, i === 0 ? -1.2 : -0.42);
      parent.add(seg);
      m(new THREE.CapsuleGeometry(0.16 - i * 0.025, 0.35, 4, 8), skin, seg, [0, 0, -0.2], [Math.PI / 2, 0, 0]);
      m(new THREE.ConeGeometry(0.035, 0.18, 6), bone, seg, [0, 0.14 - i * 0.02, -0.2], [-0.5, 0, 0]);
      this.tail.push(seg);
      parent = seg;
    }
    this.root.scale.setScalar(scale);
  }

  play(name: string, dur: number, _loop = false, hold = false) {
    this.action = { name, t: 0, dur, hold };
    if (name === 'death') this.dead = true;
  }
  flash(color: number | THREE.Color = 0xffffff, time = 0.09) { this.flashT = time; this.flashColor.set(color as any); }
  dispose() { this.root.parent?.remove(this.root); }

  update(dt: number, speed: number) {
    const now = performance.now() / 1000;
    this.phase += dt * (2 + speed * 1.6);
    const amp = Math.min(1, speed / 6);
    let crouch = 0, headPitch = Math.sin(now * 1.3) * 0.08, headYaw = Math.sin(now * 0.7) * 0.15, jawOpen = 0.08 + Math.sin(now * 2) * 0.04, roll = 0, collapse = 0, rear = 0;
    const a = this.action;
    if (a) {
      a.t += dt;
      const u = Math.min(1, a.t / a.dur);
      const bump = Math.sin(u * Math.PI);
      switch (a.name) {
        case 'crouch': crouch = Math.min(1, u * 2) * 0.45; headPitch = 0.25; jawOpen = 0.3; break;
        case 'pounce': crouch = u < 0.3 ? 0.45 * (1 - u / 0.3) : 0; rear = u < 0.6 ? Math.sin(u / 0.6 * Math.PI) * 0.35 : 0; jawOpen = 0.6; headPitch = -0.2; break;
        case 'swipe': headYaw = Math.sin(u * Math.PI * 2) * 0.9; headPitch = 0.3 * bump; jawOpen = 0.5 * bump + 0.1; rear = 0.12 * bump; break;
        case 'scream': headPitch = -0.7 * bump; jawOpen = 0.9 * Math.min(1, u * 3); rear = 0.25 * bump; break;
        case 'stagger': roll = Math.sin(u * Math.PI * 3) * 0.25 * (1 - u); crouch = 0.2 * bump; break;
        case 'death': collapse = u; jawOpen = 0.5; roll = u * 0.6; break;
      }
      if (u >= 1 && !a.hold) this.action = null;
    }
    if (this.dead && !a) collapse = 1;
    this.body.position.y = 1.45 - crouch - collapse * 1.0 + Math.abs(Math.sin(this.phase)) * 0.05 * amp;
    this.body.rotation.x = -rear;
    this.body.rotation.z = roll;
    for (const L of this.legs) {
      const off = (L.front ? 0 : Math.PI) + (L.side > 0 ? 0 : Math.PI / 2);
      const sw = Math.sin(this.phase + off) * 0.55 * amp;
      L.hip.rotation.x = -sw + crouch * (L.front ? 0.6 : -0.6) - collapse * (L.front ? 1.2 : -1.0) + (L.front ? rear * 0.8 : 0);
      L.knee.rotation.x = (L.front ? 0.35 : -0.45) + Math.max(0, Math.sin(this.phase + off + 1.2)) * 0.6 * amp * (L.front ? 1 : -1) + crouch * (L.front ? -1.0 : 1.0) + collapse * (L.front ? 1.5 : -1.2);
      L.hip.rotation.z = collapse * 0.5 * L.side;
    }
    this.neck.rotation.x = headPitch * 0.5 + collapse * 0.5;
    this.neck.rotation.y = headYaw * 0.5;
    this.head.rotation.x = headPitch;
    this.head.rotation.y = headYaw * 0.5;
    this.jaw.rotation.x = jawOpen * 0.9;
    this.tendrils.forEach((t, i) => { t.rotation.x = Math.sin(now * 3 + i) * 0.35 + jawOpen * 0.4; t.rotation.z = Math.sin(now * 2.3 + i * 1.7) * 0.25; });
    this.tail.forEach((t, i) => { t.rotation.y = Math.sin(now * 1.6 - i * 0.6) * 0.18 * (1 - collapse); t.rotation.x = -0.12 + collapse * 0.2; });
    if (this.flashT > 0) {
      this.flashT -= dt;
      const on = this.flashT > 0;
      for (const mt of this.mats) { mt.emissive.copy(on ? this.flashColor : new THREE.Color(0)); mt.emissiveIntensity = on ? 1.4 : 0; }
    }
  }
}

export class Nameless extends Enemy {
  declare model: BeastModel;
  intro = true;
  private cooldown = 1.5;
  private screamCd = 9;
  private swipes = 0;
  private hitDone = false;
  private leapFrom = new THREE.Vector3();
  private leapTo = new THREE.Vector3();
  private vulnerable = 0;

  constructor(scene: THREE.Scene, pos: THREE.Vector3) {
    super(scene, new BeastModel(1.05), 950, pos);
    this.isBoss = true;
    this.name = 'The Nameless';
    this.xp = 420;
    this.radius = 1.15;
    this.height = 2.0;
    this.shadowSize = 3.4;
    this.maxPoise = 130;
    this.suppressRadius = 13;
    this.state = 'idle';
  }

  takeDamage(dmg: number, dir: THREE.Vector3, knock: number, w: CombatWorld, crit: boolean) {
    super.takeDamage(this.vulnerable > 0 ? dmg * 1.5 : dmg, dir, knock * 0.3, w, crit);
  }

  forcePushed() { /* the Force slides off the Nameless */ }

  stagger(w: CombatWorld, t: number) {
    this.releaseToken();
    this.setState('stagger');
    this.staggerTime = t;
    this.model.play('stagger', Math.min(1.2, t));
    void w;
  }

  protected think(dt: number, w: CombatWorld) {
    const pl = w.player;
    const { dx, dz, d } = this.toPlayer(w);
    this.cooldown -= dt;
    this.screamCd -= dt;
    this.vulnerable -= dt;
    if (!pl.alive) { this.brake(dt); return; }
    // the creature's hunger: a slow violet haze around it
    if (Math.random() < 0.25) w.fx.aura(this.pos, 0x7a4ac0, 1, 1.4, 0.6);
    switch (this.state) {
      case 'idle':
        this.brake(dt);
        this.faceToward(pl.pos.x, pl.pos.z, dt, 3);
        if (!this.intro) this.setState('stalk');
        break;
      case 'stagger':
        this.brake(dt, 3);
        if (this.stateT > this.staggerTime) { this.setState('stalk'); this.cooldown = 0.6; }
        break;
      case 'stalk': {
        this.faceToward(pl.pos.x, pl.pos.z, dt, 5);
        const ideal = 5.5;
        if (d > ideal + 1.5) this.moveToward(dx, dz, 6.2, dt);
        else if (d < 3) this.moveToward(-dx, -dz, 3, dt);
        else this.moveToward(-dz * this.strafeDir, dx * this.strafeDir, 3.5, dt);
        if (Math.random() < dt * 0.3) this.strafeDir *= -1;
        if (this.cooldown <= 0) {
          if (this.screamCd <= 0 && d < 10) { this.setState('scream'); this.model.play('scream', 1.4); sfx.growl(); this.screamCd = rand(9, 13); }
          else if (d > 6 && d < 16) { this.setState('crouch'); this.model.play('crouch', 0.7); this.leapTo.copy(pl.pos); w.fx.telegraph(pl.pos.clone(), 3.0, 0.7 + 0.45, 0x9a4aff, () => {}); sfx.growl(); }
          else if (d < 4.5) { this.swipes = 0; this.hitDone = false; this.setState('swipe'); this.model.play('swipe', 0.8); }
          else this.cooldown = 0.3;
        }
        break;
      }
      case 'swipe': {
        this.faceToward(pl.pos.x, pl.pos.z, dt, this.stateT < 0.35 ? 8 : 2);
        if (this.stateT > 0.25 && this.stateT < 0.45) this.vel.addScaledVector(_v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), dt * 20);
        else this.brake(dt, 8);
        if (!this.hitDone && this.stateT >= 0.45) {
          this.hitDone = true;
          sfx.swing(1.3);
          this.strike(w, 3.6, 80, 13, { knock: 6 });
        }
        if (this.state !== 'swipe') break;
        if (this.stateT >= 0.8) {
          this.swipes++;
          if (this.swipes < 2 && d < 5) { this.stateT = 0; this.hitDone = false; this.model.play('swipe', 0.8); }
          else { this.setState('stalk'); this.cooldown = rand(0.8, 1.4); }
        }
        break;
      }
      case 'crouch':
        this.brake(dt, 10);
        this.faceToward(this.leapTo.x, this.leapTo.z, dt, 10);
        if (this.stateT >= 0.7) { this.leapFrom.copy(this.pos); this.setState('pounce'); this.model.play('pounce', 0.55); sfx.dash(); }
        break;
      case 'pounce': {
        const u = Math.min(1, this.stateT / 0.45);
        this.vel.set(0, 0, 0);
        if (u < 1) {
          this.airborne = true;
          this.pos.x = this.leapFrom.x + (this.leapTo.x - this.leapFrom.x) * u;
          this.pos.z = this.leapFrom.z + (this.leapTo.z - this.leapFrom.z) * u;
          this.pos.y = w.groundAt(this.pos.x, this.pos.z) + Math.sin(u * Math.PI) * 2.4;
        } else if (this.airborne) {
          this.airborne = false;
          sfx.slam();
          w.cam.shake(0.55);
          w.fx.ring(this.pos.clone().setY(this.pos.y + 0.1), 0x9a4aff, 0.5, 3.6, 0.5, 0.8);
          w.fx.sandPuff(this.pos, 34, 2.4, w.footColor ?? 0x666666);
          if (distXZ(pl.pos, this.pos) < 3.1) pl.receiveMelee(22, this.pos, w, { unblockable: true, knock: 11 });
          this.vulnerable = 1.6;
        }
        if (this.stateT > 0.55) { this.setState('recover'); this.model.play('stagger', 1.3); }
        break;
      }
      case 'recover':
        // exposed after a pounce: the window to punish
        this.brake(dt, 8);
        if (Math.random() < 0.4) w.fx.aura(this.pos, 0xffe0a0, 1, 1.2, 0.5);
        if (this.stateT > 1.4) { this.setState('stalk'); this.cooldown = rand(0.5, 1.0); }
        break;
      case 'scream': {
        this.brake(dt, 8);
        this.faceToward(pl.pos.x, pl.pos.z, dt, 3);
        if (this.stateT >= 0.55 && this.stateT - dt < 0.55) {
          sfx.screech();
          w.cam.shake(0.45);
          for (let i = 0; i < 3; i++) setTimeout(() => w.fx.ring(this.pos.clone().setY(this.pos.y + 1.4), 0xa86bff, 0.5, 10, 0.7, 0.6), i * 120);
          if (d < 9.5) pl.receiveMelee(6, this.pos, w, { unblockable: true, knock: 3, stun: 1.2 });
        }
        if (this.stateT > 1.4) { this.setState('stalk'); this.cooldown = 0.6; }
        break;
      }
    }
    void angleDiff;
  }
}

// =================================================================== Tempest Runner (mid-boss)
export class TempestRunner extends Duelist {
  onHalf: () => void = () => {};
  private called = false;

  constructor(scene: THREE.Scene, pos: THREE.Vector3) {
    const model = new Humanoid({
      robe: 0x3a2a26, robeAccent: 0x241a18, skin: 0x8a7060, hair: 'bald', helmet: 'nihil', armor: [0x8a2a2a, 0xb8ae98, 0x3e6a6a],
      weapon: 'prod', bulk: 1.3, scale: 1.12, goldTrim: false,
    });
    model.basePose = P.prod;
    super(scene, model, 760, pos);
    this.isBoss = true;
    this.name = 'Tempest Runner Dravva Kell';
    this.xp = 260;
    this.maxPoise = 110;
    this.blockChance = 0.22;
    this.moveSpeed = 5;
    this.radius = 0.55;
    this.height = 2;
    this.shadowSize = 1.4;
    this.yaw = Math.PI;
  }

  protected onDamaged(w: CombatWorld, dmg: number) {
    if (!this.called && this.hp < this.maxHp * 0.5) { this.called = true; this.onHalf(); }
    super.onDamaged(w, dmg);
  }

  protected chooseAttack(w: CombatWorld, d: number) {
    const r = Math.random();
    if (d > 7 && r < 0.45) {
      this.runSeq([{ clip: 'throw', dur: 0.9, hit: 0.5, dmg: 0, fn: (w) => {
        const hand = new THREE.Vector3(); this.model.j.wristR.getWorldPosition(hand);
        for (const off of [-2.5, 0, 2.5]) {
          const t = w.player.pos.clone().add(new THREE.Vector3(Math.cos(this.yaw) * off, 0, -Math.sin(this.yaw) * off));
          throwGrenade(w, hand.clone(), t, 10, this);
        }
      } }]);
    } else if (d > 5 && r < 0.8) {
      this.startLeap(w, 3.4);
    } else {
      this.runSeq(this.combo(3, 14, 0.95));
    }
  }

  protected thinkCustom(dt: number, w: CombatWorld) {
    if (this.state === 'leap') this.updateLeap(dt, w, 22, 3.6);
  }
}

// =================================================================== Marchion Ro, the Eye of the Nihil
export class MarchionRo extends Duelist {
  onPhase: (phase: number) => void = () => {};
  private blinkTo = new THREE.Vector3();
  private stormCd = 4;
  private auraT = 0;
  private auraCd = 6;

  constructor(scene: THREE.Scene, pos: THREE.Vector3) {
    const model = new Humanoid({
      robe: 0x1c1a1e, robeAccent: 0x3a0e14, skin: 0xb08a74, hair: 'bald', helmet: 'eye', cape: 0x4a0e14,
      weapon: 'prod', goldTrim: true, bulk: 1.1, scale: 1.08,
    });
    model.basePose = P.prod;
    super(scene, model, 1400, pos);
    this.isBoss = true;
    this.name = 'Marchion Ro';
    this.xp = 700;
    this.maxPoise = 150;
    this.blockChance = 0.3;
    this.moveSpeed = 5.2;
    this.radius = 0.5;
    this.height = 1.95;
    this.shadowSize = 1.3;
    this.yaw = Math.PI;
  }

  get phaseIndex() { return this.phase; }

  protected onDamaged(w: CombatWorld, dmg: number) {
    const f = this.hp / this.maxHp;
    if (this.phase === 0 && f < 0.66) { this.transition(w, 1); return; }
    if (this.phase === 1 && f < 0.33) { this.transition(w, 2); return; }
    super.onDamaged(w, dmg);
  }

  private transition(w: CombatWorld, phase: number) {
    this.phase = phase;
    this.releaseToken();
    this.invulnerable = true;
    this.setState('transition');
    this.model.play('roar', 2.0);
    this.aggression = phase === 1 ? 1.25 : 1.5;
    this.moveSpeed = phase === 1 ? 5.6 : 6;
    this.onPhase(phase);
    sfx.roar();
    void w;
  }

  private pistol(w: CombatWorld, n: number, spread: number) {
    const hand = new THREE.Vector3();
    this.model.j.wristL.getWorldPosition(hand);
    const base = yawTo(w.player.pos.x - hand.x, w.player.pos.z - hand.z);
    for (let i = 0; i < n; i++) {
      const a = base + (i - (n - 1) / 2) * spread;
      const vel = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      vel.y = (w.player.pos.y + 1.1 - hand.y) / Math.max(4, distXZ(w.player.pos, hand));
      w.spawnProjectile('bolt', hand, vel.normalize().multiplyScalar(25), 11, this, NIHIL_BOLT);
    }
    sfx.blaster();
    w.fx.glow.emit({ pos: hand, vel: new THREE.Vector3(), life: 0.1, size: 0.5, color: new THREE.Color(NIHIL_BOLT).multiplyScalar(2) });
  }

  protected chooseAttack(w: CombatWorld, d: number) {
    const r = Math.random();
    const ph = this.phase;
    const pistolStep = (n: number): Step => ({ clip: 'cast', dur: 0.7, hit: 0.55, dmg: 0, fn: (w) => this.pistol(w, n, 0.16) });
    if (ph >= 1 && r < 0.3) { this.startBlink(w); return; }
    if (d > 6) {
      if (r < 0.55) this.runSeq(ph >= 1 ? [pistolStep(3), pistolStep(5)] : [pistolStep(3)]);
      else this.runSeq([{ clip: 'throw', dur: 0.85, hit: 0.5, dmg: 0, fn: (w) => {
        const hand = new THREE.Vector3(); this.model.j.wristR.getWorldPosition(hand);
        throwGrenade(w, hand, w.player.pos.clone().addScaledVector(w.player.vel, 0.5), 11, this);
      } }]);
    } else {
      this.runSeq(r < 0.25 ? [pistolStep(3), ...this.combo(2, 13)] : this.combo(ph >= 2 ? 4 : 3, 13, ph >= 1 ? 1.12 : 1));
    }
  }

  private startBlink(w: CombatWorld) {
    this.setState('blink');
    this.invulnerable = true;
    sfx.blink();
    w.fx.ring(this.pos.clone().setY(this.pos.y + 1), 0xff3a6a, 0.3, 2.2, 0.35, 0.8);
    w.fx.aura(this.pos, 0xff3a6a, 20, 0.6, 2);
    const a = rand(0, Math.PI * 2);
    this.blinkTo.set(w.player.pos.x + Math.sin(a) * 5, 0, w.player.pos.z + Math.cos(a) * 5);
    w.constrain(this.blinkTo, this.radius);
  }

  protected canBlock(): boolean {
    if (this.state === 'blink' || this.state === 'transition') return false;
    return super.canBlock();
  }

  protected thinkCustom(dt: number, w: CombatWorld, d: number) {
    const pl = w.player;
    // phase III: periodic Force-dampening pulses from the Eye's relic
    if (this.phase >= 2) {
      this.auraCd -= dt;
      if (this.auraCd <= 0 && this.auraT <= 0) { this.auraT = 4; this.auraCd = 7; sfx.growl(); w.hud.say('Marchion Ro', 'Feel that? The cold where your Force used to be.', 2.5, true); }
      if (this.auraT > 0) { this.auraT -= dt; this.suppressRadius = 9; if (Math.random() < 0.5) w.fx.aura(this.pos, 0x7a4ac0, 2, 1.0, 1); }
      else this.suppressRadius = 0;
      this.stormCd -= dt;
      if (this.stormCd <= 0) {
        this.stormCd = 9;
        for (let i = 0; i < 4; i++) {
          const p = pl.pos.clone().add(new THREE.Vector3(rand(-7, 7), 0, rand(-7, 7)));
          w.constrain(p, 1);
          p.y = w.groundAt(p.x, p.z);
          w.fx.telegraph(p, 3, 1.1, 0x9acc40, () => w.spawnGas(p, 3, 6, 10));
        }
      }
    }
    if (this.state === 'transition') {
      this.brake(dt, 6);
      w.fx.aura(this.pos, 0xff3a6a, 3, 0.7, 2);
      if (this.stateT > 0.6 && this.stateT - dt <= 0.6) {
        w.cam.shake(0.6);
        w.fx.ring(this.pos.clone().setY(this.pos.y + 1), 0xff3a6a, 0.5, 9, 0.8, 0.9);
        sfx.slam();
        if (d < 8) {
          const dir = new THREE.Vector3(pl.pos.x - this.pos.x, 0, pl.pos.z - this.pos.z).normalize();
          pl.knock.addScaledVector(dir, 15);
          pl.receiveMelee(6, this.pos, w, { unblockable: true, knock: 2 });
        }
      }
      if (this.stateT > 2.1) { this.invulnerable = false; this.setState('stalk'); this.cooldown = 0.4; this.poise = 0; }
      return;
    }
    if (this.state === 'blink') {
      this.vel.set(0, 0, 0);
      this.model.root.visible = this.stateT > 0.35;
      if (this.stateT >= 0.35 && this.stateT - dt < 0.35) {
        this.pos.copy(this.blinkTo);
        this.pos.y = w.groundAt(this.pos.x, this.pos.z);
        this.faceToward(pl.pos.x, pl.pos.z, 1, 100);
        sfx.blink();
        w.fx.ring(this.pos.clone().setY(this.pos.y + 1), 0xff3a6a, 2.2, 0.3, 0.35, 0.8);
        w.fx.aura(this.pos, 0xff3a6a, 20, 0.6, 2);
      }
      if (this.stateT >= 0.55) {
        this.model.root.visible = true;
        this.invulnerable = false;
        this.runSeq(this.combo(2, 13, 1.15));
      }
    }
  }

  die(w: CombatWorld) {
    this.suppressRadius = 0;
    this.model.root.visible = true;
    super.die(w);
  }
}
