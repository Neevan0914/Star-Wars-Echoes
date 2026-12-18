import * as THREE from 'three';
import type { Ctx, GameScene } from './types';
import { Humanoid, P } from '../game/humanoid';
import { Player } from '../game/player';
import { CombatWorld } from '../game/world';
import { FollowCamera } from '../game/camera';
import { BlobShadow, Effects } from '../game/vfx';
import { goldTex, leatherTex, marbleFloorTex, marbleTex, pbr, slateTex, withRepeat } from '../core/textures';
import { markBloom } from '../core/renderer';
import { makeLights, makeSky, applyEnvironment } from './env';
import { sfx } from '../core/audio';
import { angleDiff, damp, mulberryPick, rand } from './util';

interface Master { model: Humanoid; pos: THREE.Vector3; yaw: number; name: string }

const SKIN = [0xf1d3bd, 0xc39069, 0x7a4c31, 0x8fb0c4, 0x7f9a62, 0xe0b394, 0x4e3022, 0xb38fbf];
const ROBES = [0xd9cdb4, 0x8a6a4a, 0xb8943f, 0x6a5040, 0xcfc2a6, 0x4c5a72];

/** Jedi High Council chamber: sunlit briefing. */
export class CouncilScene implements GameScene {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  wantsLock = true;
  private cam: FollowCamera;
  private fx: Effects;
  private world: CombatWorld;
  private player: Player;
  private masters: Master[] = [];
  private marker!: THREE.Mesh;
  private doorPanel!: THREE.Mesh;
  private holo = new THREE.Group();
  private holoPlanet!: THREE.Mesh;
  private holoFigure!: THREE.Group;
  private holoK = 0;
  private holoFigK = 0;
  private stage: 'enter' | 'dialog' | 'leave' | 'done' = 'enter';
  private lines: { who: number; text: string; holo?: 'planet' | 'figure' }[] = [];
  private lineI = -1;
  private cine: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private cineLook = new THREE.Vector3();
  private t = 0;
  private lights;
  private projectorRing!: THREE.Mesh;
  private speeders: THREE.Mesh[] = [];

  constructor(private ctx: Ctx) {
    applyEnvironment(this.scene, ctx.renderer.renderer, 0.3);
    const s = this.scene;
    ctx.renderer.setBloom(0.75, 0.4);
    const horizon = 0xdccdb0;
    const sunDir = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();
    s.add(makeSky(0x6f86ad, horizon, 0x8c8678, sunDir, 0xfff0d0));
    s.fog = new THREE.FogExp2(horizon, 0.0055);
    s.background = new THREE.Color(horizon);
    this.lights = makeLights(s, { sunColor: 0xffe2b8, sunIntensity: 3.0, sunDir, skyColor: 0xa9bcdc, groundColor: 0x8a7a66, hemiIntensity: 1.25, shadowSize: 19 });
    this.lights.follow(new THREE.Vector3(0, 0, 0));

    this.cam = new FollowCamera(innerWidth / innerHeight);
    this.camera = this.cam.camera;
    this.cam.maxDist = 6;
    this.fx = new Effects(s);
    this.buildChamber();
    this.buildCity();
    this.buildCouncil();

    this.player = new Player(s, ctx.look);
    this.player.combatEnabled = false;
    this.player.setSaber(false, true);
    this.player.reset(ctx.stats);
    this.world = new CombatWorld(s, this.fx, this.cam, ctx.hud, ctx.input, ctx.stats, this.player, {
      groundAt: () => 0,
      constrain: (p, r) => this.constrain(p, r),
      footColor: null,
    });
    this.player.place(new THREE.Vector3(0, 0, 9.4), Math.PI);
    this.cam.snapBehind(Math.PI);
    this.cam.pitch = 0.22;

    const n = ctx.look.name;
    this.lines = [
      { who: 5, text: `Knight ${n}. The Republic stands at the height of its light — and yet a shadow has slipped beneath it.` },
      { who: 3, text: 'Three frontier outposts have gone silent. Survivors whisper of a crimson blade and a voice like grinding stone.' },
      { who: 7, text: 'A Sith Lord — Darth Vexion. Thought to be only legend. He is not.', holo: 'figure' },
      { who: 5, text: 'His trail ends on Arakoa, a desert world at the edge of the charted lanes. Its scavenger clans have sworn themselves to him.', holo: 'planet' },
      { who: 3, text: 'He has taken an apprentice. Where the master hides, the student will stand guard. Be ready for both.', holo: 'planet' },
      { who: 5, text: 'Find Vexion. End this before the darkness spreads. Your ship waits in the hangar. May the Force be with you.' },
    ];
  }

  private constrain(p: THREE.Vector3, r: number) {
    const R = 9.6 - r;
    const d = Math.hypot(p.x, p.z);
    const inDoor = Math.abs(p.x) < 1.4 - r * 0.5 && p.z > 0;
    if (inDoor) { p.z = Math.min(p.z, 14.4); return; }
    if (d > R) { p.x *= R / d; p.z *= R / d; }
  }

  private buildChamber() {
    const s = this.scene;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(15.4, 128), pbr(marbleFloorTex(), { color: 0xffffff, bump: 0.25, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    const marble = pbr(withRepeat(marbleTex(), 1, 3), { color: 0xf0e8da, bump: 0.15 });
    const slate = pbr(withRepeat(slateTex(), 2, 1), { color: 0x8c93a3, bump: 0.6 });
    const gold = pbr(goldTex(), { color: 0xd6b25f, metalness: 1, roughness: 0.42 });
    const R = 15.6;
    const N = 24;
    for (let i = 0; i < N; i++) {
      const a = ((i + 0.5) / N) * Math.PI * 2;
      const x = Math.sin(a) * R, z = Math.cos(a) * R;
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9, 1.1), marble);
      pil.position.set(x, 4.5, z); pil.rotation.y = a;
      pil.castShadow = true; pil.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.3, 1.3), gold);
      cap.position.set(x, 8.2, z); cap.rotation.y = a; cap.castShadow = true;
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.35, 1.3), gold);
      base.position.set(x, 0.18, z); base.rotation.y = a;
      s.add(pil, cap, base);
      // sill between pillars (skip the door)
      const a2 = ((i + 1) / N) * Math.PI * 2;
      if (i === N - 1) continue;
      const sill = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 0.7), slate);
      sill.position.set(Math.sin(a2) * R, 0.45, Math.cos(a2) * R);
      sill.rotation.y = a2; sill.castShadow = true; sill.receiveShadow = true;
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, 7.6, 0.08), gold);
      mullion.position.set(Math.sin(a2) * (R + 0.2), 4.7, Math.cos(a2) * (R + 0.2));
      mullion.castShadow = true;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 7.4), new THREE.MeshStandardMaterial({ color: 0xbcd0e6, transparent: true, opacity: 0.07, roughness: 0.05, metalness: 0.8, depthWrite: false }));
      pane.position.set(Math.sin(a2) * (R + 0.25), 4.7, Math.cos(a2) * (R + 0.25));
      pane.rotation.y = a2;
      s.add(sill, mullion, pane);
    }
    // lintel + ceiling
    const lintel = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.6, R + 0.6, 1.4, 64, 1, true), slate);
    lintel.position.y = 9.0;
    (lintel.material as THREE.Material).side = THREE.DoubleSide;
    lintel.castShadow = true; lintel.receiveShadow = true;
    const ceil = new THREE.Mesh(new THREE.CircleGeometry(R + 0.6, 64), pbr(withRepeat(slateTex(), 6), { color: 0x6c7282 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = 9.7; ceil.castShadow = true;
    const ceilRing = new THREE.Mesh(new THREE.TorusGeometry(9, 0.12, 8, 96), gold);
    ceilRing.rotation.x = Math.PI / 2; ceilRing.position.y = 9.6;
    const ceilRing2 = new THREE.Mesh(new THREE.TorusGeometry(4, 0.1, 8, 64), gold);
    ceilRing2.rotation.x = Math.PI / 2; ceilRing2.position.y = 9.6;
    const trimRing = new THREE.Mesh(new THREE.TorusGeometry(R - 0.2, 0.08, 6, 128), gold);
    trimRing.rotation.x = Math.PI / 2; trimRing.position.y = 8.35;
    s.add(lintel, ceil, ceilRing, ceilRing2, trimRing);
    // dais ring for seats
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(13.6, 13.6, 0.26, 96, 1, false), slate);
    dais.position.y = 0.13; dais.receiveShadow = true; dais.castShadow = true;
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(10.3, 10.3, 0.3, 96), new THREE.MeshBasicMaterial({ colorWrite: false }));
    void hole;
    // carve inner part by laying the floor-disc slightly above inside 10.3: use a ring top instead
    s.remove(dais);
    const daisShape = new THREE.Shape();
    daisShape.absarc(0, 0, 13.6, 0, Math.PI * 2, false);
    const h = new THREE.Path(); h.absarc(0, 0, 10.4, 0, Math.PI * 2, true);
    daisShape.holes.push(h);
    const daisG = new THREE.ExtrudeGeometry(daisShape, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.04, bevelSegments: 2, curveSegments: 96 });
    daisG.rotateX(-Math.PI / 2);
    const daisM = new THREE.Mesh(daisG, pbr(withRepeat(slateTex(), 0.15), { color: 0x9aa0ae, bump: 0.4 }));
    daisM.receiveShadow = true; daisM.castShadow = true;
    s.add(daisM);
    const daisTrim = new THREE.Mesh(new THREE.TorusGeometry(10.42, 0.04, 6, 128), gold);
    daisTrim.rotation.x = Math.PI / 2; daisTrim.position.y = 0.29;
    s.add(daisTrim);

    // door + hangar panel
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5, 0.6), gold);
    frameL.position.set(-1.6, 2.5, 15.2);
    const frameR = frameL.clone(); frameR.position.x = 1.6;
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.4, 0.6), gold);
    top.position.set(0, 5.1, 15.2);
    this.doorPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 4.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff0cc).multiplyScalar(0.25), fog: false }));
    this.doorPanel.position.set(0, 2.45, 15.35);
    this.doorPanel.rotation.y = Math.PI;
    markBloom(this.doorPanel);
    s.add(frameL, frameR, top, this.doorPanel);
    const corridor = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 2), slate);
    corridor.position.set(0, -0.04, 15.4);
    corridor.receiveShadow = true;
    s.add(corridor);

    // holo projector
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.3, 48), slate);
    ped.position.y = 0.15; ped.castShadow = true; ped.receiveShadow = true;
    const pr = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.03, 8, 64), gold);
    pr.rotation.x = Math.PI / 2; pr.position.y = 0.31;
    this.projectorRing = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.5, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x58c8ff).multiplyScalar(1.2), transparent: true, opacity: 0.8, fog: false }));
    this.projectorRing.rotation.x = -Math.PI / 2; this.projectorRing.position.y = 0.31;
    markBloom(this.projectorRing);
    s.add(ped, pr, this.projectorRing);
    new BlobShadow(s, 2.4, 0.5).set(0, 0, 0);

    // hologram content
    const holoMat = (c: number, o = 0.5) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.1), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.holoPlanet = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 3), holoMat(0x58c8ff, 0.35));
    (this.holoPlanet.material as THREE.MeshBasicMaterial).wireframe = true;
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.8, 32, 16), holoMat(0x3a8fd0, 0.12));
    this.holoPlanet.add(core);
    this.holoPlanet.position.y = 1.9;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.35, 1.5, 32, 1, true), holoMat(0x58c8ff, 0.06));
    beam.position.y = 1.0;
    this.holo.add(this.holoPlanet, beam);
    this.holoFigure = new THREE.Group();
    const fig = new Humanoid({ robe: 0x222222, skin: 0x222222, hair: 'bald', helmet: 'vexion', cape: 0x222222, weapon: 'staff', saberColor: 0xff2020, bulk: 1.15, saberLight: false });
    fig.basePose = P.guardSaber;
    fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).material = holoMat(0xff4a3a, 0.2); o.castShadow = false; } });
    fig.update(0.016, 0);
    fig.root.scale.setScalar(0.85);
    fig.root.position.y = 0.32;
    this.holoFigure.add(fig.root);
    this.holo.add(this.holoFigure);
    this.holo.traverse((o) => o.layers.enable(1));
    this.holo.scale.setScalar(0.001);
    s.add(this.holo);

    // marker
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.65, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe3c27a).multiplyScalar(1.2), transparent: true, opacity: 0.8, fog: false }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.set(0, 0.02, 3.2);
    markBloom(this.marker);
    s.add(this.marker);

    // light shafts through the sun-side windows
    const sunDir = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();
    const shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { color: { value: new THREE.Color(0xffe6c0) }, strength: { value: 0.085 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 color; uniform float strength; varying vec2 vUv;
        void main(){ float edge = sin(vUv.x * 3.14159); float along = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
          gl_FragColor = vec4(color * edge * edge * along * strength, 1.0); }`,
    });
    for (let i = 0; i < 24; i++) {
      const a = ((i + 1) / 24) * Math.PI * 2;
      const wp = new THREE.Vector3(Math.sin(a) * 15.6, 4.8, Math.cos(a) * 15.6);
      if (wp.clone().normalize().dot(sunDir) < 0.45) continue;
      const len = 18;
      const shaft = new THREE.Group();
      for (const rot of [0, Math.PI / 2]) {
        const g = new THREE.PlaneGeometry(2.6, len);
        g.rotateX(-Math.PI / 2);
        const pl = new THREE.Mesh(g, shaftMat);
        pl.rotation.z = rot;
        shaft.add(pl);
      }
      shaft.position.copy(wp).addScaledVector(sunDir, -len / 2);
      shaft.lookAt(wp);
      s.add(shaft);
    }
  }

  private buildCity() {
    const s = this.scene;
    const mat = pbr(withRepeat(slateTex(), 1, 6), { color: 0x7e8798, bump: 0.3 });
    const N = 420;
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(g, mat, N);
    const m = new THREE.Matrix4();
    const rnd = mulberryPick(7);
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 32 + Math.pow(rnd(), 0.7) * 380;
      const w = 6 + rnd() * 18, d = 6 + rnd() * 18;
      const h = 120 + rnd() * 160 + (r < 80 ? -60 : 0);
      m.compose(new THREE.Vector3(Math.sin(a) * r, -230, Math.cos(a) * r), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * Math.PI, 0)), new THREE.Vector3(w, h + 200 * rnd(), d));
      inst.setMatrixAt(i, m);
    }
    inst.castShadow = false; inst.receiveShadow = true;
    s.add(inst);
    // a few gold-capped spires
    const spireM = pbr(goldTex(), { color: 0xc9a24f, metalness: 0.9, roughness: 0.5 });
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2), r = rand(50, 220);
      const sp = new THREE.Mesh(new THREE.ConeGeometry(rand(2, 5), rand(30, 70), 8), spireM);
      sp.position.set(Math.sin(a) * r, rand(20, 70), Math.cos(a) * r);
      s.add(sp);
    }
    // passing airspeeder lanes (small, muted)
    const speederM = new THREE.MeshStandardMaterial({ color: 0x9aa3b5, metalness: 0.6, roughness: 0.4 });
    for (let i = 0; i < 40; i++) {
      const sp = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.6, 2, 6), speederM);
      sp.rotation.z = Math.PI / 2;
      sp.userData = { a: rand(0, Math.PI * 2), r: rand(40, 140), y: rand(-20, 25), v: rand(0.02, 0.06) * (Math.random() < 0.5 ? 1 : -1) };
      this.speeders.push(sp);
      s.add(sp);
    }
  }

  private buildCouncil() {
    const s = this.scene;
    const gold = pbr(goldTex(), { color: 0xd6b25f, metalness: 1, roughness: 0.42 });
    const cushion = pbr(leatherTex(), { color: 0x5a6274, roughness: 0.8 });
    const names: Record<number, string> = { 5: 'Grand Master Ilun Sarrow', 3: 'Master Kesh Varada', 7: 'Master Tova Lien' };
    for (let i = 0; i < 11; i++) {
      const a = ((i + 1) / 12) * Math.PI * 2;
      const R = 11.6;
      const pos = new THREE.Vector3(Math.sin(a) * R, 0.26, Math.cos(a) * R);
      const yaw = a + Math.PI;
      const chair = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.4, 0.7), cushion);
      seat.position.set(0, 0.2, -0.05);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.9, 0.14), cushion);
      back.position.set(0, 0.95, -0.42);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.18), gold);
      frame.position.set(0, 1.92, -0.42);
      chair.add(seat, back, frame);
      for (const sx of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.7), gold);
        arm.position.set(sx * 0.47, 0.35, -0.05);
        chair.add(arm);
      }
      chair.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
      chair.position.copy(pos); chair.rotation.y = yaw;
      s.add(chair);
      new BlobShadow(s, 1.6, 0.6).set(pos.x, pos.y, pos.z);

      const named = names[i];
      const model = new Humanoid({
        robe: i === 5 ? 0xd9cdb4 : ROBES[(i * 3) % ROBES.length],
        skin: i === 5 ? 0x8fb0c4 : i === 3 ? 0x4e3022 : i === 7 ? 0xe0b394 : SKIN[(i * 5) % SKIN.length],
        hair: i === 5 ? 'hood' : i === 3 ? 'topknot' : i === 7 ? 'long' : (['short', 'hood', 'bald', 'long', 'topknot'] as const)[i % 5],
        hairColor: i === 7 ? 0xb8b8bc : [0x1d1714, 0x4a3020, 0xb8b8bc, 0x7a3a22][i % 4],
        weapon: 'none', goldTrim: true, headScale: i === 2 || i === 9 ? 1.15 : 1, bulk: i % 4 === 1 ? 1.12 : 1,
      });
      model.sitting = true;
      model.basePose = P.sit;
      const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      model.root.position.copy(pos).addScaledVector(fwd, 0.05);
      model.root.position.y = pos.y + 0.4 - 0.53 + 0.02;
      model.root.rotation.y = yaw;
      s.add(model.root);
      this.masters.push({ model, pos: pos.clone(), yaw, name: named ?? 'Council Master' });
    }
  }

  enter() {
    const h = this.ctx.hud;
    h.show(true);
    h.showCombatUI(false);
    h.setObjective('Approach the High Council', 'Jedi Temple · Coruscant');
    h.toast('Coruscant', 'The Jedi Temple · High Council Chamber', 3.2);
    sfx.wind(false);
  }

  private nextLine() {
    this.lineI++;
    const h = this.ctx.hud;
    if (this.lineI >= this.lines.length) {
      h.dialog(null);
      this.stage = 'leave';
      this.cine = null;
      this.world.inputLocked = false;
      h.setObjective('Proceed to the hangar and board your ship', 'Jedi Temple · Coruscant');
      h.toast('Quest Accepted', 'Hunt down Darth Vexion', 2.8);
      sfx.checkpoint();
      return;
    }
    const L = this.lines[this.lineI];
    const m = this.masters[L.who];
    h.dialog(m.name, L.text);
    m.model.play('wave', 1.8);
    sfx.ui();
    // frame the speaker: camera stands a few metres in front of the seat, slightly off-axis
    const head = m.pos.clone().setY(1.75);
    const toCenter = new THREE.Vector3(-m.pos.x, 0, -m.pos.z).normalize();
    const side = new THREE.Vector3(-toCenter.z, 0, toCenter.x);
    if (L.holo) {
      const pp = this.player.pos;
      const dirP = new THREE.Vector3(pp.x, 0, pp.z).normalize();
      this.cine = { pos: dirP.clone().multiplyScalar(5.2).add(new THREE.Vector3(-dirP.z * 1.6, 2.1, dirP.x * 1.6)), look: new THREE.Vector3(0, 1.7, 0) };
    } else {
      this.cine = { pos: head.clone().addScaledVector(toCenter, 3.6).addScaledVector(side, 1.3).setY(2.05), look: head.clone() };
    }
  }

  update(dt: number) {
    this.t += dt;
    const inp = this.ctx.input;
    const h = this.ctx.hud;
    if (inp.wasPressed('KeyH')) h.toggleHelp();
    const sdt = this.world.step(dt);
    this.world.update(sdt);
    this.fx.update(sdt, this.camera, this.ctx.renderer.renderer.domElement.height);

    // masters look at the player (or the speaker)
    const speaker = this.stage === 'dialog' && this.lineI >= 0 && this.lineI < this.lines.length ? this.masters[this.lines[this.lineI].who] : null;
    for (const m of this.masters) {
      const target = speaker && speaker !== m ? speaker.pos : this.player.pos;
      const want = Math.atan2(target.x - m.pos.x, target.z - m.pos.z);
      const rel = Math.max(-1, Math.min(1, angleDiff(m.yaw, want)));
      const cur = (m.model.basePose.head?.[1] ?? 0);
      const ny = damp(cur, rel, 3, dt);
      m.model.basePose = { ...P.sit, head: [0.05, ny, 0] };
      m.model.update(dt, 0);
    }

    // marker & interaction
    const mk = this.marker.material as THREE.MeshBasicMaterial;
    mk.opacity = this.stage === 'enter' ? 0.55 + Math.sin(this.t * 3) * 0.25 : Math.max(0, mk.opacity - dt * 2);
    this.marker.scale.setScalar(1 + Math.sin(this.t * 3) * 0.05);
    (this.projectorRing.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(this.t * 5) * 0.15;
    const near = this.player.pos.distanceTo(this.marker.position) < 1.6;
    this.world.interactAvailable = near && this.stage === 'enter';
    if (this.stage === 'enter') {
      h.prompt(near ? '<kbd>E</kbd> Address the Council' : null);
      if (near && inp.wasPressed('KeyE')) {
        this.stage = 'dialog';
        h.prompt(null);
        this.world.inputLocked = true;
        this.player.vel.set(0, 0, 0);
        this.player.yaw = Math.PI;
        this.nextLine();
      }
    } else if (this.stage === 'dialog') {
      if (inp.wasPressed('KeyE') || inp.wasPressed('Mouse0') || inp.wasPressed('Space') || inp.wasPressed('Enter')) {
        if (!h.dialogFull) h.completeDialog();
        else this.nextLine();
      }
    } else if (this.stage === 'leave') {
      const dm = this.doorPanel.material as THREE.MeshBasicMaterial;
      dm.color.set(0xfff0cc).multiplyScalar(0.9 + Math.sin(this.t * 3) * 0.3);
      const nearDoor = this.player.pos.z > 12.2 && Math.abs(this.player.pos.x) < 1.5;
      h.prompt(nearDoor ? 'Entering the hangar…' : null);
      if (this.player.pos.z > 13.6 && Math.abs(this.player.pos.x) < 1.5) {
        this.stage = 'done';
        h.prompt(null);
        this.world.inputLocked = true;
        this.ctx.travel = { from: 'coruscant', to: 'arakoa', next: 'arakoa', fromCaption: ['Coruscant', 'Departing the Core'], toCaption: ['Arakoa', 'Outer Rim · The Vexion Trail'] };
        this.ctx.goto('travel');
      }
    }

    // hologram
    const L = this.stage === 'dialog' && this.lineI >= 0 ? this.lines[this.lineI] : null;
    const wantHolo = L?.holo ? 1 : 0;
    this.holoK = damp(this.holoK, wantHolo, 5, dt);
    this.holoFigK = damp(this.holoFigK, L?.holo === 'figure' ? 1 : 0, 6, dt);
    this.holo.scale.setScalar(Math.max(0.001, this.holoK));
    this.holoPlanet.visible = this.holoK > 0.01 && this.holoFigK < 0.5;
    this.holoFigure.visible = this.holoFigK > 0.5;
    this.holoPlanet.rotation.y += dt * 0.4;
    this.holoFigure.rotation.y += dt * 0.5;
    this.holo.position.y = Math.sin(this.t * 2) * 0.02;
    if (this.holoK > 0.3 && Math.random() < 0.3) this.fx.ambientMote(new THREE.Vector3(rand(-0.6, 0.6), rand(0.4, 2.4), rand(-0.6, 0.6)), this.holoFigK > 0.5 ? 0xff4a3a : 0x58c8ff, 0.04);
    // dust motes in sunbeams
    if (Math.random() < 0.3) this.fx.ambientMote(new THREE.Vector3(rand(-10, 10), rand(0.5, 6), rand(-10, 10)), 0xfff0d8, 0.035);

    // speeders
    for (const o of this.speeders) {
      const u = o.userData;
      u.a += u.v * dt;
      o.position.set(Math.sin(u.a) * u.r, u.y, Math.cos(u.a) * u.r);
      o.rotation.y = u.a + (u.v > 0 ? 0 : Math.PI);
    }

    // camera
    if (this.cine) {
      const c = this.camera;
      c.position.lerp(this.cine.pos, 1 - Math.exp(-3 * dt));
      this.cineLook.lerp(this.cine.look, 1 - Math.exp(-4 * dt));
      c.lookAt(this.cineLook);
    } else {
      this.cam.update(dt, this.world.inputLocked ? null : inp, this.player.pos, 1.55);
      // keep the camera inside the chamber walls
      const c = this.camera.position;
      const r = Math.hypot(c.x, c.z);
      if (r > 14.2 && !(Math.abs(c.x) < 1.2 && c.z > 0)) { c.x *= 14.2 / r; c.z *= 14.2 / r; this.camera.lookAt(this.cam.focus); }
      this.cineLook.copy(this.cam.focus);
    }
  }

  exit() {
    this.ctx.hud.prompt(null);
    this.ctx.hud.dialog(null);
  }
}
