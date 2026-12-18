import * as THREE from 'three';
import { Humanoid, P } from './humanoid';
import { SaberTrail } from './saber';
import { BlobShadow } from './vfx';
import { angleDiff, dampAngle, distXZ, pick, rand, yawTo } from '../core/math';
import { sfx } from '../core/audio';
import { SITH_RED } from './config';
import type { CombatWorld, Projectile } from './world';
import type { Lightsaber } from './saber';

/** What the enemy base class needs from a model: humanoids and creatures both provide it. */
export interface EnemyModel {
  root: THREE.Group;
  readonly scale: number;
  saber: Lightsaber | null;
  weaponTip: THREE.Object3D | null;
  update(dt: number, speed: number, runSpeed?: number): void;
  play(name: string, dur: number, loop?: boolean, hold?: boolean): void;
  flash(color?: number | THREE.Color, time?: number): void;
  dispose(): void;
}

const _v = new THREE.Vector3();
const _b = new THREE.Vector3();
const _t = new THREE.Vector3();

export abstract class Enemy {
  model: EnemyModel;
  /** Within this radius the player's Force is suppressed (Nameless). */
  suppressRadius = 0;
  pos = new THREE.Vector3();
  yaw = 0;
  vel = new THREE.Vector3();
  knock = new THREE.Vector3();
  hp: number;
  maxHp: number;
  radius = 0.45;
  alive = true;
  removed = false;
  isBoss = false;
  name = 'Enemy';
  xp = 20;
  state = 'idle';
  stateT = 0;
  holdsToken = false;
  shadow: BlobShadow;
  trail: SaberTrail | null = null;
  poise = 0;
  maxPoise = 1e9;
  speed = 0;
  deadT = 0;
  invulnerable = false;
  shadowSize = 1.1;
  height = 1.7;
  protected strafeDir = Math.random() < 0.5 ? 1 : -1;
  protected scene: THREE.Scene;

  constructor(scene: THREE.Scene, model: EnemyModel, hp: number, pos: THREE.Vector3) {
    this.scene = scene;
    this.model = model;
    this.hp = this.maxHp = hp;
    this.pos.copy(pos);
    scene.add(model.root);
    this.shadow = new BlobShadow(scene, 1.1);
    model.root.position.copy(pos);
  }

  protected setState(s: string) { this.state = s; this.stateT = 0; }

  protected toPlayer(w: CombatWorld) {
    const p = w.player.pos;
    return { dx: p.x - this.pos.x, dz: p.z - this.pos.z, d: distXZ(p, this.pos) };
  }

  protected faceToward(x: number, z: number, dt: number, rate = 8) {
    this.yaw = dampAngle(this.yaw, yawTo(x - this.pos.x, z - this.pos.z), rate, dt);
  }

  private detourT = 0;
  private detour = new THREE.Vector2();
  private stuckT = 0;
  private lastPos = new THREE.Vector3();
  private wantSpeed = 0;

  protected moveToward(dirX: number, dirZ: number, speed: number, dt: number) {
    if (this.world0) [dirX, dirZ] = this.world0.steer(this.pos, dirX, dirZ);
    if (this.detourT > 0) { dirX = this.detour.x; dirZ = this.detour.y; }
    this.wantSpeed = speed;
    const l = Math.hypot(dirX, dirZ) || 1;
    this.vel.x += ((dirX / l) * speed - this.vel.x) * Math.min(1, dt * 8);
    this.vel.z += ((dirZ / l) * speed - this.vel.z) * Math.min(1, dt * 8);
  }
  protected brake(dt: number, k = 8) {
    this.vel.x -= this.vel.x * Math.min(1, dt * k);
    this.vel.z -= this.vel.z * Math.min(1, dt * k);
  }

  protected inArc(w: CombatWorld, range: number, arcDeg: number) {
    const { dx, dz, d } = this.toPlayer(w);
    if (d > range + w.player.radius) return false;
    return Math.abs(angleDiff(this.yaw, yawTo(dx, dz))) < THREE.MathUtils.degToRad(arcDeg) || d < 1;
  }

  /** Melee strike against the player; handles parry → stagger. */
  protected strike(w: CombatWorld, range: number, arc: number, dmg: number, opts: { unblockable?: boolean; knock?: number } = {}) {
    if (!this.inArc(w, range, arc)) return 'miss';
    const r = w.player.receiveMelee(dmg, this.pos, w, opts);
    if (r === 'parried') this.onParried(w);
    return r;
  }

  protected onParried(w: CombatWorld) {
    this.stagger(w, this.isBoss ? 1.1 : 1.3);
    this.poise += this.maxPoise * 0.35;
  }

  stagger(w: CombatWorld, t: number) {
    this.releaseToken();
    this.setState('stagger');
    this.staggerTime = t;
    this.model.play('stagger', Math.min(0.7, t));
    void w;
  }
  protected staggerTime = 0.4;

  protected releaseToken() { this.holdsToken = false; }

  protected canBlock(): boolean { return false; }

  receiveSaber(dmg: number, dir: THREE.Vector3, heavy: boolean, w: CombatWorld, crit: boolean): 'hit' | 'blocked' {
    if (!this.alive) return 'blocked';
    if (this.invulnerable || this.canBlock()) {
      this.onBlocked(w, dir);
      return 'blocked';
    }
    this.takeDamage(dmg, dir, heavy ? 5 : 2.2, w, crit);
    return 'hit';
  }

  protected onBlocked(w: CombatWorld, dir: THREE.Vector3) {
    sfx.clash();
    const c = _v.copy(this.pos).setY(this.pos.y + 1.3 * this.model.scale).addScaledVector(dir, -0.5);
    w.fx.sparkBurst(c, dir.clone().multiplyScalar(-1), 22, 0xffe0a0, 7);
    w.hud.damageNumber(c.clone().setY(c.y + 0.5), w.cam.camera, this.invulnerable ? 'Immune' : 'Blocked', 'info');
    w.cam.shake(0.12);
    w.hitstop(0.05);
    this.knock.addScaledVector(dir, 1.5);
    w.player.knock.addScaledVector(dir, -2.5);
  }

  takeDamage(dmg: number, dir: THREE.Vector3, knock: number, w: CombatWorld, crit: boolean) {
    if (!this.alive || this.invulnerable) return;
    this.hp -= dmg;
    this.poise += dmg;
    this.model.flash(0xffffff, 0.09);
    sfx.hit();
    const hp = _v.copy(this.pos).setY(this.pos.y + this.height * 0.62);
    w.fx.hitBurst(hp, dir, this.isBoss ? 0xff5a3a : 0xffb060);
    w.fx.directionalSand(_v.copy(this.pos).setY(this.pos.y + 0.1), dir, 5, w.footColor ?? 0x888888);
    w.hud.damageNumber(_b.copy(this.pos).setY(this.pos.y + this.height + 0.2), w.cam.camera, String(Math.round(dmg)), crit ? 'crit' : 'normal');
    this.knock.addScaledVector(dir, knock * (this.isBoss ? 0.35 : 1));
    if (this.hp <= 0) { this.die(w); return; }
    this.onDamaged(w, dmg);
  }

  protected onDamaged(w: CombatWorld, _dmg: number) {
    if (this.poise >= this.maxPoise) { this.poise = 0; this.stagger(w, this.isBoss ? 1.2 : 0.45); }
  }

  forcePushed(dir: THREE.Vector3, power: number, w: CombatWorld) {
    if (!this.alive) return;
    const resist = this.isBoss ? 0.25 : 1;
    this.knock.addScaledVector(dir, power * resist);
    this.knock.y = 0;
    this.takeDamage(5, dir, 0, w, false);
    if (!this.alive) return;
    if (!this.isBoss) this.stagger(w, 1.1);
    else if (this.state !== 'transition') this.poise += this.maxPoise * 0.25;
    w.fx.directionalSand(this.pos, dir, 12, w.footColor ?? 0x888888);
  }

  die(w: CombatWorld) {
    this.alive = false;
    this.hp = 0;
    this.releaseToken();
    this.setState('dead');
    this.model.play('death', this.isBoss ? 1.6 : 0.9, false, true);
    this.model.saber?.setOn(false);
    w.stats.kills++;
    w.onEnemyKilled(this);
    const drops = this.isBoss ? 4 : Math.random() < 0.55 ? 1 : 0;
    for (let i = 0; i < drops; i++) w.spawnPickup(Math.random() < 0.5 ? 'health' : 'force', this.pos);
  }

  protected world0: CombatWorld | null = null;

  update(dt: number, w: CombatWorld) {
    this.world0 = w;
    this.stateT += dt;
    if (!this.alive) {
      this.deadT += dt;
      this.brake(dt, 4);
      if (!this.isBoss && this.deadT > 2.2) {
        this.model.root.position.y -= dt * 0.6;
        if (this.deadT > 3.5) this.remove();
      }
    } else {
      this.think(dt, w);
    }
    if (this.removed) return;
    // physics
    this.pos.addScaledVector(this.vel, dt);
    this.pos.addScaledVector(this.knock, dt);
    this.knock.multiplyScalar(Math.pow(0.015, dt));
    // separation from other enemies & player
    for (const o of w.enemies) {
      if (o === this || !o.alive) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
      const d = Math.hypot(dx, dz), m = this.radius + o.radius;
      if (d < m && d > 1e-4) { this.pos.x += (dx / d) * (m - d) * 0.5; this.pos.z += (dz / d) * (m - d) * 0.5; }
    }
    if (this.alive) {
      const pl = w.player;
      const dx = this.pos.x - pl.pos.x, dz = this.pos.z - pl.pos.z;
      const d = Math.hypot(dx, dz), m = this.radius + pl.radius;
      if (d < m && d > 1e-4) { this.pos.x += (dx / d) * (m - d); this.pos.z += (dz / d) * (m - d); }
    }
    w.constrain(this.pos, this.radius);
    // pinned against a prop while trying to move? sidestep for a moment
    if (this.alive && dt > 0) {
      const moved = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z) / dt;
      this.detourT -= dt;
      if (this.wantSpeed > 1.5 && moved < this.wantSpeed * 0.25 && this.detourT <= 0) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt);
      if (this.stuckT > 0.5) {
        this.stuckT = 0;
        this.detourT = 1.1;
        const side = Math.random() < 0.5 ? 1 : -1;
        this.detour.set(-this.vel.z * side, this.vel.x * side).normalize();
        if (this.detour.lengthSq() < 0.5) this.detour.set(side, 0);
      }
      this.wantSpeed = 0;
    }
    this.lastPos.copy(this.pos);
    const gy = w.groundAt(this.pos.x, this.pos.z);
    this.pos.y = this.airborne ? Math.max(gy, this.pos.y) : gy;
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.alive || this.deadT < 2.2) this.model.root.position.copy(this.pos);
    this.model.root.rotation.y = this.yaw;
    this.model.update(dt, this.speed, 6);
    if (this.trail && this.model.saber) {
      this.model.root.updateMatrixWorld(true);
      const s = this.model.saber;
      s.basePos(_b); s.tipPos(_t);
      this.trail.update(_b, _t, this.trailOn ? s.ignition : 0, dt);
    }
    this.shadow.set(this.pos.x, gy, this.pos.z, this.shadowSize * (this.airborne ? 0.7 : 1), this.alive ? 0.8 : Math.max(0, 0.8 - this.deadT * 0.3));
  }
  protected trailOn = false;
  airborne = false;

  protected abstract think(dt: number, w: CombatWorld): void;

  remove() {
    if (this.removed) return;
    this.removed = true;
    this.alive = false;
    this.model.dispose();
    this.shadow.dispose();
    this.trail?.dispose();
  }
}

// =================================================================== Scavenger
export class Scavenger extends Enemy {
  declare model: Humanoid;
  kind: 'melee' | 'blaster';
  private cooldown = rand(0.5, 1.5);
  private didHit = false;
  private aggro = false;

  constructor(scene: THREE.Scene, pos: THREE.Vector3, kind: 'melee' | 'blaster') {
    const robeCols = [0x7a5a3c, 0x6b4e36, 0x80603e, 0x5f4a38];
    const model = new Humanoid({
      robe: pick(robeCols), robeAccent: 0x3e2c20, skin: 0x0a0808, hair: 'bald',
      scale: 0.62, headScale: 1.45, bulk: 1.25, weapon: kind === 'blaster' ? 'blaster' : 'prod',
      helmet: 'scav', eyeGlow: kind === 'blaster' ? 0xffd21a : 0xff9a1a, goldTrim: false,
    });
    model.basePose = kind === 'blaster' ? P.blaster : P.prod;
    super(scene, model, kind === 'blaster' ? 34 : 44, pos);
    this.kind = kind;
    this.name = 'Rakkan Scavenger';
    this.xp = kind === 'blaster' ? 26 : 22;
    this.radius = 0.4;
    this.shadowSize = 0.85;
    this.height = 1.15;
    this.yaw = rand(0, Math.PI * 2);
    this.maxPoise = 0; // always flinch
  }

  protected onDamaged(w: CombatWorld) {
    this.aggro = true;
    // committed attacks have brief super-armor so they can still land
    if (this.state === 'windup' && this.stateT > 0.32 && this.stateT < 0.7) return;
    this.stagger(w, 0.42);
  }

  stagger(w: CombatWorld, t: number) {
    super.stagger(w, t);
    this.model.weaponTip && (this.model.weaponTip.scale.setScalar(1));
  }

  protected think(dt: number, w: CombatWorld) {
    const pl = w.player;
    const { dx, dz, d } = this.toPlayer(w);
    if (!pl.alive) { this.brake(dt); this.releaseToken(); return; }
    if (!this.aggro && d < 22) this.aggro = true;
    this.cooldown -= dt;
    const tip = this.model.weaponTip;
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
        if (this.kind === 'melee') {
          const want = this.holdsToken || w.attackTokens < 2;
          const ideal = want ? 1.4 : 3.8;
          if (d > ideal + 0.4) this.moveToward(dx, dz, want ? 4.6 : 3.4, dt);
          else if (d < ideal - 0.6) this.moveToward(-dx, -dz, 2.5, dt);
          else this.moveToward(-dz * this.strafeDir, dx * this.strafeDir, 1.8, dt);
          if (Math.random() < dt * 0.3) this.strafeDir *= -1;
          if (d < 2.0 && this.cooldown <= 0 && want) {
            this.holdsToken = true;
            this.setState('windup');
            this.model.play('jab', 0.95);
            this.didHit = false;
          }
        } else {
          const ideal = 9;
          if (d > ideal + 3) this.moveToward(dx, dz, 3.8, dt);
          else if (d < ideal - 3) this.moveToward(-dx, -dz, 3.5, dt);
          else this.moveToward(-dz * this.strafeDir, dx * this.strafeDir, 2.4, dt);
          if (Math.random() < dt * 0.4) this.strafeDir *= -1;
          if (this.cooldown <= 0 && d < 18) {
            this.setState('aim');
          }
        }
        break;
      }
      case 'windup': {
        this.brake(dt);
        this.faceToward(pl.pos.x, pl.pos.z, dt, this.stateT < 0.4 ? 10 : 2);
        if (tip) tip.scale.setScalar(1 + Math.sin(this.stateT * 40) * 0.4 + this.stateT);
        if (this.stateT > 0.45 && this.stateT < 0.62) this.vel.addScaledVector(_v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), dt * 30);
        if (!this.didHit && this.stateT >= 0.6) {
          this.didHit = true;
          sfx.swing(0.5);
          const r = this.strike(w, 1.7, 70, 9, { knock: 3.5 });
          if (r === 'hit' && tip) { const p = new THREE.Vector3(); tip.getWorldPosition(p); w.fx.sparkBurst(p, null, 10, 0xffa31a, 4); }
        }
        if (this.stateT >= 0.95) {
          if (tip) tip.scale.setScalar(1);
          this.releaseToken();
          this.cooldown = rand(1.2, 2.4);
          this.setState('chase');
        }
        break;
      }
      case 'aim': {
        this.brake(dt);
        this.faceToward(pl.pos.x, pl.pos.z, dt, 10);
        if (tip && Math.random() < 0.6) { tip.getWorldPosition(_v); w.fx.glow.emit({ pos: _v, vel: new THREE.Vector3(), life: 0.12, size: 0.12 + this.stateT * 0.3, color: new THREE.Color(0xff5a2a).multiplyScalar(2) }); }
        if (this.stateT >= 0.65) {
          tip!.getWorldPosition(_v);
          const target = _b.copy(pl.pos).setY(pl.pos.y + 1.1).addScaledVector(pl.vel, d / 24 * 0.6);
          const vel = target.sub(_v).normalize().multiplyScalar(22);
          w.spawnProjectile('bolt', _v, vel, 10, this, 0xff3b1f);
          sfx.blaster();
          this.model.play('shoot', 0.3);
          this.cooldown = rand(1.8, 3.0);
          this.setState('chase');
        }
        break;
      }
    }
  }
}

// =================================================================== Duelist base (apprentice + Vexion)
export interface Step {
  clip: string; dur: number; hit: number; dmg: number; range?: number; arc?: number; dash?: number; unblockable?: boolean; knock?: number;
  fn?: (w: CombatWorld) => void; // custom action at hit time
}

export abstract class Duelist extends Enemy {
  declare model: Humanoid;
  protected seq: Step[] = [];
  protected seqI = 0;
  protected stepHit = false;
  protected cooldown = 1.2;
  protected blockChance = 0.3;
  protected moveSpeed = 4.8;
  protected aggression = 1;
  protected guardT = 0;
  protected phase = 0;
  intro = true;

  protected canBlock(): boolean {
    if (this.state === 'stalk' && Math.random() < this.blockChance) {
      this.model.overlay = P.block; this.guardT = 0.45;
      // riposte soon after a block
      this.cooldown = Math.min(this.cooldown, 0.25);
      return true;
    }
    return false;
  }

  protected runSeq(steps: Step[]) {
    this.seq = steps;
    this.seqI = 0;
    this.setState('seq');
    this.startStep();
  }
  private startStep() {
    const s = this.seq[this.seqI];
    this.stepHit = false;
    this.model.play(s.clip, s.dur);
    this.stateT = 0;
    // white glint telegraph on blade tip; red ring for unblockables
    if (this.model.saber) {
      this.model.root.updateMatrixWorld(true);
      this.model.saber.tipPos(_v);
      this.telegraphGlint(_v, s.unblockable);
    }
  }
  protected telegraphGlint(p: THREE.Vector3, unblockable?: boolean) {
    const w = this.world;
    if (!w) return;
    w.fx.glow.emit({ pos: p, vel: new THREE.Vector3(), life: 0.25, size: unblockable ? 1.2 : 0.7, color: unblockable ? new THREE.Color(3, 0.3, 0.2) : new THREE.Color(2.5, 2.5, 2.5) });
  }
  protected world: CombatWorld | null = null;

  update(dt: number, w: CombatWorld) {
    this.world = w;
    this.guardT -= dt;
    if (this.guardT <= 0) this.model.overlayW += (0 - this.model.overlayW) * Math.min(1, dt * 10);
    else this.model.overlayW += (1 - this.model.overlayW) * Math.min(1, dt * 20);
    super.update(dt, w);
  }

  protected abstract chooseAttack(w: CombatWorld, d: number): void;

  protected think(dt: number, w: CombatWorld) {
    const pl = w.player;
    const { dx, dz, d } = this.toPlayer(w);
    this.cooldown -= dt * this.aggression;
    this.trailOn = this.state === 'seq';
    if (!pl.alive) { this.brake(dt); if (this.state === 'seq') this.setState('stalk'); return; }
    switch (this.state) {
      case 'idle':
        this.brake(dt);
        this.faceToward(pl.pos.x, pl.pos.z, dt, 4);
        if (!this.intro) this.setState('stalk');
        break;
      case 'stagger':
        this.brake(dt, 3);
        if (this.stateT > this.staggerTime) { this.setState('stalk'); this.cooldown = 0.4; }
        break;
      case 'stalk': {
        this.faceToward(pl.pos.x, pl.pos.z, dt, 8);
        const ideal = 3.4;
        if (d > ideal + 1.2) this.moveToward(dx, dz, this.moveSpeed, dt);
        else if (d < ideal - 1.4) this.moveToward(-dx, -dz, 3, dt);
        else this.moveToward(-dz * this.strafeDir, dx * this.strafeDir, 2.2, dt);
        if (Math.random() < dt * 0.4) this.strafeDir *= -1;
        if (this.cooldown <= 0) this.chooseAttack(w, d);
        break;
      }
      case 'seq': {
        const s = this.seq[this.seqI];
        const u = this.stateT / s.dur;
        if (u < s.hit) this.faceToward(pl.pos.x, pl.pos.z, dt, 7);
        // gap-close dash during windup→hit
        if (s.dash && u > s.hit - 0.28 && u < s.hit + 0.04) {
          const close = d < 1.3 + pl.radius;
          if (!close) { this.vel.set(Math.sin(this.yaw) * s.dash, 0, Math.cos(this.yaw) * s.dash); if (Math.random() < 0.5) w.fx.sandPuff(this.pos, 2, 1, w.footColor ?? 0x888888); }
          else this.brake(dt, 20);
        } else this.brake(dt, 10);
        if (!this.stepHit && u >= s.hit) {
          this.stepHit = true;
          if (s.fn) s.fn(w);
          else {
            sfx.swing(1.2);
            this.strike(w, s.range ?? 2.5, s.arc ?? 70, s.dmg, { unblockable: s.unblockable, knock: s.knock ?? 4 });
          }
        }
        if (this.state !== 'seq') break; // parried/staggered
        if (u >= 1) {
          this.seqI++;
          if (this.seqI >= this.seq.length) { this.setState('stalk'); this.cooldown = rand(0.9, 1.7); }
          else this.startStep();
        }
        break;
      }
      default:
        this.thinkCustom(dt, w, d);
    }
  }
  protected thinkCustom(_dt: number, _w: CombatWorld, _d: number) {}

  protected combo(n: number, dmg: number, speed = 1): Step[] {
    const clips = ['slash1', 'slash2', 'slash3', 'slash1'];
    const steps: Step[] = [];
    for (let i = 0; i < n; i++) {
      const c = i === n - 1 && n > 1 ? 'slash3' : clips[i % 2];
      const heavy = c === 'slash3';
      steps.push({ clip: c, dur: (heavy ? 0.78 : 0.6) / speed, hit: heavy ? 0.55 : 0.5, dmg: heavy ? dmg * 1.4 : dmg, dash: i === 0 ? 9 : 4, range: 2.6, arc: 70, knock: heavy ? 6 : 3.5 });
    }
    return steps;
  }

  private leapFrom = new THREE.Vector3();
  private leapTo = new THREE.Vector3();
  /** Leap toward the player's current spot with a ground telegraph; resolve with updateLeap(). */
  protected startLeap(w: CombatWorld, radius: number) {
    this.setState('leap');
    this.leapFrom.copy(this.pos);
    this.leapTo.copy(w.player.pos);
    this.model.play('slam', 1.25);
    w.fx.telegraph(this.leapTo.clone().setY(w.groundAt(this.leapTo.x, this.leapTo.z)), radius, 1.05, 0xff3020, () => {});
    sfx.dash();
  }
  protected updateLeap(dt: number, w: CombatWorld, dmg: number, radius: number) {
    const u = Math.min(1, this.stateT / 1.0);
    this.vel.set(0, 0, 0);
    this.faceToward(this.leapTo.x, this.leapTo.z, dt, 10);
    if (u < 1) {
      this.airborne = true;
      const e = u * u * (3 - 2 * u);
      this.pos.x = this.leapFrom.x + (this.leapTo.x - this.leapFrom.x) * e;
      this.pos.z = this.leapFrom.z + (this.leapTo.z - this.leapFrom.z) * e;
      this.pos.y = w.groundAt(this.pos.x, this.pos.z) + Math.sin(u * Math.PI) * 3.2;
      this.trailOn = true;
    } else if (this.airborne) {
      this.airborne = false;
      sfx.slam();
      w.cam.shake(0.5);
      w.fx.ring(this.pos.clone().setY(this.pos.y + 0.1), 0xff4020, 0.5, radius + 0.6, 0.5, 0.9);
      w.fx.sandPuff(this.pos, 30, 2.2, w.footColor ?? 0x888888);
      w.fx.sparkBurst(this.pos.clone().setY(this.pos.y + 0.2), new THREE.Vector3(0, 1, 0), 26, 0xff5030, 8);
      const { d } = this.toPlayer(w);
      if (d < radius) w.player.receiveMelee(dmg, this.pos, w, { unblockable: true, knock: 10 });
    }
    if (this.stateT > 1.25) { this.setState('stalk'); this.cooldown = rand(1.2, 1.8); }
  }

  protected orbVolley(w: CombatWorld, count: number, spread: number, dmg: number, color = 0xb040ff) {
    const hand = new THREE.Vector3();
    (this.model.j.wristL as THREE.Object3D).getWorldPosition(hand);
    sfx.orb();
    for (let i = 0; i < count; i++) {
      const a = this.yaw + (i - (count - 1) / 2) * spread;
      const vel = new THREE.Vector3(Math.sin(a), 0.05, Math.cos(a)).multiplyScalar(9.5);
      w.spawnProjectile('orb', hand, vel, dmg, this, color);
    }
  }
}

// =================================================================== Sith Apprentice
export class Apprentice extends Duelist {
  constructor(scene: THREE.Scene, pos: THREE.Vector3) {
    const model = new Humanoid({
      robe: 0x1c1a20, robeAccent: 0x4a1414, skin: 0xb98a6e, hair: 'bald', helmet: 'apprentice',
      weapon: 'saber', saberColor: SITH_RED, hilt: 'curved', saberLight: false, goldTrim: false, bulk: 0.95,
    });
    model.basePose = P.guardSaber;
    super(scene, model, 520, pos);
    model.saber!.setOn(false, true);
    this.trail = new SaberTrail(scene, SITH_RED);
    this.isBoss = true;
    this.name = 'Sith Apprentice Vael Morrin';
    this.xp = 220;
    this.maxPoise = 85;
    this.blockChance = 0.32;
    this.moveSpeed = 5;
    this.yaw = Math.PI;
    this.state = 'idle';
  }

  ignite() { this.model.saber!.setOn(true); sfx.ignite(); }

  protected chooseAttack(w: CombatWorld, d: number) {
    const r = Math.random();
    const enraged = this.hp < this.maxHp * 0.5;
    if (d > 7 && r < 0.45) {
      this.runSeq([{ clip: 'cast', dur: 0.9, hit: 0.55, dmg: 0, fn: (w) => this.orbVolley(w, enraged ? 5 : 3, 0.22, 11, 0xff2a5a) }]);
    } else if (d > 5 && r < 0.75) {
      this.startLeap(w, 3.2);
    } else if (d > 3.5 && r < 0.4) {
      this.runSeq([{ clip: 'thrust', dur: 0.85, hit: 0.55, dmg: 16, dash: 15, range: 2.6, arc: 45, knock: 6 }]);
    } else {
      this.runSeq(this.combo(enraged ? 4 : 3, 11, enraged ? 1.15 : 1));
    }
  }

  protected thinkCustom(dt: number, w: CombatWorld) {
    if (this.state === 'leap') this.updateLeap(dt, w, 20, 3.4);
  }
}

// =================================================================== Darth Vexion
export class Vexion extends Duelist {
  private channelTick = 0;
  private thrown: Projectile | null = null;
  onPhase: (phase: number) => void = () => {};

  constructor(scene: THREE.Scene, pos: THREE.Vector3) {
    const model = new Humanoid({
      robe: 0x15141a, robeAccent: 0x2a0e10, skin: 0x8a8a90, hair: 'bald', helmet: 'vexion', cape: 0x3a0c0e,
      weapon: 'staff', saberColor: SITH_RED, hilt: 'ornate', saberLight: false, goldTrim: true, bulk: 1.15, scale: 1.14,
    });
    model.basePose = P.guardSaber;
    super(scene, model, 1150, pos);
    model.saber!.setOn(false, true);
    this.trail = new SaberTrail(scene, SITH_RED);
    this.isBoss = true;
    this.name = 'Darth Vexion';
    this.xp = 600;
    this.maxPoise = 140;
    this.blockChance = 0.35;
    this.moveSpeed = 5.2;
    this.radius = 0.55;
    this.shadowSize = 1.35;
    this.height = 2;
    this.yaw = Math.PI;
  }

  get phaseIndex() { return this.phase; }
  ignite() { this.model.saber!.setOn(true); sfx.ignite(); }

  protected onDamaged(w: CombatWorld, dmg: number) {
    const f = this.hp / this.maxHp;
    if (this.phase === 0 && f < 0.66) { this.beginTransition(w, 1); return; }
    if (this.phase === 1 && f < 0.33) { this.beginTransition(w, 2); return; }
    super.onDamaged(w, dmg);
  }

  private beginTransition(w: CombatWorld, phase: number) {
    this.phase = phase;
    this.releaseToken();
    this.invulnerable = true;
    this.setState('transition');
    this.model.play('roar', 2.0);
    this.aggression = phase === 1 ? 1.25 : 1.55;
    this.moveSpeed = phase === 1 ? 5.6 : 6.2;
    this.blockChance = phase === 1 ? 0.3 : 0.22;
    this.onPhase(phase);
    sfx.roar();
    void w;
  }

  protected thinkCustom(dt: number, w: CombatWorld, d: number) {
    const pl = w.player;
    if (this.state === 'transition') {
      this.brake(dt, 6);
      w.fx.aura(this.pos, 0xff2020, 3, 0.7, 2);
      if (this.stateT > 0.6 && this.stateT - dt <= 0.6) {
        w.cam.shake(0.7);
        w.fx.ring(this.pos.clone().setY(this.pos.y + 1), 0xff3020, 0.5, 9, 0.8, 0.9);
        w.fx.ring(this.pos.clone().setY(this.pos.y + 0.1), 0xff3020, 0.5, 12, 1.0, 0.7);
        w.fx.sandPuff(this.pos, 40, 3, w.footColor ?? 0x888888);
        sfx.slam();
        if (d < 9) {
          const dir = new THREE.Vector3(pl.pos.x - this.pos.x, 0, pl.pos.z - this.pos.z).normalize();
          pl.knock.addScaledVector(dir, 16);
          pl.receiveMelee(6, this.pos, w, { unblockable: true, knock: 2 });
        }
        if (this.phase >= 1) { this.model.saber!.setDouble(true); sfx.ignite(); }
      }
      if (this.stateT > 2.1) { this.invulnerable = false; this.setState('stalk'); this.cooldown = 0.5; this.poise = 0; }
      return;
    }
    if (this.state === 'channel') {
      this.brake(dt);
      this.faceToward(pl.pos.x, pl.pos.z, dt, 2.2);
      this.channelTick -= dt;
      const hand = new THREE.Vector3();
      this.model.j.wristL.getWorldPosition(hand);
      if (this.channelTick <= 0 && this.stateT > 0.35) {
        this.channelTick = 0.1;
        const inCone = d < 10 && Math.abs(angleDiff(this.yaw, yawTo(pl.pos.x - this.pos.x, pl.pos.z - this.pos.z))) < 0.45;
        const tgt = inCone ? pl.pos.clone().setY(pl.pos.y + 1.1) : hand.clone().add(new THREE.Vector3(Math.sin(this.yaw), rand(-0.3, 0.1), Math.cos(this.yaw)).multiplyScalar(8));
        for (let i = 0; i < 2; i++) w.fx.lightning(hand, tgt.clone().add(new THREE.Vector3(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3))), 0.1, 0xb36bff);
        if (Math.random() < 0.5) sfx.lightning();
        if (inCone && pl.iframes <= 0 && pl.alive) {
          const dirTo = new THREE.Vector3(this.pos.x - pl.pos.x, 0, this.pos.z - pl.pos.z).normalize();
          const blocked = pl.blocking && dirTo.dot(pl.facing) > 0.3;
          if (blocked) {
            pl.model.saber!.tipPos(_v);
            w.fx.sparkBurst(_v, null, 4, 0xc890ff, 3);
            pl.hp -= 0.5;
            if (pl.hp <= 0) pl.die(w);
          } else {
            pl.hp -= 3.2;
            pl.model.flash(0xb36bff, 0.06);
            w.cam.shake(0.08);
            w.hud.hurtFlash(0.15);
            if (pl.hp <= 0) pl.die(w);
          }
        }
      }
      if (this.stateT > 1.9) { this.model.stop(); this.setState('stalk'); this.cooldown = rand(0.6, 1.1); }
      return;
    }
    if (this.state === 'throw') {
      this.brake(dt);
      this.faceToward(pl.pos.x, pl.pos.z, dt, 5);
      if (this.stateT > 0.4 && !this.thrown && this.model.saber!.group.visible) {
        const start = new THREE.Vector3();
        this.model.saber!.group.getWorldPosition(start);
        const to = pl.pos.clone().setY(pl.pos.y + 1.1).sub(start).normalize().multiplyScalar(19);
        this.thrown = w.spawnProjectile('saber', start, to, 16, this, SITH_RED);
        this.thrown.onExpire = () => { this.model.saber!.group.visible = true; this.thrown = null; };
        this.model.saber!.group.visible = false;
        sfx.swing(1.4);
      }
      if (this.stateT > 0.6 && !this.thrown) { this.setState('stalk'); this.cooldown = rand(0.5, 1.0); }
      if (this.stateT > 3.5) { this.model.saber!.group.visible = true; this.thrown?.kill(); this.thrown = null; this.setState('stalk'); }
      return;
    }
    if (this.state === 'erupt') {
      this.brake(dt);
      this.faceToward(pl.pos.x, pl.pos.z, dt, 5);
      w.fx.aura(this.pos, 0xff2020, 2, 0.6, 2);
      if (this.stateT > 1.6) { this.setState('stalk'); this.cooldown = rand(0.4, 0.8); }
    }
  }

  protected canBlock(): boolean {
    if (this.state === 'channel' || this.state === 'erupt') return false;
    return super.canBlock();
  }

  protected chooseAttack(w: CombatWorld, d: number) {
    const r = Math.random();
    const ph = this.phase;
    const pushWave: Step = {
      clip: 'push', dur: 0.75, hit: 0.45, dmg: 0, fn: (w) => {
        const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        w.fx.ring(this.pos.clone().setY(this.pos.y + 1.2).addScaledVector(f, 0.8), 0xff4a3a, 0.3, 4.5, 0.5, 0.8, f, 0.25);
        sfx.forcePush();
        w.cam.shake(0.25);
        if (this.inArc(w, 8, 50)) {
          const res = w.player.receiveMelee(8, this.pos, w, { unblockable: true, knock: 14 });
          if (res === 'hit') { w.player.knock.addScaledVector(f, 8); }
        }
      },
    };
    if (ph === 0) {
      if (d > 6 && r < 0.4) this.runSeq([{ clip: 'thrust', dur: 0.85, hit: 0.55, dmg: 18, dash: 16, range: 2.8, arc: 40, knock: 7 }]);
      else if (r < 0.2) this.runSeq([pushWave, ...this.combo(2, 12)]);
      else this.runSeq(this.combo(3, 12));
    } else if (ph === 1) {
      if (d > 5 && r < 0.35) { this.setState('throw'); this.model.play('throw', 0.8); }
      else if (d < 9 && r < 0.6) { this.setState('channel'); this.model.play('channel', 1.9, true); this.channelTick = 0; sfx.lightning(); }
      else if (r < 0.75) this.runSeq([pushWave, ...this.combo(2, 14, 1.1)]);
      else this.runSeq(this.combo(4, 13, 1.12));
    } else {
      if (r < 0.3) this.erupt(w);
      else if (r < 0.48) this.runSeq([{ clip: 'cast', dur: 0.8, hit: 0.55, dmg: 0, fn: (w) => this.orbVolley(w, 5, 0.25, 12, 0xff2a3a) }]);
      else if (r < 0.62 && d < 9) { this.setState('channel'); this.model.play('channel', 1.9, true); this.channelTick = 0; sfx.lightning(); }
      else if (d > 5 && r < 0.75) { this.setState('throw'); this.model.play('throw', 0.8); }
      else this.runSeq(this.combo(4, 15, 1.25));
    }
  }

  private erupt(w: CombatWorld) {
    this.setState('erupt');
    this.model.play('roar', 1.2);
    sfx.bossIntro();
    const pl = w.player.pos;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const p = i === 0 ? pl.clone() : pl.clone().add(new THREE.Vector3(rand(-5, 5), 0, rand(-5, 5)));
      w.constrain(p, 0.5);
      p.y = w.groundAt(p.x, p.z);
      setTimeout(() => {
        if (!this.alive) return;
        w.fx.telegraph(p, 2.2, 1.15, 0xff2a1a, () => {
          if (!this.alive) return;
          sfx.explode();
          w.cam.shake(0.3);
          w.fx.sparkBurst(p.clone().setY(p.y + 0.3), new THREE.Vector3(0, 1, 0), 30, 0xff4020, 10);
          w.fx.sandPuff(p, 16, 2, w.footColor ?? 0x888888);
          w.fx.ring(p.clone().setY(p.y + 0.1), 0xff4020, 0.3, 2.6, 0.4, 0.9);
          if (distXZ(w.player.pos, p) < 2.3) w.player.receiveMelee(20, p, w, { unblockable: true, knock: 8 });
        });
      }, i * 130);
    }
  }

  die(w: CombatWorld) {
    super.die(w);
    this.model.saber!.setDouble(false);
    this.thrown?.kill();
    this.model.saber!.group.visible = true;
  }

  remove() {
    this.thrown?.kill();
    super.remove();
  }
}
