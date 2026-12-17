import * as THREE from 'three';
import { markBloom } from '../core/renderer';
import { goldTex, hullTex, metalTex, pbr } from '../core/textures';

/** Gradient sky dome; horizon color matches fog for seamless distance haze. */
export function makeSky(top: number, horizon: number, ground: number, sunDir: THREE.Vector3, sunColor = 0xfff0d0, radius = 900) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(top) }, horizon: { value: new THREE.Color(horizon) }, ground: { value: new THREE.Color(ground) },
      sunDir: { value: sunDir.clone().normalize() }, sunColor: { value: new THREE.Color(sunColor) },
    },
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunColor; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.65, h), 0.8)) : mix(horizon, ground, smoothstep(0.0, -0.25, h));
        float s = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(s, 600.0) * 4.0 + pow(s, 24.0) * 0.18 + pow(s, 4.0) * 0.06);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

export interface LightRig { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; follow: (p: THREE.Vector3) => void }

export function makeLights(scene: THREE.Scene, opts: { sunColor: number; sunIntensity: number; sunDir: THREE.Vector3; skyColor: number; groundColor: number; hemiIntensity: number; shadowSize: number; mapSize?: number }): LightRig {
  const sun = new THREE.DirectionalLight(opts.sunColor, opts.sunIntensity);
  sun.castShadow = true;
  const ms = opts.mapSize ?? 2048;
  sun.shadow.mapSize.set(ms, ms);
  const s = opts.shadowSize;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 220 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 4;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(opts.skyColor, opts.groundColor, opts.hemiIntensity);
  scene.add(hemi);
  const dir = opts.sunDir.clone().normalize();
  const follow = (p: THREE.Vector3) => {
    // texel-snapped follow to avoid shadow shimmering
    const texel = (2 * s) / ms;
    const sx = Math.round(p.x / texel) * texel, sz = Math.round(p.z / texel) * texel;
    sun.target.position.set(sx, p.y, sz);
    sun.position.set(sx + dir.x * 100, p.y + dir.y * 100, sz + dir.z * 100);
  };
  follow(new THREE.Vector3());
  return { sun, hemi, follow };
}

/** Procedural High-Republic-style cruiser: ivory hull, gold & crimson trim, glowing engines. */
export function buildShip(): THREE.Group {
  const ship = new THREE.Group();
  const hull = pbr(hullTex(), { color: 0xffffff, metalness: 0.35, roughness: 1, bump: 0.6 });
  const gold = pbr(goldTex(), { color: 0xd8b25e, metalness: 1, roughness: 0.5 });
  const dark = pbr(metalTex(), { color: 0x3a3c44, metalness: 0.7, roughness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1a2a3a, metalness: 0.9, roughness: 0.08, emissive: 0x0a2a44, emissiveIntensity: 0.6 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; ship.add(o); return o;
  };
  const body = add(new THREE.CapsuleGeometry(1.1, 6, 8, 20), hull);
  body.rotation.x = Math.PI / 2; body.scale.set(1.1, 1, 0.7);
  const nose = add(new THREE.ConeGeometry(1.1, 2.6, 20), hull, 0, 0, 4.9);
  nose.rotation.x = Math.PI / 2; nose.scale.set(1.1, 1, 0.7);
  const cockpit = add(new THREE.SphereGeometry(0.75, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, 0.55, 2.4);
  cockpit.scale.set(1, 0.7, 1.6);
  for (const s of [1, -1]) {
    const wing = add(new THREE.BoxGeometry(5.2, 0.18, 2.6), hull, s * 3.4, -0.1, -0.8);
    wing.rotation.z = s * -0.08;
    wing.rotation.y = s * 0.18;
    const trim = add(new THREE.BoxGeometry(5.2, 0.2, 0.25), gold, s * 3.4, -0.08, 0.5);
    trim.rotation.z = s * -0.08; trim.rotation.y = s * 0.18;
    const fin = add(new THREE.BoxGeometry(0.15, 1.6, 1.6), hull, s * 5.8, 0.6, -1.4);
    fin.rotation.z = s * 0.2;
    const pod = add(new THREE.CylinderGeometry(0.55, 0.6, 3.4, 16), dark, s * 2.1, 0, -2.6);
    pod.rotation.x = Math.PI / 2;
    const ring = add(new THREE.TorusGeometry(0.58, 0.07, 8, 20), gold, s * 2.1, 0, -0.9);
    void ring;
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.48, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6ad0ff).multiplyScalar(3), fog: false }));
    glow.position.set(s * 2.1, 0, -4.32);
    glow.rotation.y = Math.PI;
    glow.name = 'engine';
    markBloom(glow);
    ship.add(glow);
  }
  const spine = add(new THREE.BoxGeometry(0.3, 0.5, 5), gold, 0, 0.75, -0.6);
  void spine;
  // landing struts
  const struts = new THREE.Group();
  struts.name = 'struts';
  for (const [x, z] of [[1.4, 2], [-1.4, 2], [0, -3]]) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 1.4, 8), dark);
    st.position.set(x, -1.2, z); st.castShadow = true;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.1, 12), dark);
    foot.position.set(x, -1.9, z); foot.castShadow = true;
    struts.add(st, foot);
  }
  ship.add(struts);
  return ship;
}

export function setEngineGlow(ship: THREE.Object3D, k: number) {
  ship.traverse((o) => {
    if (o.name === 'engine') {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial;
      m.color.set(0x6ad0ff).multiplyScalar(0.3 + k * 1.6);
    }
  });
}

import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
let envTex: THREE.Texture | null = null;
/** Procedural (generated, not loaded) image-based lighting so metals like gold trim and hilts read correctly. */
export function applyEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, intensity = 0.35) {
  if (!envTex) {
    const pm = new THREE.PMREMGenerator(renderer);
    envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }
  scene.environment = envTex;
  scene.environmentIntensity = intensity;
}
