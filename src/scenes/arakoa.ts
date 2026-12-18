import * as THREE from 'three';
import type { Ctx } from './types';
import { Apprentice, Scavenger, Vexion, type Enemy } from '../game/enemy';
import { mulberry32 } from '../core/noise';
import { adobeTex, clothTex, leatherTex, pbr, rustTex, sandTex, sandstoneTex, slateTex, withRepeat } from '../core/textures';
import { markBloom } from '../core/renderer';
import { buildShip, setEngineGlow } from './env';
import { sfx } from '../core/audio';
import { rand } from '../core/math';
import { ZoneLevel } from './level';

const SAND = 0xc9a26e;

/** Chapter I — Arakoa: scavengers, the Sith apprentice and Darth Vexion. */
export class ArakoaScene extends ZoneLevel {
  private apprentice: Apprentice | null = null;
  private vexion: Vexion | null = null;
  private apprenticeCalled = false;
  private ship!: THREE.Group;
  private fire: THREE.Object3D | null = null;
  private holocron: THREE.Object3D | null = null;
  private rockMat: THREE.MeshStandardMaterial;

  constructor(ctx: Ctx) {
    const rockMat = pbr(withRepeat(sandstoneTex(), 2, 2), { color: 0xd8b090, bump: 1.6 });
    super(ctx, 'arakoa', [
      { name: 'Landing Flats', c: [0, 0], r: 24 },
      { name: 'Rakkan Scavenger Camp', c: [16, -72], r: 28 },
      { name: 'Ruins of Kesh-Tal', c: [-6, -150], r: 27, flat: 21 },
      { name: "Vexion's Sanctum", c: [0, -232], r: 30, flat: 23 },
    ], {
      horizon: 0xe6c597, skyTop: 0x5f6c99, skyGround: 0xb08a60, sunDir: new THREE.Vector3(0.55, 0.62, 0.35).normalize(), sunColor: 0xffdcaa, sunIntensity: 3.3,
      hemiSky: 0x8a96c4, hemiGround: 0xb07e58, hemiIntensity: 1.05, fog: 0.0078, bloom: [0.85, 0.45], env: 0.3,
      ground: { set: sandTex(), low: 0xeadcc6, high: 0xd6b09a, deep: 0xb9b4bc, bump: 1.2 },
      rock: rockMat, beaconStone: pbr(withRepeat(sandstoneTex(), 0.5, 1), { color: 0xcbb090, bump: 1 }),
      foot: SAND, ward: 0xff3a1a, wardLabel: 'The Sith ward collapses',
      wall: 13, wallVar: 9, far: 30, undul: 0.9, weather: 'sand',
      start: { pos: new THREE.Vector3(-2, 0, 15), yaw: Math.PI }, seed: 4242,
    });
    this.rockMat = rockMat;
    this.build();
  }

  protected buildProps() {
    this.buildLanding();
    this.buildCamp();
    this.buildRuins();
    this.buildSanctum();
    this.buildBones();
  }

  private buildLanding() {
    const ship = buildShip();
    const x = 10, z = 8;
    ship.position.set(x, this.heightAt(x, z) + 1.95, z);
    ship.rotation.y = -0.6;
    this.ship = ship;
    setEngineGlow(ship, 0.15);
    this.scene.add(ship);
    this.staticBlob(x, this.heightAt(x, z), z, 12);
    this.colliders.push({ x, z, r: 2.4 }, { x: x - 3 * Math.cos(0.6), z: z - 3 * Math.sin(0.6), r: 1.8 }, { x: x + 3 * Math.cos(0.6), z: z + 3 * Math.sin(0.6), r: 1.8 });
    this.crate(3, 10, 0.9, 0.3); this.crate(4.2, 11.2, 0.7, 1.1);
  }

  private buildCamp() {
    const s = this.scene;
    const c = this.zones[1].c;
    // wrecked crawler hull
    const rust = pbr(withRepeat(rustTex(), 3, 2), { color: 0xd0b8a0, metalness: 0.35, bump: 1.2 });
    const hull = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(14, 7, 8), rust);
    body.position.y = 3.2;
    const top = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 6.5), rust);
    top.position.set(-1, 8, 0);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(15, 1.8, 2.2), pbr(withRepeat(rustTex(), 4, 1), { color: 0x6a5a4a, metalness: 0.4 }));
    tread.position.set(0, 0.6, 3.8);
    const tread2 = tread.clone(); tread2.position.z = -3.8;
    hull.add(body, top, tread, tread2);
    hull.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    const hx = c.x + 12, hz = c.y - 4;
    hull.position.set(hx, this.heightAt(hx, hz) - 1.2, hz);
    hull.rotation.set(0.05, -0.9, 0.12);
    s.add(hull);
    this.staticBlob(hx, this.heightAt(hx, hz), hz, 20);
    const dir = new THREE.Vector2(Math.cos(0.9), Math.sin(0.9));
    for (let k = -2; k <= 2; k++) this.colliders.push({ x: hx + dir.x * k * 3, z: hz + dir.y * k * 3, r: 4.2 });
    // tents
    const cloth = pbr(clothTex(), { color: 0xa0643c, side: THREE.DoubleSide, bump: 0.6 });
    const cloth2 = pbr(clothTex(), { color: 0x8a7a5a, side: THREE.DoubleSide, bump: 0.6 });
    const tentPts: [number, number][] = [[-10, 6], [-14, -6], [-4, -14], [6, 14]];
    tentPts.forEach(([dx, dz], i) => {
      const x = c.x + dx, z = c.y + dz;
      const y = this.heightAt(x, z);
      const tent = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3.2, 7, 1, true), i % 2 ? cloth : cloth2);
      tent.position.set(x, y + 1.55, z); tent.rotation.y = rand(0, 3);
      tent.castShadow = true; tent.receiveShadow = true;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), pbr(leatherTex(), { color: 0x5a3c26 }));
      pole.position.set(x, y + 2, z);
      s.add(tent, pole);
      this.staticBlob(x, y, z, 6.5);
      this.colliders.push({ x, z, r: 2.3 });
    });
    // campfire embers (hazard-bright)
    const fx = c.x - 3, fz = c.y + 2;
    const fy = this.heightAt(fx, fz);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), this.rockMat);
      st.position.set(fx + Math.cos(a) * 0.7, fy + 0.1, fz + Math.sin(a) * 0.7);
      st.castShadow = true;
      s.add(st);
    }
    const ember = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.6, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7a1a).multiplyScalar(2), fog: false }));
    ember.position.set(fx, fy + 0.3, fz);
    ember.name = 'fire';
    markBloom(ember);
    s.add(ember);
    this.colliders.push({ x: fx, z: fz, r: 0.9 });
    for (const [dx, dz, r] of [[6, 8, 0.3], [7, 9.3, 1.4], [-8, -2, 0.8], [-6.8, -3, 2.2], [2, -10, 0.2]] as const) this.crate(c.x + dx, c.y + dz, 0.9, r);
    // scrap towers
    for (const [dx, dz] of [[-18, 4], [3, 20]]) {
      const x = c.x + dx, z = c.y + dz, y = this.heightAt(x, z);
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 6, 8), rust);
      tw.position.set(x, y + 3, z); tw.castShadow = true;
      const dish = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 6, 0, Math.PI * 2, 0, 1.2), rust);
      dish.position.set(x, y + 6.2, z); dish.rotation.x = 0.6; dish.castShadow = true;
      s.add(tw, dish);
      this.staticBlob(x, y, z, 2.6);
      this.colliders.push({ x, z, r: 0.9 });
    }
  }

  private buildRuins() {
    const s = this.scene;
    const c = this.zones[2].c;
    const slab = pbr(withRepeat(adobeTex(), 10), { color: 0xd8c0a0, bump: 1.2 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(21, 64), slab);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(c.x, this.heightAt(c.x, c.y) + 0.03, c.y);
    floor.receiveShadow = true;
    s.add(floor);
    const stone = pbr(withRepeat(sandstoneTex(), 1, 2), { color: 0xe0c4a0, bump: 1.4 });
    // two rows of pillars, some broken
    const rnd = mulberry32(5);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        const x = c.x + side * 11, z = c.y + 14 - k * 7;
        const broken = rnd() < 0.4;
        const h = broken ? 2 + rnd() * 3 : 8;
        const y = this.heightAt(x, z);
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, h, 14), stone);
        p.position.set(x, y + h / 2, z);
        p.castShadow = true; p.receiveShadow = true;
        const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 2.1), stone);
        base.position.set(x, y + 0.25, z); base.castShadow = true;
        s.add(p, base);
        if (!broken) {
          const capM = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.6, 2.2), stone);
          capM.position.set(x, y + h + 0.3, z); capM.castShadow = true;
          s.add(capM);
        } else {
          const chunk = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.4, 14), stone);
          chunk.position.set(x + side * -2.2, y + 0.7, z + rnd() * 2 - 1);
          chunk.rotation.set(Math.PI / 2, rnd() * 2, 0);
          chunk.castShadow = true;
          s.add(chunk);
          this.colliders.push({ x: chunk.position.x, z: chunk.position.z, r: 1.1 });
        }
        this.staticBlob(x, y, z, 3.4);
        this.colliders.push({ x, z, r: 1.05 });
      }
    }
    // great arch at the far end
    const ax = c.x, az = c.y - 22;
    const ay = this.heightAt(ax, az);
    for (const sd of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(2.2, 11, 2.2), stone);
      leg.position.set(ax + sd * 5, ay + 5.5, az); leg.castShadow = true; leg.receiveShadow = true;
      s.add(leg);
      this.colliders.push({ x: ax + sd * 5, z: az, r: 1.6 });
    }
    const lint = new THREE.Mesh(new THREE.BoxGeometry(13, 2, 2.6), stone);
    lint.position.set(ax, ay + 12, az); lint.castShadow = true;
    s.add(lint);
    // weathered statue of a robed figure
    const st = new THREE.Mesh(new THREE.CapsuleGeometry(1.1, 4, 6, 12), stone);
    st.position.set(c.x - 16, this.heightAt(c.x - 16, c.y) + 3, c.y);
    st.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 10), stone);
    head.position.copy(st.position).add(new THREE.Vector3(0, 3.6, 0));
    head.castShadow = true;
    s.add(st, head);
    this.colliders.push({ x: c.x - 16, z: c.y, r: 1.6 });
  }

  private buildSanctum() {
    const s = this.scene;
    const c = this.zones[3].c;
    const dark = pbr(withRepeat(slateTex(), 8), { color: 0x6a6680, bump: 1 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(23, 72), dark);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(c.x, this.heightAt(c.x, c.y) + 0.04, c.y);
    floor.receiveShadow = true;
    s.add(floor);
    const obsidian = pbr(withRepeat(slateTex(), 1, 3), { color: 0x3b3a5c, metalness: 0.3, roughness: 0.6, bump: 0.8 });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35;
      const x = c.x + Math.sin(a) * 24, z = c.y + Math.cos(a) * 24;
      if (Math.cos(a) > 0.92) continue; // leave the entrance open
      const y = this.heightAt(x, z);
      const h = 7 + (i % 3) * 2;
      const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1.3, h, 4), obsidian);
      ob.position.set(x, y + h / 2, z); ob.rotation.y = a;
      ob.castShadow = true; ob.receiveShadow = true;
      const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1a1a).multiplyScalar(2.6), fog: false }));
      cr.position.set(x, y + h + 0.8, z); cr.scale.y = 1.7;
      markBloom(cr);
      this.crystals.push(cr);
      s.add(ob, cr);
      this.staticBlob(x, y, z, 3.6);
      this.colliders.push({ x, z, r: 1.2 });
    }
    // altar
    const ay = this.heightAt(c.x, c.y - 14);
    const altar = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 2.2), obsidian);
    altar.position.set(c.x, ay + 0.6, c.y - 14); altar.castShadow = true; altar.receiveShadow = true;
    const holo = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a2a).multiplyScalar(2), fog: false }));
    holo.position.set(c.x, ay + 2.2, c.y - 14);
    holo.name = 'holocron';
    markBloom(holo);
    s.add(altar, holo);
    this.staticBlob(c.x, ay, c.y - 14, 5);
    this.colliders.push({ x: c.x - 1.2, z: c.y - 14, r: 1.3 }, { x: c.x + 1.2, z: c.y - 14, r: 1.3 });
    // inlaid red ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(17.7, 18, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a1a).multiplyScalar(0.8), transparent: true, opacity: 0.7, fog: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(c.x, this.heightAt(c.x, c.y) + 0.06, c.y);
    markBloom(ring);
    s.add(ring);
  }

  private buildBones() {
    // great beast skeleton in the first canyon corridor
    const s = this.scene;
    const bone = pbr(adobeTex(), { color: 0xf0e4cc, roughness: 0.8, bump: 0.5 });
    const a = this.zones[0].c, b = this.zones[1].c;
    const dir = new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
    const base = new THREE.Vector2(a.x + dir.x * 33, a.y + dir.y * 33);
    const yaw = Math.atan2(dir.x, dir.y);
    for (let i = 0; i < 6; i++) {
      const x = base.x + dir.x * i * 1.6 + 3.8 * -dir.y, z = base.y + dir.y * i * 1.6 + 3.8 * dir.x;
      const rib = new THREE.Mesh(new THREE.TorusGeometry(2.6 - Math.abs(i - 2.5) * 0.25, 0.14, 6, 18, Math.PI * 0.85), bone);
      rib.position.set(x, this.heightAt(x, z) - 0.1, z);
      rib.rotation.set(0, yaw + Math.PI / 2, 0.25);
      rib.castShadow = true;
      s.add(rib);
    }
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), bone);
    skull.scale.set(1, 0.7, 1.6);
    const kx = base.x + dir.x * 11 + 3.5 * -dir.y, kz = base.y + dir.y * 11 + 3.5 * dir.x;
    skull.position.set(kx, this.heightAt(kx, kz) + 0.4, kz);
    skull.rotation.y = yaw;
    skull.castShadow = true;
    s.add(skull);
    this.staticBlob(kx, this.heightAt(kx, kz), kz, 3.5);
    this.colliders.push({ x: kx, z: kz, r: 1.3 });
  }

  // ------------------------------------------------------------------ flow
  protected introText() {
    const h = this.ctx.hud;
    h.chapter('Chapter I', 'The Sith of Arakoa');
    h.setObjective('Investigate the landing site', this.zones[0].name);
    this.after(3.5, () => h.say('Master Kesh Varada', 'Arakoa. Vexion\u2019s scavenger clans are near — keep your blade close, Knight.', 5));
  }

  protected activateZone(i: number) {
    this.beginZone(i);
    const h = this.ctx.hud;
    const z = this.zones[i];
    const S = (kind: 'melee' | 'blaster', ang: number, dist: number) => () => { this.spawnAt(i, ang, dist, (p) => new Scavenger(this.scene, p, kind)); };
    const pAng = Math.atan2(this.player.pos.x - z.c.x, this.player.pos.z - z.c.y);
    const far = pAng + Math.PI;
    if (i === 0) {
      this.waves = [() => { [S('melee', far, 12), S('melee', far + 0.6, 13), S('melee', far - 0.6, 13)].forEach((f) => f()); }];
      this.spawnTimer = 5;
      this.after(4.4, () => h.say('', 'Something stirs beneath the dunes…', 2.5));
    } else if (i === 1) {
      this.waves = [
        () => { [S('melee', far, 12), S('melee', far + 0.5, 10), S('melee', far - 0.7, 12), S('blaster', far + 0.3, 20), S('blaster', far - 0.3, 20)].forEach((f) => f()); },
        () => { [S('melee', pAng + 1.6, 14), S('melee', pAng - 1.6, 14), S('blaster', far + 0.6, 20), S('blaster', far - 0.6, 20), S('blaster', far, 22)].forEach((f) => f()); h.say('', 'More Rakkans pour out of the crawler!', 3); },
      ];
      this.spawnTimer = 1.2;
      h.say('Rakkan Scavenger', 'Kreeta! Jedi-scrap! Take the glowstick!', 3, true);
    } else if (i === 2) {
      this.apprenticeCalled = false;
      const ap = new Apprentice(this.scene, new THREE.Vector3(z.c.x, this.heightAt(z.c.x, z.c.y - 12), z.c.y - 12));
      this.apprentice = ap;
      this.world.enemies.push(ap);
      S('blaster', far + 0.5, 18)(); S('blaster', far - 0.5, 18)();
      const quick = this.seen.has('app');
      this.seen.add('app');
      h.say('Vael Morrin', 'A Jedi, alone, so far from the light? My master said you would come crawling.', quick ? 2.2 : 4, true);
      this.after(quick ? 1.6 : 3.6, () => {
        if (!ap.alive) return;
        ap.ignite();
        ap.intro = false;
        h.showBoss(ap.name, 'The Apprentice', 1);
        sfx.bossIntro();
        if (!quick) h.say('Vael Morrin', 'Let us see what the Republic\u2019s finest is worth.', 3, true);
      });
      h.setObjective('Defeat the Sith Apprentice', z.name);
    } else if (i === 3) {
      const vp = new THREE.Vector3(z.c.x, 0, z.c.y - 10);
      vp.y = this.heightAt(vp.x, vp.z);
      const vx = new Vexion(this.scene, vp);
      this.vexion = vx;
      this.world.enemies.push(vx);
      vx.onPhase = (ph) => {
        h.setBoss(vx.hp / vx.maxHp, ph);
        if (ph === 1) { h.toast('Phase II', 'The staff ignites', 2); h.say('Darth Vexion', 'You mistake my patience for weakness.', 3.2, true); }
        if (ph === 2) { h.toast('Phase III', 'The Sanctum awakens', 2); h.say('Darth Vexion', 'Then burn with the rest of your Order!', 3.2, true); }
        this.fx.clear();
      };
      const quick = this.seen.has('vex');
      this.seen.add('vex');
      this.world.inputLocked = true;
      this.player.lock = null;
      const lines = quick ? 2.5 : 7.5;
      this.cine = { pos: vp.clone().add(new THREE.Vector3(3.5, 2.4, 9)), look: vp.clone().add(new THREE.Vector3(0, 1.8, 0)) };
      this.cineLook.copy(this.cam.focus);
      sfx.bossIntro();
      h.setObjective('Defeat Darth Vexion', z.name);
      h.say('Darth Vexion', quick ? 'Again? Your persistence is almost admirable.' : `So the Council sends a lone Knight. ${this.ctx.look.name}, is it? Your Order shines so brightly it cannot see its own shadow.`, quick ? 2.4 : 4.2, true);
      if (!quick) this.after(4.0, () => h.say('Darth Vexion', 'Kneel, and I will make your end quick.', 3, true));
      this.after(lines - 1.2, () => { vx.ignite(); this.cam.shake(0.2); });
      this.after(lines, () => {
        this.cine = null;
        this.world.inputLocked = false;
        vx.intro = false;
        h.showBoss(vx.name, 'Dark Lord of the Sith', 3);
        h.toast('Darth Vexion', 'Dark Lord of the Sith', 2.2);
      });
    }
    this.refreshObjective();
  }

  protected objText(i: number) {
    const alive = this.world.enemies.filter((e) => e.alive).length;
    if (i === 0) return alive ? `Defeat the scavengers (${alive} remaining)` : 'Investigate the landing site';
    if (i === 1) return alive ? `Clear the scavenger camp (${alive} remaining)` : 'Clear the scavenger camp';
    return '';
  }

  protected onEnemyDown(e: Enemy) {
    const h = this.ctx.hud;
    if (e === this.apprentice) {
      this.world.slowMotion(0.35, 1.2);
      h.hideBoss();
      h.say('Vael Morrin', 'Master… forgive… me…', 3, true);
      this.after(1.2, () => this.world.enemies.forEach((x) => x.alive && x !== e && x.die(this.world)));
    }
    if (e === this.vexion) this.victory();
  }

  protected onZoneCleared(i: number) {
    const h = this.ctx.hud;
    const next = ['Follow the canyon to the scavenger camp', 'Head for the ancient ruins', 'Confront Darth Vexion in his Sanctum'][i];
    if (next) h.setObjective(next, this.zones[i].name);
    if (i === 0) this.after(2.6, () => h.say('Master Kesh Varada', 'Those scavengers bore Vexion\u2019s mark. Follow their tracks north.', 4.5));
    if (i === 2) this.after(2.6, () => h.say('Master Tova Lien', 'The apprentice has fallen. Vexion will feel it. Go — now.', 4));
  }

  protected resetEncounter() {
    this.apprentice = null;
    this.vexion = null;
  }

  protected currentBoss() {
    if (this.vexion?.alive && !this.vexion.intro) return { e: this.vexion, phase: this.vexion.phaseIndex };
    if (this.apprentice?.alive && !this.apprentice.intro) return { e: this.apprentice as Enemy, phase: 0 };
    return null;
  }

  private victory() {
    if (this.finished) return;
    this.finished = true;
    const h = this.ctx.hud;
    this.world.slowMotion(0.25, 2.5);
    h.hideBoss();
    this.cam.shake(0.6);
    h.say('Darth Vexion', 'The light… was never… yours alone…', 4, true);
    const vx = this.vexion!;
    this.after(0.4, () => { this.fx.ring(vx.pos.clone().setY(vx.pos.y + 1), 0xff3020, 0.5, 14, 1.2, 0.8); sfx.explode(); });
    this.crystals.forEach((c) => ((c.material as THREE.MeshBasicMaterial).color.set(0x3aa2ff).multiplyScalar(1.5)));
    this.after(4.6, () => h.say('Grand Master Ilun Sarrow', `Well done, ${this.ctx.look.name}. But there is no time to rest — the Nihil have struck the hyperlanes.`, 4.5));
    this.after(9.2, () => h.say('Grand Master Ilun Sarrow', 'A medical convoy is under attack near the Kur Nebula. Take your ship. Go.', 4));
    this.after(13.4, () => this.chapterComplete('Darth Vexion has fallen', 'The Light Endures',
      `Arakoa is free. But beyond the Outer Rim, a storm is gathering: the <b>Nihil</b>.`,
      'Continue to Chapter II', () => {
        this.ctx.travel = { from: 'arakoa', to: null, next: 'space', fromCaption: ['Arakoa', 'Leaving the Outer Rim'], toCaption: ['', ''] };
        this.ctx.goto('travel');
      }));
  }

  protected levelUpdate(dt: number) {
    const ap = this.apprentice;
    if (ap && ap.alive && !this.apprenticeCalled && ap.hp < ap.maxHp * 0.5) {
      this.apprenticeCalled = true;
      this.ctx.hud.say('Vael Morrin', 'Rakkans — to me!', 2.5, true);
      for (const a of [0.8, -0.8]) this.spawnAt(2, a, 16, (p) => new Scavenger(this.scene, p, 'melee'));
    }
    const fire = this.fire ??= this.scene.getObjectByName('fire') ?? null;
    if (fire) {
      fire.scale.y = 1 + Math.sin(this.t * 13) * 0.15;
      if (Math.random() < 0.5) this.fx.glow.emit({ pos: fire.position.clone().add(new THREE.Vector3(rand(-0.2, 0.2), 0.2, rand(-0.2, 0.2))), vel: new THREE.Vector3(rand(-0.2, 0.2), rand(1, 2), rand(-0.2, 0.2)), life: rand(0.4, 0.9), size: rand(0.06, 0.14), color: new THREE.Color(0xff8a2a).multiplyScalar(1.8), drag: 0.6 });
    }
    const holo = this.holocron ??= this.scene.getObjectByName('holocron') ?? null;
    if (holo) { holo.rotation.y += dt; holo.position.y += Math.sin(this.t * 2) * 0.003; }
  }
}
