import * as THREE from 'three';
import type { Ctx } from './types';
import { ZoneLevel } from './level';
import { MarchionRo, NihilRaider, TempestRunner, type RaiderKind } from '../game/nihil';
import type { Enemy } from '../game/enemy';
import { mulberry32 } from '../core/noise';
import { basaltTex, emberTex, goldTex, pbr, slateTex, withRepeat } from '../core/textures';
import { markBloom } from '../core/renderer';
import { buildShip, setEngineGlow } from './env';
import { sfx } from '../core/audio';
import { rand } from '../core/math';
import { clearProgress } from '../game/save';
import { NIHIL_MATS, PropBatch, barricade, gasCanisters, nihilBanner } from './nihilProps';

const ASH = 0x6a6462;

/** Chapter IV — Vashka: the Nihil's Path-engine world and the Eye himself. */
export class VashkaScene extends ZoneLevel {
  private runner: TempestRunner | null = null;
  private ro: MarchionRo | null = null;
  private batch = new PropBatch();
  private mats = NIHIL_MATS();
  private rings: THREE.Object3D[] = [];
  private lava: THREE.Mesh[] = [];

  constructor(ctx: Ctx) {
    const rock = pbr(withRepeat(basaltTex(), 2, 2), { color: 0x9a9294, roughness: 0.9, bump: 1.6 });
    super(ctx, 'vashka', [
      { name: 'Ashfall Landing', c: [0, 0], r: 22 },
      { name: 'Path Engine Yards', c: [24, -72], r: 30 },
      { name: "The Storm's Edge", c: [-4, -150], r: 26, flat: 18 },
      { name: "The Eye's Throne", c: [6, -232], r: 32, flat: 24 },
    ], {
      horizon: 0x76605a, skyTop: 0x2a2432, skyGround: 0x3a2e2e, sunDir: new THREE.Vector3(-0.45, 0.55, 0.3).normalize(), sunColor: 0xffae80, sunIntensity: 3.0,
      hemiSky: 0x8a7a92, hemiGround: 0x4a3430, hemiIntensity: 1.45, fog: 0.0095, bloom: [0.9, 0.45], env: 0.42,
      ground: { set: basaltTex(), low: 0xf0e8e4, high: 0xc8c0be, deep: 0xb8a8a0, bump: 1.3, emissiveMap: emberTex(), emissive: 0xff7a3a },
      rock, beaconStone: pbr(basaltTex(), { color: 0x9a9294, bump: 1 }),
      foot: ASH, ward: 0xff3a6a, wardLabel: 'The Nihil barrier fails',
      wall: 16, wallVar: 10, far: 46, undul: 0.8, weather: 'ash',
      start: { pos: new THREE.Vector3(-2, 0, 13), yaw: Math.PI }, seed: 3131,
    });
    this.build();
  }

  protected buildProps() {
    const rnd = mulberry32(55);
    const b = this.bounds();
    const basalt = this.theme.rock;
    // jagged basalt spires on the slopes
    for (let i = 0; i < 260; i++) {
      const x = b.minX - 40 + rnd() * (b.maxX - b.minX + 80), z = b.minZ - 40 + rnd() * (b.maxZ - b.minZ + 80);
      const d = this.sdf(x, z);
      if (d < 4 || d > 30) continue;
      const h = 4 + rnd() * 14;
      this.batch.add(new THREE.CylinderGeometry(0.1, 0.6 + rnd() * 1.4, h, 5 + Math.floor(rnd() * 3)), basalt, new THREE.Vector3(x, this.heightAt(x, z) + h / 2 - 0.5, z), new THREE.Euler(rnd() * 0.25, rnd() * 3, rnd() * 0.25));
    }
    // lava rivers beyond the walkable area (hazard glow)
    const lavaM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a1a).multiplyScalar(1.3), fog: true });
    for (let i = 0; i < 18; i++) {
      const x = b.minX - 60 + rnd() * (b.maxX - b.minX + 120), z = b.minZ - 60 + rnd() * (b.maxZ - b.minZ + 120);
      const d = this.sdf(x, z);
      if (d < 22 || d > 70) continue;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(4 + rnd() * 9, 24), lavaM);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, this.heightAt(x, z) + 0.4, z);
      markBloom(pool);
      this.scene.add(pool);
      this.lava.push(pool);
    }

    // zone 0: your ship in the ashfall
    const ship = buildShip();
    const sy = this.heightAt(9, 6);
    ship.position.set(9, sy + 1.95, 6);
    ship.rotation.y = -0.4;
    setEngineGlow(ship, 0.2);
    this.scene.add(ship);
    this.staticBlob(9, sy, 6, 12);
    this.colliders.push({ x: 9, z: 6, r: 2.4 }, { x: 6.4, z: 4.8, r: 1.8 }, { x: 11.6, z: 7.2, r: 1.8 });

    // zone 1: Path engine yards — huge patchwork rings, containers, a landed Nihil cloud-ship hull
    const c1 = this.zones[1].c;
    const coreM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3a6a).multiplyScalar(1.6), fog: false });
    for (const [dx, dz, yaw, s] of [[-12, -14, 0.5, 1], [14, 8, -0.4, 0.8]] as const) {
      const x = c1.x + dx, z = c1.y + dz, y = this.heightAt(x, z);
      const ring = new THREE.Group();
      const torus = new THREE.Mesh(new THREE.TorusGeometry(6 * s, 0.9 * s, 10, 36), this.mats.patch);
      torus.castShadow = true; torus.receiveShadow = true;
      ring.add(torus);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const node = new THREE.Mesh(new THREE.BoxGeometry(0.5 * s, 0.5 * s, 1.4 * s), coreM);
        node.position.set(Math.cos(a) * 6 * s, Math.sin(a) * 6 * s, 0);
        node.rotation.z = a;
        markBloom(node);
        ring.add(node);
      }
      ring.position.set(x, y + 6 * s + 0.2, z);
      ring.rotation.y = yaw;
      this.scene.add(ring);
      this.rings.push(ring);
      for (const sd of [-1, 1]) {
        const lx = x + Math.cos(yaw) * 5.5 * s * sd, lz = z - Math.sin(yaw) * 5.5 * s * sd;
        this.batch.add(new THREE.BoxGeometry(1.2, 4, 1.2), this.mats.patch, new THREE.Vector3(lx, this.heightAt(lx, lz) + 2, lz), new THREE.Euler(0, yaw, 0));
        this.colliders.push({ x: lx, z: lz, r: 1.0 });
        this.staticBlob(lx, this.heightAt(lx, lz), lz, 3);
      }
    }
    for (const [dx, dz, yaw] of [[4, -18, 0.2], [-16, 8, 1.3], [8, 18, -0.6], [-4, 2, 0.9]] as const) {
      const x = c1.x + dx, z = c1.y + dz, y = this.heightAt(x, z);
      this.batch.add(new THREE.BoxGeometry(5.5, 2.6, 2.4), this.mats.patch, new THREE.Vector3(x, y + 1.3, z), new THREE.Euler(0, yaw, 0));
      this.staticBlob(x, y, z, 6);
      for (const k of [-1, 0, 1]) this.colliders.push({ x: x + Math.cos(yaw) * k * 1.9, z: z - Math.sin(yaw) * k * 1.9, r: 1.3 });
    }
    for (const [dx, dz] of [[-20, -4], [18, -10]]) { const p = new THREE.Vector3(c1.x + dx, 0, c1.y + dz); p.y = this.heightAt(p.x, p.z); gasCanisters(this.scene, this.batch, this.mats, p, 4); this.colliders.push({ x: p.x, z: p.z, r: 1.5 }); }
    for (const [dx, dz, yaw] of [[-22, 14, 0.9], [22, 16, -0.9], [0, -26, 0]] as const) { const p = new THREE.Vector3(c1.x + dx, 0, c1.y + dz); p.y = this.heightAt(p.x, p.z); nihilBanner(this.batch, this.mats, p, yaw); }

    // zone 2: storm's edge — slab floor with barricades
    const c2 = this.zones[2].c;
    const slab = new THREE.Mesh(new THREE.CircleGeometry(18, 64), pbr(withRepeat(slateTex(), 6), { color: 0x5a5458, bump: 0.8 }));
    slab.rotation.x = -Math.PI / 2;
    slab.position.set(c2.x, this.heightAt(c2.x, c2.y) + 0.04, c2.y);
    slab.receiveShadow = true;
    this.scene.add(slab);
    for (const [dx, dz, yaw] of [[-11, 6, 1.1], [11, 4, -1.1], [0, -13, 0]] as const) {
      const p = new THREE.Vector3(c2.x + dx, 0, c2.y + dz); p.y = this.heightAt(p.x, p.z);
      barricade(this.batch, this.mats, p, yaw, 4.4);
      for (let k = -1; k <= 1; k++) this.colliders.push({ x: p.x + Math.cos(yaw) * k * 1.4, z: p.z - Math.sin(yaw) * k * 1.4, r: 0.8 });
    }

    // zone 3: the Eye's throne — obsidian dais with an inlaid eye
    const c3 = this.zones[3].c;
    const ty = this.heightAt(c3.x, c3.y);
    const obs = pbr(withRepeat(basaltTex(), 8), { color: 0x2c282c, metalness: 0.2, roughness: 0.7, bump: 0.8 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(24, 72), obs);
    floor.rotation.x = -Math.PI / 2; floor.position.set(c3.x, ty + 0.05, c3.y); floor.receiveShadow = true;
    this.scene.add(floor);
    const gold = pbr(goldTex(), { color: 0xc89a4a, metalness: 1, roughness: 0.5 });
    for (const [r, w] of [[22, 0.18], [12, 0.12]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - w, r, 96), gold);
      ring.rotation.x = -Math.PI / 2; ring.position.set(c3.x, ty + 0.07, c3.y);
      this.scene.add(ring);
    }
    const eye = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a20).multiplyScalar(0.9), fog: false }));
    eye.rotation.x = -Math.PI / 2; eye.position.set(c3.x, ty + 0.08, c3.y);
    markBloom(eye);
    this.scene.add(eye);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const x = c3.x + Math.sin(a) * 26, z = c3.y + Math.cos(a) * 26;
      if (Math.cos(a) > 0.85) continue;
      const y = this.heightAt(x, z);
      this.batch.add(new THREE.CylinderGeometry(0.4, 1.4, 12, 6), obs, new THREE.Vector3(x, y + 6, z));
      const brazier = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3a6a).multiplyScalar(2.2), fog: false }));
      brazier.position.set(x, y + 12.8, z); brazier.scale.y = 1.6;
      markBloom(brazier);
      this.crystals.push(brazier);
      this.scene.add(brazier);
      this.colliders.push({ x, z, r: 1.4 });
    }
    const tx = c3.x, tz = c3.y - 26;
    this.batch.add(new THREE.BoxGeometry(6, 1.2, 3), obs, new THREE.Vector3(tx, this.heightAt(tx, tz) + 0.6, tz));
    this.batch.add(new THREE.BoxGeometry(2.2, 6, 0.8), obs, new THREE.Vector3(tx, this.heightAt(tx, tz) + 3.5, tz - 1));
    for (const sd of [-1, 1]) { const p = new THREE.Vector3(c3.x + sd * 9, 0, c3.y - 22); p.y = this.heightAt(p.x, p.z); nihilBanner(this.batch, this.mats, p, sd * 0.4); }
    this.batch.flush(this.scene);
  }

  // ------------------------------------------------------------------ flow
  protected introText() {
    const h = this.ctx.hud;
    h.chapter('Chapter IV', 'The Eye of the Nihil');
    h.setObjective('Push into the Path engine yards', this.zones[0].name);
    this.after(3.2, () => h.say('Grand Master Ilun Sarrow', 'Vashka. Every Path the Nihil fly runs through this world. Break it, and the storm breaks with it.', 5));
  }

  protected activateZone(i: number) {
    this.beginZone(i);
    const h = this.ctx.hud;
    const z = this.zones[i];
    const pAng = Math.atan2(this.player.pos.x - z.c.x, this.player.pos.z - z.c.y);
    const far = pAng + Math.PI;
    const R = (k: RaiderKind, a: number, d: number) => () => { this.spawnAt(i, a, d, (p) => new NihilRaider(this.scene, p, k)); };
    if (i === 0) {
      this.waves = [() => [R('striker', far, 14), R('striker', far + 0.5, 15), R('gasser', far - 0.5, 14), R('reaver', far + 0.2, 9)].forEach((f) => f())];
      this.spawnTimer = 3.5;
      this.after(3, () => h.say('Nihil Strike', 'The Eye said you\u2019d come. He\u2019s ready for you, Jedi.', 3, true));
    } else if (i === 1) {
      this.waves = [
        () => [R('reaver', far, 10), R('reaver', far + 0.6, 11), R('striker', far - 0.4, 18), R('striker', far + 0.3, 19), R('gasser', far, 16)].forEach((f) => f()),
        () => { [R('gasser', pAng + 1.4, 16), R('gasser', pAng - 1.4, 16), R('reaver', far, 10), R('striker', far + 0.6, 18), R('striker', far - 0.6, 18)].forEach((f) => f()); h.say('', 'Raiders drop from the Path rings!', 3); },
        () => [R('reaver', pAng + 0.9, 10), R('reaver', pAng - 0.9, 10), R('reaver', far, 11), R('striker', far + 0.4, 18), R('gasser', far - 0.4, 16)].forEach((f) => f()),
      ];
      this.spawnTimer = 1.2;
      h.say('', 'The Path engines thrum. Every ring is a door the Nihil can open.', 3.5);
    } else if (i === 2) {
      const p = new THREE.Vector3(z.c.x, 0, z.c.y - 10); p.y = this.heightAt(p.x, p.z);
      const tr = new TempestRunner(this.scene, p);
      this.runner = tr;
      this.world.enemies.push(tr);
      tr.onHalf = () => { h.say('Dravva Kell', 'Strikes! Bury this Jedi!', 2.5, true); for (const a of [1, -1, 0]) this.spawnAt(2, far + a, 15, (q) => new NihilRaider(this.scene, q, a === 0 ? 'gasser' : 'striker')); };
      R('reaver', far + 0.7, 12)(); R('reaver', far - 0.7, 12)();
      const quick = this.seen.has('runner');
      this.seen.add('runner');
      h.say('Dravva Kell', quick ? 'Back for more?' : 'Tempest Runner Dravva Kell. Remember the name — it\u2019ll be the last one you hear.', quick ? 2 : 4, true);
      this.after(quick ? 1 : 2.4, () => { tr.intro = false; h.showBoss(tr.name, 'Tempest Runner of the Nihil', 1); sfx.bossIntro(); });
      h.setObjective('Defeat the Tempest Runner', z.name);
    } else if (i === 3) {
      const p = new THREE.Vector3(z.c.x, 0, z.c.y - 12); p.y = this.heightAt(p.x, p.z);
      const ro = new MarchionRo(this.scene, p);
      this.ro = ro;
      this.world.enemies.push(ro);
      ro.onPhase = (ph) => {
        h.setBoss(ro.hp / ro.maxHp, ph);
        if (ph === 1) {
          h.toast('Phase II', 'The Eye opens a Path', 2);
          h.say('Marchion Ro', 'Strikes — tear them apart. And Jedi? Try to keep up.', 3.2, true);
          for (const a of [1.1, -1.1, Math.PI]) this.spawnAt(3, a, 18, (q) => new NihilRaider(this.scene, q, a === Math.PI ? 'gasser' : 'reaver'));
        }
        if (ph === 2) { h.toast('Phase III', 'The Storm', 2); h.say('Marchion Ro', 'Everything you love will burn the way my family burned.', 3.2, true); }
      };
      const quick = this.seen.has('ro');
      this.seen.add('ro');
      this.world.inputLocked = true;
      this.player.lock = null;
      this.cine = { pos: p.clone().add(new THREE.Vector3(-3.5, 2.3, 8.5)), look: p.clone().add(new THREE.Vector3(0, 1.7, 0)) };
      this.cineLook.copy(this.cam.focus);
      sfx.bossIntro();
      h.setObjective('Defeat Marchion Ro', z.name);
      if (quick) h.say('Marchion Ro', 'Persistent. That\u2019s the trouble with your Order.', 2.4, true);
      else {
        h.say('Marchion Ro', 'A Jedi. Alone. Your people always arrive one step behind the storm.', 4, true);
        this.after(4.1, () => h.say('Marchion Ro', 'I will show the galaxy what the Jedi really are: just people. And people break.', 4, true));
      }
      const lines = quick ? 2.4 : 8.4;
      this.after(lines, () => {
        this.cine = null;
        this.world.inputLocked = false;
        ro.intro = false;
        h.showBoss('Marchion Ro', 'The Eye of the Nihil', 3);
        h.toast('Marchion Ro', 'The Eye of the Nihil', 2.2);
      });
    }
    this.refreshObjective();
  }

  protected objText(i: number) {
    const alive = this.world.enemies.filter((e) => e.alive).length;
    if (i === 0) return alive ? `Break the Nihil line (${alive} remaining)` : 'Push into the Path engine yards';
    if (i === 1) return alive ? `Clear the Path engine yards (${alive} remaining)` : 'Clear the Path engine yards';
    return '';
  }

  protected onZoneCleared(i: number) {
    const h = this.ctx.hud;
    const next = ['Push into the Path engine yards', 'Head for the storm\u2019s edge', 'Climb to the Eye\u2019s throne'][i];
    if (next) h.setObjective(next, this.zones[i].name);
    if (i === 1) this.after(2.2, () => h.say('Master Tova Lien', 'The engines are failing. Ro will be cornered — and dangerous.', 4));
  }

  protected onEnemyDown(e: Enemy) {
    const h = this.ctx.hud;
    if (e === this.runner) {
      this.world.slowMotion(0.35, 1.2);
      h.hideBoss();
      h.say('Dravva Kell', 'The Eye… will… avenge…', 3, true);
      this.after(1.2, () => this.world.enemies.forEach((x) => x.alive && x !== e && x.die(this.world)));
    }
    if (e === this.ro) this.victory();
  }

  private victory() {
    if (this.finished) return;
    this.finished = true;
    const h = this.ctx.hud;
    this.world.slowMotion(0.25, 2.5);
    h.hideBoss();
    this.cam.shake(0.7);
    sfx.bigExplosion();
    h.say('Marchion Ro', 'This isn\u2019t… the end… The storm always… returns…', 4, true);
    this.after(1.0, () => this.world.enemies.forEach((x) => x.alive && x.die(this.world)));
    this.crystals.forEach((c) => ((c.material as THREE.MeshBasicMaterial).color.set(0x3aa2ff).multiplyScalar(1.5)));
    this.rings.forEach((r) => r.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial; if (m && m.isMeshBasicMaterial) m.color.set(0x222222); }));
    this.after(4.8, () => h.say('Grand Master Ilun Sarrow', `The Paths are going dark across the Outer Rim. You did this, ${this.ctx.look.name}.`, 4.5));
    this.after(9.6, () => h.say('Grand Master Ilun Sarrow', 'The Republic will mourn what the Nihil took from us. But it will remember that the light endured.', 5));
    this.after(15, () => {
      clearProgress();
      this.chapterComplete('The Eye of the Nihil has fallen', 'For Light and Life',
        `The storm breaks. With Marchion Ro defeated and the Path engines silenced, the Nihil scatter into the dark. The Order will speak the name <b>${this.ctx.look.name}</b> for generations.`,
        'Play Again', () => location.reload());
    });
  }

  protected resetEncounter() {
    this.runner = null;
    this.ro = null;
  }

  protected currentBoss() {
    if (this.ro?.alive && !this.ro.intro) return { e: this.ro as Enemy, phase: this.ro.phaseIndex };
    if (this.runner?.alive && !this.runner.intro) return { e: this.runner as Enemy, phase: 0 };
    return null;
  }

  protected levelUpdate(dt: number) {
    for (const r of this.rings) r.rotation.z += dt * (this.finished ? 0.02 : 0.15);
    if (Math.random() < 0.3 && this.lava.length) {
      const l = this.lava[Math.floor(Math.random() * this.lava.length)];
      this.fx.glow.emit({ pos: l.position.clone().add(new THREE.Vector3(rand(-3, 3), 0.2, rand(-3, 3))), vel: new THREE.Vector3(0, rand(1, 3), 0), life: rand(0.6, 1.4), size: rand(0.1, 0.25), color: new THREE.Color(0xff7a2a).multiplyScalar(1.6), drag: 0.7 });
    }
  }
}
