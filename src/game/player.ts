import * as THREE from 'three';
import { Humanoid, P } from './humanoid';
import { SaberTrail } from './saber';
import { BlobShadow } from './vfx';
import { angleDiff, clamp, dampAngle, distXZ, rand, yawTo } from '../core/math';
import { sfx } from '../core/audio';
import type { JediLook } from './config';
import type { CombatWorld } from './world';
import type { Enemy } from './enemy';

type PState = 'free' | 'attack' | 'dodge' | 'push' | 'heal' | 'stagger' | 'dead';

interface SlashDef { clip: string; dur: number; hit: number; mult: number; lunge: number; arc: number; range: number }
const COMBO: SlashDef[] = [
  { clip: 'slash1', dur: 0.46, hit: 0.48, mult: 1.0, lunge: 2.6, arc: 75, range: 2.5 },
  { clip: 'slash2', dur: 0.46, hit: 0.48, mult: 1.1, lunge: 2.6, arc: 75, range: 2.5 },
  { clip: 'slash3', dur: 0.62, hit: 0.55, mult: 1.85, lunge: 3.6, arc: 55, range: 2.8 },
];

export type MeleeResult = 'dodged' | 'parried' | 'blocked' | 'hit';

const _v = new THREE.Vector3();
const _base = new THREE.Vector3();
const _tip = new THREE.Vector3();

export class Player {
  model: Humanoid;
  pos = new THREE.Vector3();
  yaw = 0;
  vel = new THREE.Vector3();
  knock = new THREE.Vector3();
  hp = 100;
  force = 100;
  state: PState = 'free';
  stateT = 0;
  combo = 0;
  queued = false;
  hitDone = false;
  blocking = false;
  blockStart = 0;
  iframes = 0;
  dodgeCd = 0; pushCd = 0; healCd = 0;
  trail: SaberTrail;
  shadow: BlobShadow;
  lock: Enemy | null = null;
  combatEnabled = true;
  saberOn = false;
  dodgeDir = new THREE.Vector3();
  name: string;
  private lastTip = new THREE.Vector3();
  swingSpeed = 0;
  footColor: number | null = 0xc9a26e;
  speed = 0;
  time = 0;
  readonly radius = 0.45;
  private staggerDur = 0.38;

  constructor(scene: THREE.Scene, look: JediLook) {
    this.name = look.name;
    this.model = new Humanoid({
      robe: look.robe, skin: look.skin, hair: look.hair, hairColor: look.hairColor,
      weapon: 'saber', saberColor: look.saber, hilt: look.hilt, goldTrim: true,
    });
    scene.add(this.model.root);
    this.trail = new SaberTrail(scene, look.saber);
    this.shadow = new BlobShadow(scene, 1.2);
    this.model.onStep(() => this.onStep());
  }

  get maxHp() { return this.w?.stats.maxHp ?? 100; }
  get facing() { return _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).clone(); }
  get alive() { return this.state !== 'dead'; }
  private w: CombatWorld | null = null;

  place(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p);
    this.yaw = yaw;
    this.vel.set(0, 0, 0);
    this.knock.set(0, 0, 0);
    this.model.root.position.copy(p);
    this.model.root.rotation.y = yaw;
  }

  setSaber(on: boolean, silent = false) {
    if (on === this.saberOn) return;
    this.saberOn = on;
    this.model.saber!.setOn(on);
    this.model.basePose = on ? P.guardSaber : P.relaxed;
    if (!silent) on ? sfx.ignite() : sfx.retract();
  }

  reset(stats: { maxHp: number; maxForce: number }) {
    this.hp = stats.maxHp;
    this.force = stats.maxForce;
    this.state = 'free';
    this.stateT = 0;
    this.iframes = 0;
    this.lock = null;
    this.model.stop();
    this.model.pivot.rotation.set(0, 0, 0);
    this.blocking = false;
  }

  private onStep() {
    if (!this.w) return;
    sfx.step();
    if (this.footColor !== null) {
      const back = this.facing.multiplyScalar(-1);
      this.w.fx.sandPuff(_v.copy(this.pos).addScaledVector(back, 0.1), 3, 0.6 + this.speed * 0.06, this.footColor);
    }
  }

  private setState(s: PState) { this.state = s; this.stateT = 0; }

  startAttack(w: CombatWorld) {
    const def = COMBO[this.combo];
    this.setState('attack');
    this.hitDone = false;
    this.queued = false;
    this.model.play(def.clip, def.dur);
    // soft aim
    const t = this.lock ?? w.nearestEnemy(this.pos, 4.5, this.yaw, 100);
    if (t) this.yaw = yawTo(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    sfx.swing(this.combo === 2 ? 1.3 : 1);
  }

  update(dt: number, w: CombatWorld) {
    this.w = w;
    this.time += dt;
    const inp = w.input;
    const st = w.stats;
    this.stateT += dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.pushCd = Math.max(0, this.pushCd - dt);
    this.healCd = Math.max(0, this.healCd - dt);
    if (this.state !== 'dead') {
      if (w.forceSuppressed) {
        // the Nameless feed on the Force: the meter drains, and once empty it starts on you
        this.force = Math.max(0, this.force - 9 * dt);
        if (this.force <= 0) this.takeDot(2.5 * dt, w);
      } else this.force = Math.min(st.maxForce, this.force + st.forceRegen * dt);
    }

    // ----- input → desired move
    const { fwd, right } = w.cam.basis();
    const mv = new THREE.Vector3();
    if (this.state !== 'dead' && !w.inputLocked) {
      if (inp.isDown('KeyW')) mv.add(fwd);
      if (inp.isDown('KeyS')) mv.sub(fwd);
      if (inp.isDown('KeyD')) mv.add(right);
      if (inp.isDown('KeyA')) mv.sub(right);
    }
    if (mv.lengthSq() > 0) mv.normalize();
    const canAct = this.combatEnabled && !w.inputLocked && this.state !== 'dead';

    // lock-on
    if (canAct && (inp.wasPressed('Tab') || inp.wasPressed('Mouse1'))) {
      if (this.lock) this.lock = null;
      else this.lock = w.nearestEnemy(this.pos, 26, w.cam.yaw + Math.PI, 120) ?? w.nearestEnemy(this.pos, 26);
    }
    if (this.lock && (!this.lock.alive || distXZ(this.lock.pos, this.pos) > 32)) {
      this.lock = this.lock.alive ? null : w.nearestEnemy(this.pos, 16);
    }

    if (canAct && inp.wasPressed('KeyF') && w.enemies.every((e) => !e.alive || distXZ(e.pos, this.pos) > 20)) {
      this.setSaber(!this.saberOn);
    }

    // ----- block
    const wantBlock = canAct && this.saberOn && inp.isDown('Mouse2') && (this.state === 'free' || this.state === 'attack' && this.hitDone);
    if (wantBlock && !this.blocking) {
      if (this.state === 'attack') { this.setState('free'); this.model.stop(); }
      this.blocking = true;
      this.blockStart = this.time;
    } else if (!wantBlock && this.blocking) {
      this.blocking = false;
    }
    this.model.overlay = P.block;
    this.model.overlayW += ((this.blocking ? 1 : 0) - this.model.overlayW) * Math.min(1, dt * 18);

    let moveSpeed = 0;
    const sprint = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
    switch (this.state) {
      case 'free': {
        moveSpeed = this.blocking ? 2.2 : sprint && !this.lock ? 8.2 : 5.6;
        if (canAct) {
          if (this.saberOn && inp.wasPressed('Mouse0') && !this.blocking) { this.combo = 0; this.startAttack(w); break; }
          if (!this.saberOn && inp.wasPressed('Mouse0') && w.enemies.some((e) => e.alive)) { this.setSaber(true); }
          if (inp.wasPressed('Space') && this.dodgeCd <= 0) { this.startDodge(mv.lengthSq() ? mv : this.facing); break; }
          if (inp.wasPressed('KeyQ')) { this.tryPush(w); break; }
          if (inp.wasPressed('KeyE') && !w.interactAvailable) { this.tryHeal(w); break; }
        }
        break;
      }
      case 'attack': {
        const def = COMBO[this.combo];
        const u = this.stateT / def.dur;
        if (canAct && inp.wasPressed('Mouse0')) this.queued = true;
        // lunge forward during windup → strike
        if (u > 0.15 && u < def.hit + 0.05) {
          const f = this.facing;
          const tgt = this.lock ?? w.nearestEnemy(this.pos, 4, this.yaw, 70);
          const close = tgt ? distXZ(tgt.pos, this.pos) < 1.4 + tgt.radius : false;
          if (!close) this.pos.addScaledVector(f, def.lunge * dt);
        }
        if (!this.hitDone && u >= def.hit) { this.hitDone = true; this.resolveSlash(w, def); }
        if (canAct && this.hitDone && inp.wasPressed('Space') && this.dodgeCd <= 0) { this.startDodge(mv.lengthSq() ? mv : this.facing); break; }
        if (this.queued && u > 0.62 && this.combo < COMBO.length - 1) { this.combo++; this.startAttack(w); break; }
        if (u >= 1) { this.setState('free'); this.combo = 0; }
        moveSpeed = 0.6;
        break;
      }
      case 'dodge': {
        const u = this.stateT / 0.5;
        const sp = 10.5 * (1 - u * 0.75);
        this.pos.addScaledVector(this.dodgeDir, sp * dt);
        if (u > 0.2 && u < 0.6 && Math.random() < 0.5) w.fx.sandPuff(this.pos, 1, 0.8, this.footColor ?? 0xbbbbbb);
        if (u >= 1) { this.setState('free'); this.model.pivot.rotation.x = 0; }
        break;
      }
      case 'push': {
        if (this.stateT >= 0.18 && !this.hitDone) { this.hitDone = true; this.resolvePush(w); }
        if (this.stateT >= 0.5) this.setState('free');
        break;
      }
      case 'heal': {
        if (Math.random() < 0.7) w.fx.aura(this.pos, 0x4dff9a, 2, 0.6, 1.2);
        if (this.stateT >= 0.45 && !this.hitDone) {
          this.hitDone = true;
          const amt = st.maxHp * 0.4;
          this.hp = Math.min(st.maxHp, this.hp + amt);
          w.hud.damageNumber(_v.copy(this.pos).setY(this.pos.y + 2), w.cam.camera, `+${Math.round(amt)}`, 'info');
          w.fx.ring(_v.copy(this.pos).setY(this.pos.y + 0.1), 0x4dff9a, 0.3, 2.2, 0.6, 0.7);
          w.fx.aura(this.pos, 0x9dffc6, 20, 0.8, 2);
        }
        if (this.stateT >= 0.9) this.setState('free');
        moveSpeed = 0;
        break;
      }
      case 'stagger': {
        if (this.stateT >= this.staggerDur) this.setState('free');
        break;
      }
      case 'dead': break;
    }

    // ----- locomotion
    const targetVel = mv.clone().multiplyScalar(this.state === 'free' || this.state === 'attack' ? moveSpeed : 0);
    if (this.state === 'attack') targetVel.multiplyScalar(0.2);
    const accel = this.state === 'free' ? 14 : 8;
    this.vel.x += (targetVel.x - this.vel.x) * Math.min(1, dt * accel);
    this.vel.z += (targetVel.z - this.vel.z) * Math.min(1, dt * accel);
    if (this.state !== 'dodge') this.pos.addScaledVector(this.vel, dt);
    this.pos.addScaledVector(this.knock, dt);
    this.knock.multiplyScalar(Math.pow(0.02, dt));
    w.constrain(this.pos, this.radius);
    this.pos.y = w.groundAt(this.pos.x, this.pos.z);
    this.speed = this.state === 'dodge' ? 0 : Math.hypot(this.vel.x, this.vel.z);

    // ----- facing
    if (this.state === 'free' || this.state === 'heal' || this.state === 'push') {
      if (this.lock && this.saberOn) {
        this.yaw = dampAngle(this.yaw, yawTo(this.lock.pos.x - this.pos.x, this.lock.pos.z - this.pos.z), 12, dt);
      } else if (this.blocking) {
        const cy = w.cam.yaw + Math.PI;
        this.yaw = dampAngle(this.yaw, cy, 12, dt);
      } else if (this.speed > 0.3) {
        this.yaw = dampAngle(this.yaw, yawTo(this.vel.x, this.vel.z), 12, dt);
      }
    }

    // ----- model
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.y = this.yaw;
    this.model.update(dt, this.speed, 6);
    this.model.root.updateMatrixWorld(true);
    const s = this.model.saber!;
    s.basePos(_base); s.tipPos(_tip);
    this.swingSpeed = this.lastTip.distanceTo(_tip) / Math.max(dt, 1e-4);
    this.lastTip.copy(_tip);
    const swinging = this.state === 'attack' ? 1 : 0;
    this.trail.update(_base, _tip, swinging * s.ignition, dt);
    sfx.setHum(s.ignition, clamp(this.swingSpeed / 18, 0, 1));
    this.shadow.set(this.pos.x, this.pos.y, this.pos.z, 1.25, this.state === 'dodge' ? 0.5 : 0.8);
  }

  private startDodge(dir: THREE.Vector3) {
    this.setState('dodge');
    this.dodgeDir.copy(dir).setY(0).normalize();
    this.yaw = yawTo(this.dodgeDir.x, this.dodgeDir.z);
    this.iframes = 0.36;
    this.dodgeCd = 0.55;
    this.blocking = false;
    this.model.play('roll', 0.5);
    sfx.dodge();
    this.w?.fx.directionalSand(this.pos, this.dodgeDir.clone().multiplyScalar(-1), 8, this.footColor ?? 0x999999);
  }

  private tryPush(w: CombatWorld) {
    if (this.pushCd > 0) return;
    if (w.forceSuppressed) { this.forceFails(w); return; }
    if (this.force < 30) { w.hud.forceDenied(); return; }
    this.force -= 30;
    this.pushCd = 1.1;
    this.setState('push');
    this.hitDone = false;
    const t = this.lock ?? w.nearestEnemy(this.pos, 8, this.yaw, 90);
    if (t) this.yaw = yawTo(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    this.model.play('push', 0.5);
  }

  private resolvePush(w: CombatWorld) {
    sfx.forcePush();
    const f = this.facing;
    const origin = _v.copy(this.pos).setY(this.pos.y + 1.2).addScaledVector(f, 0.6).clone();
    w.fx.ring(origin, 0x8fd0ff, 0.2, 3.2, 0.45, 0.7, f, 0.25);
    w.fx.ring(origin.clone().addScaledVector(f, 1.2), 0x8fd0ff, 0.3, 4.5, 0.6, 0.4, f, 0.15);
    w.fx.directionalSand(_v.copy(this.pos).addScaledVector(f, 1.5), f, 18, this.footColor ?? 0x9fb0c0);
    w.cam.shake(0.25);
    w.cam.kickFov(4);
    for (const e of w.enemies) {
      if (!e.alive) continue;
      const d = distXZ(e.pos, this.pos);
      if (d > 7.5) continue;
      const a = Math.abs(angleDiff(this.yaw, yawTo(e.pos.x - this.pos.x, e.pos.z - this.pos.z)));
      if (a > 1.05 && d > 1.5) continue;
      const dir = new THREE.Vector3(e.pos.x - this.pos.x, 0, e.pos.z - this.pos.z).normalize();
      e.forcePushed(dir, (1 - d / 8) * 14 + 4, w);
    }
    for (const p of w.projectiles) {
      if (!p.alive || p.friendly) continue;
      const d = distXZ(p.pos, this.pos);
      if (d > 9) continue;
      const a = Math.abs(angleDiff(this.yaw, yawTo(p.pos.x - this.pos.x, p.pos.z - this.pos.z)));
      if (a > 1.2) continue;
      p.reflect(w, 1.3);
    }
  }

  private tryHeal(w: CombatWorld) {
    if (this.healCd > 0) return;
    if (w.forceSuppressed) { this.forceFails(w); return; }
    if (this.hp >= w.stats.maxHp - 0.5) { w.hud.damageNumber(_v.copy(this.pos).setY(this.pos.y + 2), w.cam.camera, 'Health full', 'info'); return; }
    if (this.force < 50) { w.hud.forceDenied(); return; }
    this.force -= 50;
    this.healCd = 2.5;
    this.setState('heal');
    this.hitDone = false;
    this.model.play('heal', 0.9);
    sfx.heal();
  }

  private forceFails(w: CombatWorld) {
    w.hud.forceDenied();
    w.hud.damageNumber(_v.copy(this.pos).setY(this.pos.y + 2.1), w.cam.camera, 'The Force recoils', 'info');
  }

  /** Damage over time (gas, Force-feeding): no flinch or knockback. */
  takeDot(amount: number, w: CombatWorld) {
    if (this.state === 'dead') return;
    this.hp -= amount;
    if (Math.random() < 0.05) this.model.flash(0x9acc40, 0.06);
    if (this.hp <= 0) this.die(w);
  }

  private resolveSlash(w: CombatWorld, def: SlashDef) {
    const f = this.facing;
    let anyHit = false;
    for (const e of w.enemies) {
      if (!e.alive) continue;
      const d = distXZ(e.pos, this.pos);
      if (d > def.range + e.radius) continue;
      const a = Math.abs(angleDiff(this.yaw, yawTo(e.pos.x - this.pos.x, e.pos.z - this.pos.z)));
      if (a > THREE.MathUtils.degToRad(def.arc) && d > 1.0 + e.radius) continue;
      const crit = Math.random() < 0.12;
      const dmg = w.stats.saberDamage * def.mult * (crit ? 1.6 : 1) * rand(0.92, 1.08);
      const dir = new THREE.Vector3(e.pos.x - this.pos.x, 0, e.pos.z - this.pos.z).normalize();
      const res = e.receiveSaber(dmg, dir, this.combo === 2, w, crit);
      if (res === 'hit') anyHit = true;
    }
    if (anyHit) {
      this.force = Math.min(w.stats.maxForce, this.force + 2.5);
      w.hitstop(this.combo === 2 ? 0.085 : 0.045);
      w.cam.shake(this.combo === 2 ? 0.32 : 0.14);
    }
    // slashes deflect incoming bolts near the blade
    for (const p of w.projectiles) {
      if (!p.alive || p.friendly || p.kind === 'saber') continue;
      if (p.pos.distanceTo(_v.copy(this.pos).setY(this.pos.y + 1.1).addScaledVector(f, 0.8)) < 2.2) p.reflect(w, 1.2);
    }
  }

  /** Incoming melee/AOE. Returns how it resolved. */
  receiveMelee(dmg: number, from: THREE.Vector3, w: CombatWorld, opts: { unblockable?: boolean; knock?: number; noParry?: boolean; stun?: number } = {}): MeleeResult {
    if (this.state === 'dead') return 'dodged';
    if (this.iframes > 0) {
      w.hud.damageNumber(_v.copy(this.pos).setY(this.pos.y + 2), w.cam.camera, 'Evaded', 'info');
      return 'dodged';
    }
    const dirTo = new THREE.Vector3(from.x - this.pos.x, 0, from.z - this.pos.z).normalize();
    const facingOk = dirTo.dot(this.facing) > 0.15;
    if (this.blocking && facingOk && !opts.unblockable) {
      const contact = _v.copy(this.pos).setY(this.pos.y + 1.3).addScaledVector(dirTo, 0.6).clone();
      if (!opts.noParry && this.time - this.blockStart < 0.26) {
        sfx.parry();
        w.fx.sparkBurst(contact, dirTo, 34, 0xfff0c0, 9);
        w.fx.ring(contact, 0xfff2cc, 0.1, 1.4, 0.3, 0.9, dirTo, 0.2);
        w.hitstop(0.12);
        w.cam.shake(0.3);
        this.force = Math.min(w.stats.maxForce, this.force + 15);
        w.hud.damageNumber(contact.clone().setY(contact.y + 0.6), w.cam.camera, 'PARRY!', 'crit');
        return 'parried';
      }
      sfx.clash();
      w.fx.sparkBurst(contact, dirTo, 18, 0xffe0a0, 6);
      const chip = dmg * 0.15;
      this.hp -= chip;
      this.knock.addScaledVector(dirTo, -(opts.knock ?? 3) * 0.6);
      w.cam.shake(0.12);
      if (this.hp <= 0) this.die(w);
      return 'blocked';
    }
    this.takeDamage(dmg, dirTo, w, opts.knock ?? 4);
    if (opts.stun && this.alive) {
      this.setState('stagger');
      this.staggerDur = opts.stun;
      this.model.play('stagger', opts.stun);
    }
    return 'hit';
  }

  takeDamage(dmg: number, dirToSource: THREE.Vector3, w: CombatWorld, knock = 4) {
    if (this.state === 'dead') return;
    this.hp -= dmg;
    this.model.flash(0xff4030, 0.1);
    sfx.hurt();
    w.hud.hurtFlash(dmg / 25);
    w.cam.shake(Math.min(0.5, 0.15 + dmg / 60));
    w.hud.damageNumber(_v.copy(this.pos).setY(this.pos.y + 2), w.cam.camera, `-${Math.round(dmg)}`, 'player');
    w.fx.hitBurst(_v.copy(this.pos).setY(this.pos.y + 1.2), dirToSource.clone().multiplyScalar(-1), 0xff6a3a);
    this.knock.addScaledVector(dirToSource, -knock);
    if (this.hp <= 0) { this.die(w); return; }
    if (dmg >= 9 && this.state !== 'heal') {
      this.setState('stagger');
      this.staggerDur = 0.38;
      this.model.play('hurt', 0.38);
      this.blocking = false;
    }
  }

  die(w: CombatWorld) {
    this.hp = 0;
    this.setState('dead');
    this.blocking = false;
    this.model.overlayW = 0;
    this.model.play('death', 1.2, false, true);
    sfx.death();
    w.onPlayerDeath();
  }
}
