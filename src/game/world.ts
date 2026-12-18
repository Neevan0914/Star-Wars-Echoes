import * as THREE from 'three';
import { markBloom } from '../core/renderer';
import { glowTex } from '../core/textures';
import { angleDiff, distXZ, rand, yawTo } from '../core/math';
import { sfx } from '../core/audio';
import { Effects, BlobShadow } from './vfx';
import { Player } from './player';
import { Blade } from './saber';
import type { Enemy } from './enemy';
import type { FollowCamera } from './camera';
import type { HUD } from '../ui/hud';
import type { Input } from '../core/input';
import type { Stats } from './stats';

const _v = new THREE.Vector3();

export type ProjKind = 'bolt' | 'orb' | 'saber' | 'grenade';

export class Projectile {
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  alive = true;
  friendly = false;
  life = 4;
  radius: number;
  t = 0;
  returning = false;
  private sprite: THREE.Sprite | null = null;
  onExpire: (() => void) | null = null;

  constructor(public world: CombatWorld, public kind: ProjKind, pos: THREE.Vector3, vel: THREE.Vector3, public dmg: number, public owner: Enemy | null, color = 0xff3b1f) {
    this.pos = pos.clone();
    this.vel = vel.clone();
    if (kind === 'bolt') {
      const g = new THREE.CapsuleGeometry(0.045, 0.55, 3, 8);
      g.rotateX(Math.PI / 2);
      this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(4), fog: false }));
      this.radius = 0.55;
    } else if (kind === 'orb') {
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), fog: false })));
      this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(color).multiplyScalar(2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      this.sprite.scale.setScalar(1.1);
      grp.add(this.sprite);
      this.mesh = grp;
      this.radius = 0.7;
      this.life = 6;
    } else if (kind === 'grenade') {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.18, 10), new THREE.MeshStandardMaterial({ color: 0x4a5a4a, metalness: 0.6, roughness: 0.5 }));
      body.castShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xb8ff3a).multiplyScalar(2.5), fog: false }));
      cap.position.y = 0.1;
      markBloom(cap);
      grp.add(body, cap);
      this.mesh = grp;
      this.radius = 0.6;
      this.life = 5;
      world.scene.add(this.mesh);
      this.pos.copy(pos);
      return;
    } else {
      const grp = new THREE.Group();
      const b = new Blade(color, 1.0);
      b.group.position.y = -0.5;
      grp.add(b.group);
      const b2 = new Blade(color, 1.0);
      b2.group.rotation.z = Math.PI; b2.group.position.y = 0.5;
      grp.add(b2.group);
      grp.rotation.x = Math.PI / 2;
      const spin = new THREE.Group();
      spin.add(grp);
      this.mesh = spin;
      this.radius = 1.1;
      this.life = 3;
    }
    markBloom(this.mesh);
    this.mesh.position.copy(this.pos);
    world.scene.add(this.mesh);
  }

  reflect(w: CombatWorld, speedMul = 1.2) {
    if (this.kind === 'saber') return;
    if (this.kind === 'grenade') {
      // knocked back in an arc toward whoever threw it
      this.friendly = true;
      const o = this.owner && this.owner.alive ? this.owner.pos : this.pos.clone().addScaledVector(this.vel.clone().setY(0).normalize(), -10);
      const dx = o.x - this.pos.x, dz = o.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
      const T = Math.max(0.5, d / 16);
      this.vel.set(dx / T, 0.5 * 16 * T, dz / T);
      sfx.deflect();
      return;
    }
    this.friendly = true;
    sfx.deflect();
    const sp = this.vel.length() * speedMul;
    const target = this.owner && this.owner.alive ? this.owner.pos : null;
    if (target) {
      this.vel.set(target.x - this.pos.x, target.y + 1.1 - this.pos.y, target.z - this.pos.z).normalize().multiplyScalar(sp);
    } else {
      this.vel.multiplyScalar(-speedMul);
    }
    this.life = 3;
    w.fx.sparkBurst(this.pos, this.vel.clone().normalize(), 10, 0xffe6a0, 5);
  }

  update(dt: number, w: CombatWorld) {
    this.t += dt;
    this.life -= dt;
    if (this.kind === 'grenade') {
      this.vel.y -= 16 * dt;
      this.pos.addScaledVector(this.vel, dt);
      this.mesh.position.copy(this.pos);
      this.mesh.rotation.x += dt * 9; this.mesh.rotation.z += dt * 5;
      const g = w.groundAt(this.pos.x, this.pos.z);
      let boom = this.pos.y <= g + 0.08 || this.life <= 0;
      if (!this.friendly) {
        const pl = w.player;
        if (pl.alive && Math.hypot(pl.pos.x - this.pos.x, pl.pos.z - this.pos.z) < 0.7 && Math.abs(pl.pos.y + 1 - this.pos.y) < 1.1) boom = true;
      } else {
        for (const e of w.enemies) if (e.alive && Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) < e.radius + 0.6 && this.pos.y < e.pos.y + 2) boom = true;
      }
      if (boom) {
        const at = this.pos.clone(); at.y = g;
        if (this.friendly) {
          for (const e of w.enemies) if (e.alive && Math.hypot(e.pos.x - at.x, e.pos.z - at.z) < 3) e.takeDamage(this.dmg * 3, new THREE.Vector3(e.pos.x - at.x, 0, e.pos.z - at.z).normalize(), 5, w, false);
          w.fx.sparkBurst(at.clone().setY(at.y + 0.3), new THREE.Vector3(0, 1, 0), 24, 0xb8ff3a, 7);
          sfx.explode();
        } else {
          w.spawnGas(at, 3.2, 6.5, this.dmg);
        }
        this.kill();
      }
      return;
    }
    if (this.kind === 'orb' && !this.friendly) {
      // gentle homing toward player chest
      const p = w.player.pos;
      _v.set(p.x - this.pos.x, p.y + 1.1 - this.pos.y, p.z - this.pos.z).normalize().multiplyScalar(this.vel.length());
      this.vel.lerp(_v, Math.min(1, dt * 0.9));
      if (Math.random() < 0.6) w.fx.glow.emit({ pos: this.pos, vel: new THREE.Vector3(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3)), life: 0.35, size: 0.2, color: new THREE.Color(0xc04dff).multiplyScalar(1.5) });
    }
    if (this.friendly && this.owner && this.owner.alive) {
      // deflected shots home in on whoever fired them
      const o = this.owner.pos;
      const sp = this.vel.length();
      _v.set(o.x - this.pos.x, o.y + this.owner.height * 0.6 - this.pos.y, o.z - this.pos.z).normalize().multiplyScalar(sp);
      this.vel.lerp(_v, Math.min(1, dt * 10)).setLength(sp);
    }
    if (this.kind === 'saber') {
      this.mesh.rotation.y += dt * 22;
      if (!this.returning && (this.t > 0.75)) this.returning = true;
      if (this.returning && this.owner) {
        _v.set(this.owner.pos.x - this.pos.x, this.owner.pos.y + 1.2 - this.pos.y, this.owner.pos.z - this.pos.z);
        const d = _v.length();
        this.vel.lerp(_v.normalize().multiplyScalar(17), Math.min(1, dt * 6));
        if (d < 0.8) { this.kill(); return; }
      }
      if (Math.random() < 0.5) sfx.swing(0.5);
    }
    this.pos.addScaledVector(this.vel, dt);
    this.mesh.position.copy(this.pos);
    if (this.kind === 'bolt') this.mesh.lookAt(_v.copy(this.pos).add(this.vel));
    if (this.sprite) this.sprite.material.rotation += dt * 3;

    // hits
    if (!this.friendly) {
      const pl = w.player;
      const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z, dy = pl.pos.y + 1.0 - this.pos.y;
      if (dx * dx + dz * dz < this.radius * this.radius && Math.abs(dy) < 1.2 && pl.alive) {
        if (pl.iframes > 0) { /* passes through */ }
        else {
          const towardSource = this.vel.clone().multiplyScalar(-1).setY(0).normalize();
          const facingOk = towardSource.dot(pl.facing) > 0.2;
          if (pl.blocking && facingOk && this.kind !== 'saber') {
            this.reflect(w, 1.25);
            w.hud.damageNumber(_v.copy(this.pos).setY(this.pos.y + 0.6), w.cam.camera, 'Deflect', 'info');
            return;
          }
          if (this.kind === 'saber') {
            const r = pl.receiveMelee(this.dmg, this.owner ? this.owner.pos : this.pos, w, { knock: 5, noParry: true });
            if (r !== 'dodged') this.returning = true;
            if (r === 'blocked') { this.returning = true; }
            this.radius = 0; // one hit per throw
            return;
          }
          pl.takeDamage(this.dmg, towardSource, w, this.kind === 'orb' ? 5 : 2.5);
          this.kill(true);
          return;
        }
      }
    } else {
      for (const e of w.enemies) {
        if (!e.alive) continue;
        const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
        const r = this.radius + e.radius * 0.6;
        if (dx * dx + dz * dz < r * r && Math.abs(e.pos.y + 1 - this.pos.y) < 1.4) {
          e.takeDamage(this.dmg * (this.kind === 'orb' ? 2.2 : 2.5), this.vel.clone().setY(0).normalize(), 4, w, false);
          this.kill(true);
          return;
        }
      }
    }
    const g = w.groundAt(this.pos.x, this.pos.z);
    if (this.pos.y < g + 0.05 && this.kind !== 'saber') { w.fx.sandPuff(this.pos, 5, 0.8, w.footColor ?? 0x888888); this.kill(true); return; }
    if (this.life <= 0) this.kill();
  }

  kill(impact = false) {
    if (!this.alive) return;
    this.alive = false;
    if (impact) this.world.fx.sparkBurst(this.pos, null, this.kind === 'orb' ? 16 : 8, this.kind === 'orb' ? 0xc04dff : 0xff6a3a, 4);
    if (this.kind === 'orb' && impact) sfx.explode();
    this.mesh.parent?.remove(this.mesh);
    this.onExpire?.();
  }
}

/** Lingering Nihil gas: damages the player over time while inside. */
export class GasCloud {
  t = 0;
  alive = true;
  private tick = 0;
  private ring: THREE.Mesh;
  constructor(private w: CombatWorld, public pos: THREE.Vector3, public r: number, public life: number, public dps: number) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color: 0x9acc40, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.copy(pos).setY(pos.y + 0.05);
    this.ring.scale.setScalar(r);
    w.scene.add(this.ring);
    sfx.gasHiss();
    w.fx.sandPuff(pos, 18, 1.6, 0x8fa05a);
  }
  update(dt: number) {
    const w = this.w;
    this.t += dt;
    const fade = Math.min(1, (this.life - this.t) / 1.2);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.3 * fade;
    if (Math.random() < 0.7 * fade) {
      const a = rand(0, Math.PI * 2), rr = Math.sqrt(Math.random()) * this.r;
      w.fx.dust.emit({ pos: new THREE.Vector3(this.pos.x + Math.cos(a) * rr, this.pos.y + rand(0.1, 1.2), this.pos.z + Math.sin(a) * rr), vel: new THREE.Vector3(rand(-0.3, 0.3), rand(0.1, 0.4), rand(-0.3, 0.3)), life: rand(1.2, 2.2), size: rand(0.9, 1.6), color: new THREE.Color(0x9ab060), alpha: 0.32, drag: 0.6, grow: 0.8 });
    }
    const pl = w.player;
    if (pl.alive && distXZ(pl.pos, this.pos) < this.r) {
      pl.takeDot(this.dps * dt, w);
      this.tick -= dt;
      if (this.tick <= 0) { this.tick = 0.7; w.hud.damageNumber(pl.pos.clone().setY(pl.pos.y + 2), w.cam.camera, `-${Math.round(this.dps * 0.7)}`, 'player'); w.hud.hurtFlash(0.1); }
    }
    if (this.t >= this.life) this.remove();
  }
  remove() { this.alive = false; this.ring.parent?.remove(this.ring); }
}

export class Pickup {
  group = new THREE.Group();
  alive = true;
  t = rand(0, 6);
  vel = new THREE.Vector3();
  private shadow: BlobShadow;
  constructor(private w: CombatWorld, public kind: 'health' | 'force', public pos: THREE.Vector3) {
    const col = kind === 'health' ? 0x3dff8a : 0x3aa2ff;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.6), fog: false }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(col).multiplyScalar(1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    halo.scale.setScalar(0.9);
    this.group.add(core, halo);
    markBloom(this.group);
    this.vel.set(rand(-2, 2), rand(3, 5), rand(-2, 2));
    this.pos = pos.clone().setY(pos.y + 0.8);
    w.scene.add(this.group);
    this.shadow = new BlobShadow(w.scene, 0.5, 0.5);
  }
  update(dt: number) {
    const w = this.w;
    this.t += dt;
    const g = w.groundAt(this.pos.x, this.pos.z);
    const pl = w.player;
    const d = distXZ(pl.pos, this.pos);
    if (d < 3.2 && pl.alive) {
      _v.set(pl.pos.x - this.pos.x, pl.pos.y + 1 - this.pos.y, pl.pos.z - this.pos.z).normalize().multiplyScalar(12);
      this.vel.lerp(_v, Math.min(1, dt * 6));
    } else {
      this.vel.y -= 14 * dt;
      this.vel.x *= Math.pow(0.1, dt); this.vel.z *= Math.pow(0.1, dt);
    }
    this.pos.addScaledVector(this.vel, dt);
    const hover = g + 0.55 + Math.sin(this.t * 3) * 0.08;
    if (this.pos.y < hover && d >= 3.2) { this.pos.y = hover; this.vel.y = Math.max(0, this.vel.y); }
    this.group.position.copy(this.pos);
    this.group.rotation.y += dt * 2;
    this.shadow.set(this.pos.x, g, this.pos.z, 0.55, 0.45);
    if (d < 0.9 && Math.abs(pl.pos.y + 1 - this.pos.y) < 1.5) {
      const st = w.stats;
      if (this.kind === 'health') pl.hp = Math.min(st.maxHp, pl.hp + st.maxHp * 0.18);
      else pl.force = Math.min(st.maxForce, pl.force + 35);
      sfx.pickup();
      w.fx.sparkBurst(this.pos, null, 10, this.kind === 'health' ? 0x3dff8a : 0x3aa2ff, 3);
      this.remove();
    }
    if (Math.random() < 0.08) w.fx.ambientMote(this.pos, this.kind === 'health' ? 0x3dff8a : 0x3aa2ff, 0.06);
  }
  remove() {
    this.alive = false;
    this.group.parent?.remove(this.group);
    this.shadow.dispose();
  }
}

export interface WorldOpts {
  groundAt: (x: number, z: number) => number;
  constrain: (p: THREE.Vector3, r: number) => void;
  footColor: number | null;
  /** Optional obstacle avoidance: adjusts a desired XZ direction. */
  steer?: (p: THREE.Vector3, dx: number, dz: number) => [number, number];
}

/** Shared gameplay simulation: player, enemies, projectiles, pickups, hit-stop and time scale. */
export class CombatWorld {
  player: Player;
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  pickups: Pickup[] = [];
  hazards: GasCloud[] = [];
  /** True while a Force-feeding creature is close: Force powers fail and the meter drains. */
  forceSuppressed = false;
  hitstopT = 0;
  slowmo = 1;
  private slowmoT = 0;
  attackTokens = 0;
  inputLocked = false;
  interactAvailable = false;
  groundAt: (x: number, z: number) => number;
  constrain: (p: THREE.Vector3, r: number) => void;
  footColor: number | null;
  steer: (p: THREE.Vector3, dx: number, dz: number) => [number, number];
  bossLights: THREE.PointLight[] = [];
  onPlayerDeath: () => void = () => {};
  onEnemyKilled: (e: Enemy) => void = () => {};
  time = 0;

  constructor(public scene: THREE.Scene, public fx: Effects, public cam: FollowCamera, public hud: HUD, public input: Input, public stats: Stats, player: Player, opts: WorldOpts) {
    this.player = player;
    this.groundAt = opts.groundAt;
    this.constrain = opts.constrain;
    this.footColor = opts.footColor;
    this.steer = opts.steer ?? ((_p, dx, dz) => [dx, dz]);
    player.footColor = opts.footColor;
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xff2020, 0, 7, 2);
      scene.add(l);
      this.bossLights.push(l);
    }
  }

  hitstop(t: number) { this.hitstopT = Math.max(this.hitstopT, t); }
  slowMotion(scale: number, dur: number) { this.slowmo = scale; this.slowmoT = dur; }

  nearestEnemy(p: THREE.Vector3, maxDist: number, yaw?: number, coneDeg = 360): Enemy | null {
    let best: Enemy | null = null, bd = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = distXZ(e.pos, p);
      if (d > maxDist) continue;
      if (yaw !== undefined && coneDeg < 360) {
        const a = Math.abs(angleDiff(yaw, yawTo(e.pos.x - p.x, e.pos.z - p.z)));
        if (a > THREE.MathUtils.degToRad(coneDeg) && d > 1.5) continue;
      }
      const score = d + (e.isBoss ? -2 : 0);
      if (score < bd) { bd = score; best = e; }
    }
    return best;
  }

  spawnGas(pos: THREE.Vector3, r: number, life: number, dps: number) { this.hazards.push(new GasCloud(this, pos.clone(), r, life, dps)); }

  spawnPickup(kind: 'health' | 'force', pos: THREE.Vector3) { this.pickups.push(new Pickup(this, kind, pos)); }

  spawnProjectile(kind: ProjKind, pos: THREE.Vector3, vel: THREE.Vector3, dmg: number, owner: Enemy | null, color?: number) {
    const p = new Projectile(this, kind, pos, vel, dmg, owner, color);
    this.projectiles.push(p);
    return p;
  }

  /** Returns the simulation dt after hit-stop/slow-mo. */
  step(dt: number): number {
    if (this.slowmoT > 0) { this.slowmoT -= dt; if (this.slowmoT <= 0) this.slowmo = 1; }
    if (this.hitstopT > 0) { this.hitstopT -= dt; return dt * 0.04; }
    return dt * this.slowmo;
  }

  update(sdt: number) {
    this.time += sdt;
    this.forceSuppressed = this.enemies.some((e) => e.alive && e.suppressRadius > 0 && distXZ(e.pos, this.player.pos) < e.suppressRadius);
    this.player.update(sdt, this);
    let attackers = 0;
    for (const e of this.enemies) { e.update(sdt, this); if (e.alive && e.holdsToken) attackers++; }
    this.attackTokens = attackers;
    for (const p of this.projectiles) if (p.alive) p.update(sdt, this);
    this.projectiles = this.projectiles.filter((p) => p.alive);
    for (const h of this.hazards) if (h.alive) h.update(sdt);
    this.hazards = this.hazards.filter((h) => h.alive);
    for (const p of this.pickups) if (p.alive) p.update(sdt);
    this.pickups = this.pickups.filter((p) => p.alive);
    this.enemies = this.enemies.filter((e) => !e.removed);
    // keep boss light slots matched to boss sabers
    let li = 0;
    for (const e of this.enemies) {
      const s = e.model.saber;
      if (!s || li >= this.bossLights.length || e.removed) continue;
      const l = this.bossLights[li++];
      s.midPos(l.position);
      l.color.setHex(s.color);
      l.intensity = s.ignition * 3 * s.flicker;
    }
    for (; li < this.bossLights.length; li++) this.bossLights[li].intensity = 0;
  }

  clearCombat() {
    for (const e of this.enemies) e.remove();
    this.enemies = [];
    for (const p of this.projectiles) p.kill();
    this.projectiles = [];
    for (const p of this.pickups) p.remove();
    this.pickups = [];
    for (const h of this.hazards) h.remove();
    this.hazards = [];
    this.forceSuppressed = false;
    this.fx.clear();
    this.attackTokens = 0;
  }
}
