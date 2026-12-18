import * as THREE from 'three';
import type { Ctx } from './types';
import { ZoneLevel } from './level';
import { NihilRaider, Nameless, type RaiderKind } from '../game/nihil';
import type { Enemy } from '../game/enemy';
import { mulberry32 } from '../core/noise';
import { goldTex, leatherTex, mossTex, pbr, slateTex, withRepeat } from '../core/textures';
import { markBloom } from '../core/renderer';
import { buildShip, setEngineGlow } from './env';
import { sfx } from '../core/audio';
import { rand } from '../core/math';
import { NIHIL_MATS, PropBatch, barricade, gasCanisters, nihilBanner } from './nihilProps';

const MUD = 0x5e5a48;

/** Chapter III — Ithera: rain, an overrun Republic outpost, and the Nameless. */
export class ItheraScene extends ZoneLevel {
  private beast: Nameless | null = null;
  private calledHelp = false;
  private batch = new PropBatch();
  private mats = NIHIL_MATS();
  private cage: THREE.Group | null = null;

  constructor(ctx: Ctx) {
    const rock = pbr(withRepeat(slateTex(), 2, 2), { color: 0x74786e, roughness: 0.85, bump: 1.4 });
    super(ctx, 'ithera', [
      { name: 'Rainfall Ridge', c: [0, 0], r: 22 },
      { name: 'Outpost Kaleth', c: [-20, -70], r: 28, flat: 19 },
      { name: 'The Drowned Grove', c: [8, -150], r: 30 },
    ], {
      horizon: 0x8a9c9a, skyTop: 0x4a5a66, skyGround: 0x4a5240, sunDir: new THREE.Vector3(0.3, 0.75, 0.4).normalize(), sunColor: 0xe6ecdf, sunIntensity: 1.9,
      hemiSky: 0x9fb4b8, hemiGround: 0x3a4030, hemiIntensity: 1.25, fog: 0.0125, bloom: [0.8, 0.45], env: 0.35,
      ground: { set: mossTex(), low: 0xe8ecdc, high: 0xc4ccbc, deep: 0xb0b8bc, bump: 1.1 },
      rock, beaconStone: pbr(slateTex(), { color: 0x8a8e86, bump: 1 }),
      foot: MUD, ward: 0xff3a6a, wardLabel: 'The Nihil barrier fails',
      wall: 15, wallVar: 8, far: 42, undul: 0.7, weather: 'rain',
      start: { pos: new THREE.Vector3(0, 0, 12), yaw: Math.PI }, seed: 911,
    });
    this.build();
  }

  // ------------------------------------------------------------------ scenery
  private tree(x: number, z: number, h: number, collide: boolean) {
    const bark = this.barkMat, leaf = this.leafMat;
    const y = this.heightAt(x, z);
    const base = new THREE.Vector3(x, y, z);
    const lathe = new THREE.LatheGeometry([[0.9, 0], [0.55, 0.6], [0.45, h * 0.5], [0.32, h]].map(([r, yy]) => new THREE.Vector2(r * (h / 14), yy)), 10);
    this.batch.add(lathe, bark, base.clone().add(new THREE.Vector3(0, -0.3, 0)));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rand(0, 1);
      this.batch.add(new THREE.CylinderGeometry(0.08, 0.28, 2.2, 6), bark, base.clone().add(new THREE.Vector3(Math.sin(a) * 0.8, 0.5, Math.cos(a) * 0.8)), new THREE.Euler(Math.cos(a) * 0.9, 0, -Math.sin(a) * 0.9));
    }
    for (let i = 0; i < 6; i++) {
      const a = rand(0, Math.PI * 2), r = rand(0.5, 3.2);
      const s = rand(2.2, 3.6) * (h / 14);
      this.batch.add(new THREE.IcosahedronGeometry(1, 1), leaf, base.clone().add(new THREE.Vector3(Math.sin(a) * r, h + rand(-1, 1.5), Math.cos(a) * r)), new THREE.Euler(rand(0, 3), rand(0, 3), 0), new THREE.Vector3(s * 1.2, s * 0.6, s * 1.2));
    }
    if (collide) { this.colliders.push({ x, z, r: 0.9 }); this.staticBlob(x, y, z, 4.5); }
  }
  private barkMat = pbr(leatherTex(), { color: 0x4a4038, roughness: 0.9, bump: 2 });
  private leafMat = pbr(mossTex(), { color: 0x6a8a5a, roughness: 0.8, bump: 1 });

  private fern(x: number, z: number) {
    const y = this.heightAt(x, z);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand(0, 0.6);
      this.batch.add(new THREE.ConeGeometry(0.12, 1.1, 4), this.leafMat, new THREE.Vector3(x + Math.sin(a) * 0.3, y + 0.35, z + Math.cos(a) * 0.3), new THREE.Euler(Math.cos(a) * 0.9, 0, -Math.sin(a) * 0.9), new THREE.Vector3(1, 1, 0.3));
    }
  }

  protected buildProps() {
    const rnd = mulberry32(77);
    const b = this.bounds();
    // forest on the slopes, a few trunks inside the play space
    for (let i = 0; i < 900; i++) {
      const x = b.minX - 50 + rnd() * (b.maxX - b.minX + 100), z = b.minZ - 50 + rnd() * (b.maxZ - b.minZ + 100);
      const d = this.sdf(x, z);
      if (d < 1 || d > 40) continue;
      if (rnd() < 0.55) this.tree(x, z, 10 + rnd() * 12, false);
    }
    for (let i = 0; i < 160; i++) {
      const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
      const d = this.sdf(x, z);
      if (d > -1 || d < -8) continue;
      this.fern(x, z);
    }
    for (const [x, z] of [[-10, 2], [12, -4], [-36, -60], [-4, -84], [-16, -140], [26, -160], [0, -172], [20, -128]]) this.tree(x, z, 13, true);

    // zone 0: your ship on the ridge
    const ship = buildShip();
    const sy = this.heightAt(9, 6);
    ship.position.set(9, sy + 1.95, 6);
    ship.rotation.y = -0.5;
    setEngineGlow(ship, 0.15);
    this.scene.add(ship);
    this.staticBlob(9, sy, 6, 12);
    this.colliders.push({ x: 9, z: 6, r: 2.4 }, { x: 6.4, z: 4.6, r: 1.8 }, { x: 11.6, z: 7.4, r: 1.8 });

    // zone 1: Republic outpost — landing pad, hab modules, comm tower, Nihil barricades
    const c1 = this.zones[1].c;
    const pad = new THREE.Mesh(new THREE.CircleGeometry(19, 64), pbr(withRepeat(slateTex(), 6), { color: 0xa0a4a8, bump: 0.6 }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(c1.x, this.heightAt(c1.x, c1.y) + 0.04, c1.y);
    pad.receiveShadow = true;
    this.scene.add(pad);
    const goldM = pbr(goldTex(), { color: 0xd0aa58, metalness: 1, roughness: 0.45 });
    const habs: [number, number, number, boolean][] = [[-11, -8, 0.4, false], [-12, 6, -0.3, true], [10, 10, 1.2, false]];
    for (const [dx, dz, yaw, broken] of habs) {
      const p = new THREE.Vector3(c1.x + dx, this.heightAt(c1.x + dx, c1.y + dz) + 1.3, c1.y + dz);
      const g = new THREE.CapsuleGeometry(1.4, broken ? 3 : 5, 6, 16);
      this.batch.add(g, this.mats.hull, p, new THREE.Euler(0, yaw, Math.PI / 2));
      this.batch.add(new THREE.TorusGeometry(1.42, 0.06, 6, 24), goldM, p, new THREE.Euler(0, yaw + Math.PI / 2, 0));
      this.staticBlob(p.x, p.y - 1.3, p.z, 8);
      const L = broken ? 2.2 : 3.2;
      for (const s of [-1, 0, 1]) this.colliders.push({ x: p.x + Math.cos(yaw) * L * s * 0.8, z: p.z - Math.sin(yaw) * L * s * 0.8, r: 1.5 });
    }
    const dome = new THREE.Vector3(c1.x + 4, this.heightAt(c1.x + 4, c1.y - 13), c1.y - 13);
    this.batch.add(new THREE.SphereGeometry(3.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.mats.hull, dome);
    this.colliders.push({ x: dome.x, z: dome.z, r: 3.2 });
    this.staticBlob(dome.x, dome.y, dome.z, 8);
    const tower = new THREE.Vector3(c1.x - 2, this.heightAt(c1.x - 2, c1.y + 14), c1.y + 14);
    this.batch.add(new THREE.CylinderGeometry(0.2, 0.35, 9, 8), this.mats.hull, tower.clone().add(new THREE.Vector3(0, 4.5, 0)));
    this.batch.add(new THREE.SphereGeometry(1.4, 16, 8, 0, Math.PI * 2, 0, 1.2), this.mats.hull, tower.clone().add(new THREE.Vector3(0, 9, 0.3)), new THREE.Euler(0.7, 0, 0));
    this.colliders.push({ x: tower.x, z: tower.z, r: 0.6 });
    this.beaconLight = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3a3a).multiplyScalar(2.5), fog: false }));
    this.beaconLight.position.copy(tower).add(new THREE.Vector3(0, 9.3, 0));
    markBloom(this.beaconLight);
    this.scene.add(this.beaconLight);
    for (const [dx, dz, yaw] of [[6, -2, 0.3], [-4, 10, 1.4], [12, -6, -0.8]] as const) {
      const p = new THREE.Vector3(c1.x + dx, 0, c1.y + dz); p.y = this.heightAt(p.x, p.z);
      barricade(this.batch, this.mats, p, yaw, 4.2);
      for (let k = -1; k <= 1; k++) this.colliders.push({ x: p.x + Math.cos(yaw) * k * 1.4, z: p.z - Math.sin(yaw) * k * 1.4, r: 0.8 });
    }
    for (const [dx, dz] of [[-6, -14], [14, 4]]) {
      const p = new THREE.Vector3(c1.x + dx, 0, c1.y + dz); p.y = this.heightAt(p.x, p.z);
      gasCanisters(this.scene, this.batch, this.mats, p, 3);
      this.colliders.push({ x: p.x, z: p.z, r: 1.2 });
    }
    for (const [dx, dz, yaw] of [[-17, -4, 1.2], [3, 17, 0], [16, -12, -1]] as const) {
      const p = new THREE.Vector3(c1.x + dx, 0, c1.y + dz); p.y = this.heightAt(p.x, p.z);
      nihilBanner(this.batch, this.mats, p, yaw);
    }
    for (const [dx, dz, r] of [[8, 14, 0.3], [9.2, 15.2, 1.1], [-14, 12, 0.7]] as const) this.crate(c1.x + dx, c1.y + dz, 0.9, r, 0x9aa0a8);

    // zone 2: the drowned grove — dark pools, a broken cage
    const c2 = this.zones[2].c;
    const water = new THREE.MeshStandardMaterial({ color: 0x1e2a2c, roughness: 0.06, metalness: 0.4, transparent: true, opacity: 0.85 });
    for (const [dx, dz, r] of [[-12, 6, 6], [10, -8, 5], [-4, -16, 4.5], [14, 12, 4]]) {
      const x = c2.x + dx, z = c2.y + dz;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(r, 32), water);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, this.heightAt(x, z) + 0.12, z);
      this.scene.add(pool);
    }
    const cage = new THREE.Group();
    const cy = this.heightAt(c2.x, c2.y - 20);
    cage.position.set(c2.x, cy, c2.y - 20);
    const bar = this.mats.patch;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const bent = i % 5 === 0;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5, 6), bar);
      m.position.set(Math.sin(a) * 3, 2.5, Math.cos(a) * 3);
      if (bent) m.rotation.set(Math.cos(a) * 0.6, 0, -Math.sin(a) * 0.6);
      m.castShadow = true;
      cage.add(m);
    }
    const ringTop = new THREE.Mesh(new THREE.TorusGeometry(3, 0.15, 6, 28), bar);
    ringTop.rotation.x = Math.PI / 2; ringTop.position.y = 5; ringTop.castShadow = true;
    cage.add(ringTop);
    this.scene.add(cage);
    this.cage = cage;
    this.staticBlob(cage.position.x, cy, cage.position.z, 8);
    for (const [dx, dz, yaw] of [[-14, -14, 0.8], [16, -16, -0.7]] as const) {
      const p = new THREE.Vector3(c2.x + dx, 0, c2.y + dz); p.y = this.heightAt(p.x, p.z);
      nihilBanner(this.batch, this.mats, p, yaw);
    }

    this.batch.flush(this.scene);
  }
  private beaconLight: THREE.Mesh | null = null;

  // ------------------------------------------------------------------ flow
  protected introText() {
    const h = this.ctx.hud;
    h.chapter('Chapter III', 'The Nameless');
    h.setObjective('Find Outpost Kaleth', this.zones[0].name);
    this.after(3.2, () => h.say('Master Kesh Varada', 'Ithera. The nav-log you pulled led here — and Outpost Kaleth went silent three days ago.', 5));
  }

  private raider(i: number, kind: RaiderKind, ang: number, dist: number) {
    return () => { this.spawnAt(i, ang, dist, (p) => new NihilRaider(this.scene, p, kind)); };
  }

  protected activateZone(i: number) {
    this.beginZone(i);
    const h = this.ctx.hud;
    const z = this.zones[i];
    const pAng = Math.atan2(this.player.pos.x - z.c.x, this.player.pos.z - z.c.y);
    const far = pAng + Math.PI;
    const R = (k: RaiderKind, a: number, d: number) => this.raider(i, k, a, d);
    if (i === 0) {
      this.waves = [() => [R('reaver', far, 10), R('reaver', far + 0.7, 11), R('striker', far - 0.5, 16), R('striker', far + 0.4, 17)].forEach((f) => f())];
      this.spawnTimer = 4;
      this.after(3.2, () => h.say('Nihil Strike', 'A Jedi! The Eye pays triple for your kind!', 3, true));
    } else if (i === 1) {
      this.waves = [
        () => [R('striker', far, 14), R('striker', far + 0.5, 16), R('gasser', far - 0.6, 15), R('reaver', far + 0.2, 9), R('reaver', far - 0.3, 10)].forEach((f) => f()),
        () => { [R('reaver', pAng + 1.5, 12), R('reaver', pAng - 1.5, 12), R('gasser', far + 0.5, 16), R('gasser', far - 0.5, 16), R('striker', far, 18)].forEach((f) => f()); h.say('Nihil Strike', 'Burn it all! Leave nothing for the Republic!', 3, true); },
      ];
      this.spawnTimer = 1.4;
      h.say('', 'The outpost is overrun. Nihil gas hangs over the landing pad.', 3.5);
    } else if (i === 2) {
      const pos = new THREE.Vector3(z.c.x, 0, z.c.y - 20); pos.y = this.heightAt(pos.x, pos.z);
      const beast = new Nameless(this.scene, pos);
      beast.yaw = 0;
      this.beast = beast;
      this.calledHelp = false;
      this.world.enemies.push(beast);
      const quick = this.seen.has('nameless');
      this.seen.add('nameless');
      this.world.inputLocked = true;
      this.player.lock = null;
      this.cine = { pos: pos.clone().add(new THREE.Vector3(4, 3, 11)), look: pos.clone().add(new THREE.Vector3(0, 1.6, 0)) };
      this.cineLook.copy(this.cam.focus);
      sfx.growl();
      h.setObjective('Survive the Nameless', z.name);
      if (!quick) {
        h.say('Nihil (comm)', 'You want the Jedi? Then let it feed.', 3.5, true);
        this.after(3.6, () => { sfx.screech(); this.cam.shake(0.5); beast.model.play('scream', 1.4); h.say('', 'Your connection to the Force recoils from the thing in the cage.', 3.5); });
      }
      const lines = quick ? 1.8 : 7.4;
      this.after(lines - 1.2, () => { if (this.cage) this.cage.visible = false; this.fx.sandPuff(pos, 40, 3, MUD); sfx.slam(); });
      this.after(lines, () => {
        this.cine = null;
        this.world.inputLocked = false;
        beast.intro = false;
        h.showBoss('The Nameless', 'Force-feeding Horror', 1);
        h.toast('The Nameless', 'Your Force powers fail near it — trust your blade', 3.2);
      });
    }
    this.refreshObjective();
  }

  protected objText(i: number) {
    const alive = this.world.enemies.filter((e) => e.alive).length;
    if (i === 0) return alive ? `Defeat the Nihil ambush (${alive} remaining)` : 'Find Outpost Kaleth';
    if (i === 1) return alive ? `Retake Outpost Kaleth (${alive} remaining)` : 'Retake Outpost Kaleth';
    return '';
  }

  protected onZoneCleared(i: number) {
    const h = this.ctx.hud;
    if (i === 0) { h.setObjective('Follow the ridge down to the outpost', this.zones[0].name); this.after(2.4, () => h.say('Master Kesh Varada', 'Nihil this far into the Republic... they came through a Path. Be careful.', 4)); }
    if (i === 1) {
      h.setObjective('Search the drowned grove', this.zones[1].name);
      this.after(2.2, () => h.say('Outpost log', '"…they brought something in a cage. Our Jedi went pale. Said the Force just… went quiet…"', 5.5));
    }
  }

  protected onEnemyDown(e: Enemy) {
    if (e !== this.beast || this.finished) return;
    this.finished = true;
    const h = this.ctx.hud;
    h.hideBoss();
    this.world.slowMotion(0.3, 2);
    this.cam.shake(0.6);
    sfx.screech();
    this.after(1.4, () => this.world.enemies.forEach((x) => x.alive && x.die(this.world)));
    this.after(3, () => h.say('', 'Among the Nihil supplies, a data-spike still blinks.', 3.5));
    this.after(6.8, () => h.say('Grand Master Ilun Sarrow', 'Vashka. That is where the Paths converge — and where Marchion Ro waits. End this, Knight.', 5));
    this.after(12.2, () => this.chapterComplete('The Nameless is slain', 'A Quiet Victory',
      'The creature is dead, but the Nihil\u2019s storm still rages. The data-spike names their master: <b>Marchion Ro, the Eye of the Nihil</b>.',
      'Continue to Chapter IV', () => {
        this.ctx.travel = { from: 'ithera', to: 'vashka', next: 'vashka', fromCaption: ['Ithera', 'Following the Path'], toCaption: ['Vashka', 'The Eye of the Storm'] };
        this.ctx.goto('travel');
      }));
  }

  protected resetEncounter() {
    this.beast = null;
    if (this.cage) this.cage.visible = true;
  }

  protected currentBoss() {
    return this.beast?.alive && !this.beast.intro ? { e: this.beast as Enemy, phase: 0 } : null;
  }

  protected levelUpdate(_dt: number) {
    const b = this.beast;
    if (b && b.alive && !this.calledHelp && b.hp < b.maxHp * 0.5) {
      this.calledHelp = true;
      this.ctx.hud.say('Nihil Strike', 'Keep the Jedi busy while it feeds!', 3, true);
      for (const a of [1.2, -1.2]) this.spawnAt(2, a, 20, (p) => new NihilRaider(this.scene, p, 'reaver'));
    }
    if (this.beaconLight) this.beaconLight.visible = Math.sin(this.t * 4) > 0;
  }
}
