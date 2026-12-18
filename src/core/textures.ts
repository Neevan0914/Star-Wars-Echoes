import * as THREE from 'three';
import { Noise } from './noise';

/**
 * Procedural CanvasTexture factory. Every surface in the game is built from
 * these generated maps (albedo + bump + roughness); there are no image files.
 */
export interface TexSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

type RGB = [number, number, number];
interface Sample { c: RGB; h: number; r: number }

let maxAniso = 4;
export function setMaxAnisotropy(v: number) { maxAniso = v; }

const cache = new Map<string, TexSet>();
const n1 = new Noise(11);
const n2 = new Noise(23);
const n3 = new Noise(37);

const hex = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const sat = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, v: number) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function finish(c: HTMLCanvasElement, srgb: boolean, repeat: number) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = maxAniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

function buildSet(key: string, size: number, repeat: number, fn: (u: number, v: number) => Sample): TexSet {
  const hit = cache.get(key);
  if (hit) return hit;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cA = mk(), cB = mk(), cR = mk();
  const gA = cA.getContext('2d')!, gB = cB.getContext('2d')!, gR = cR.getContext('2d')!;
  const iA = gA.createImageData(size, size), iB = gB.createImageData(size, size), iR = gR.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = fn(x / size, y / size);
      const i = (y * size + x) * 4;
      iA.data[i] = sat(s.c[0]) * 255; iA.data[i + 1] = sat(s.c[1]) * 255; iA.data[i + 2] = sat(s.c[2]) * 255; iA.data[i + 3] = 255;
      const h = sat(s.h) * 255; iB.data[i] = iB.data[i + 1] = iB.data[i + 2] = h; iB.data[i + 3] = 255;
      const r = sat(s.r) * 255; iR.data[i] = iR.data[i + 1] = iR.data[i + 2] = r; iR.data[i + 3] = 255;
    }
  }
  gA.putImageData(iA, 0, 0); gB.putImageData(iB, 0, 0); gR.putImageData(iR, 0, 0);
  const set = { map: finish(cA, true, repeat), bumpMap: finish(cB, false, repeat), roughnessMap: finish(cR, false, repeat) };
  cache.set(key, set);
  return set;
}

/** Clone a set with its own repeat (textures share the same image source). */
export function withRepeat(set: TexSet, rx: number, ry = rx): TexSet {
  const c = (t: THREE.CanvasTexture) => { const n = t.clone() as THREE.CanvasTexture; n.repeat.set(rx, ry); n.needsUpdate = true; return n; };
  return { map: c(set.map), bumpMap: c(set.bumpMap), roughnessMap: c(set.roughnessMap) };
}

// ---------------------------------------------------------------- Arakoa
const OCHRE = hex(0xc49a68), SAND_LIGHT = hex(0xdcbc94), SAND_SHADOW = hex(0xa47e5c);
const SANDSTONE = hex(0xb07e58), TERRACOTTA = hex(0x9a573b), INDIGO = hex(0x3b3a5c);

export function sandTex(): TexSet {
  return buildSet('sand', 512, 1, (u, v) => {
    const P = 8;
    const warp = n1.fbm(u * P, v * P, 3, P) * 1.4;
    const rip = Math.sin((v * 40 + u * 6 + warp * 3) * Math.PI);
    const ripple = rip * 0.5 + 0.5;
    const grain = n2.noise2(u * 256, v * 256, 256) * 0.5 + 0.5;
    const blot = n3.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5;
    let c = mix(SAND_SHADOW, SAND_LIGHT, sat(blot * 0.9 + ripple * 0.18));
    c = mix(c, OCHRE, 0.35);
    c = mul(c, 0.92 + grain * 0.12);
    return { c, h: ripple * 0.6 + grain * 0.25 + blot * 0.15, r: 0.82 + grain * 0.15 };
  });
}

export function sandstoneTex(): TexSet {
  return buildSet('sandstone', 512, 1, (u, v) => {
    const P = 4;
    const w = n1.fbm(u * P, v * P, 4, P);
    const strata = v * 18 + w * 2.2;
    const band = Math.sin(strata * Math.PI) * 0.5 + 0.5;
    const band2 = Math.sin(strata * Math.PI * 3.1 + 1) * 0.5 + 0.5;
    const crack = Math.pow(n2.ridge(u * 8, v * 8, 4, 8), 6);
    const grain = n3.noise2(u * 128, v * 128, 128) * 0.5 + 0.5;
    let c = mix(SANDSTONE, TERRACOTTA, sstep(0.55, 0.9, band) * 0.6);
    c = mix(c, SAND_LIGHT, sstep(0.7, 1.0, band2) * 0.25);
    c = mul(c, 0.86 + grain * 0.16 - crack * 0.35);
    return { c, h: band * 0.35 + band2 * 0.15 + grain * 0.3 - crack * 0.6 + 0.3, r: 0.75 + grain * 0.2 + crack * 0.05 };
  });
}

export function rustTex(): TexSet {
  return buildSet('rust', 512, 1, (u, v) => {
    const P = 6;
    const f = n1.fbm(u * P, v * P, 5, P) * 0.5 + 0.5;
    const spots = sstep(0.55, 0.75, n2.fbm(u * 10, v * 10, 4, 10) * 0.5 + 0.5);
    const px = (u * 4) % 1, py = (v * 3) % 1;
    const seam = Math.min(px, 1 - px, py, 1 - py) < 0.012 ? 1 : 0;
    const rivet = ((Math.abs(px - 0.06) < 0.012 || Math.abs(px - 0.94) < 0.012) && Math.abs(((py * 8) % 1) - 0.5) < 0.12) ? 1 : 0;
    let c = mix(hex(0x6e5a4a), TERRACOTTA, f * 0.8);
    c = mix(c, hex(0x4a2e22), spots * 0.6);
    c = mul(c, 1 - seam * 0.5 + rivet * 0.25);
    return { c, h: 0.5 + f * 0.3 - seam * 0.5 + rivet * 0.4 - spots * 0.2, r: 0.6 + spots * 0.35 + f * 0.1 };
  });
}

export function adobeTex(): TexSet {
  return buildSet('adobe', 256, 1, (u, v) => {
    const f = n3.fbm(u * 6, v * 6, 5, 6) * 0.5 + 0.5;
    const grain = n1.noise2(u * 128, v * 128, 128) * 0.5 + 0.5;
    let c = mix(hex(0xb99470), hex(0xd2ad84), f);
    c = mul(c, 0.9 + grain * 0.12);
    return { c, h: f * 0.6 + grain * 0.4, r: 0.92 };
  });
}

// ---------------------------------------------------------------- Coruscant
const MARBLE = hex(0xe9e2d4), MARBLE_VEIN = hex(0x9c958c), GOLD = hex(0xc8a04a), SLATE = hex(0x4a4f5c);

export function marbleTex(): TexSet {
  return buildSet('marble', 512, 1, (u, v) => {
    const P = 4;
    const t = n1.fbm(u * P, v * P, 6, P);
    const vein = 1 - Math.abs(Math.sin((u * 3 + v * 2 + t * 2.6) * Math.PI * 2));
    const veins = Math.pow(vein, 10);
    const fine = Math.pow(1 - Math.abs(n2.noise2(u * 24, v * 24, 24)), 14) * 0.5;
    const cloud = n3.fbm(u * 6, v * 6, 4, 6) * 0.5 + 0.5;
    let c = mix(MARBLE, hex(0xd9cfbd), cloud * 0.5);
    c = mix(c, MARBLE_VEIN, sat(veins + fine) * 0.7);
    return { c, h: 0.5 - veins * 0.15, r: 0.18 + cloud * 0.12 + veins * 0.15 };
  });
}

export function marbleFloorTex(): TexSet {
  return buildSet('marbleFloor', 1024, 1, (u, v) => {
    // radial council-floor pattern in UV space centered at 0.5
    const dx = u - 0.5, dy = v - 0.5;
    const r = Math.sqrt(dx * dx + dy * dy) * 2;
    const a = Math.atan2(dy, dx);
    const t = n1.fbm(u * 6, v * 6, 5, 6);
    const vein = Math.pow(1 - Math.abs(Math.sin((u * 14 + v * 9 + t * 3.2) * Math.PI * 2)), 18);
    const cloud = n3.fbm(u * 10, v * 10, 4, 10) * 0.5 + 0.5;
    let c = mix(MARBLE, hex(0xd8ceba), cloud * 0.45);
    c = mix(c, MARBLE_VEIN, vein * 0.35);
    // concentric inlays
    const ring = (rr: number, w: number) => (Math.abs(r - rr) < w ? 1 : 0);
    const gold = Math.max(ring(0.18, 0.006), ring(0.42, 0.008), ring(0.75, 0.006), ring(0.95, 0.01));
    const segs = 12;
    const spoke = r > 0.42 && r < 0.75 && Math.abs(((a / (Math.PI * 2)) * segs + 100) % 1 - 0.5) > 0.494 ? 1 : 0;
    const darkBand = r > 0.42 && r < 0.75 ? 1 : 0;
    const center = r < 0.18 ? 1 : 0;
    if (darkBand) c = mix(c, SLATE, 0.55 + cloud * 0.1);
    if (center) c = mix(c, hex(0xbfa77a), 0.35);
    const g = Math.max(gold, spoke);
    if (g) c = mix(GOLD, hex(0xf0d58a), cloud * 0.5);
    return { c, h: 0.5 - g * 0.15 + vein * -0.05, r: g ? 0.3 : darkBand ? 0.35 : 0.15 + cloud * 0.1 };
  });
}

export function slateTex(): TexSet {
  return buildSet('slate', 512, 1, (u, v) => {
    const bx = u * 4, by = v * 8;
    const row = Math.floor(by);
    const ox = (bx + (row % 2) * 0.5) % 1, oy = by % 1;
    const grout = Math.min(ox, 1 - ox) < 0.02 || Math.min(oy, 1 - oy) < 0.04 ? 1 : 0;
    const f = n1.fbm(u * 8, v * 8, 5, 8) * 0.5 + 0.5;
    const grain = n2.noise2(u * 256, v * 256, 256) * 0.5 + 0.5;
    let c = mix(SLATE, hex(0x606776), f * 0.6);
    c = mul(c, 0.92 + grain * 0.1 - grout * 0.35);
    return { c, h: 0.6 + f * 0.2 - grout * 0.5, r: 0.55 + f * 0.25 };
  });
}

export function goldTex(): TexSet {
  return buildSet('gold', 256, 1, (u, v) => {
    const brushed = n1.noise2(u * 2, v * 128, 128) * 0.5 + 0.5;
    const f = n2.fbm(u * 4, v * 4, 3, 4) * 0.5 + 0.5;
    const c = mix(GOLD, hex(0xf2d68e), brushed * 0.5 + f * 0.2);
    return { c, h: brushed * 0.5, r: 0.3 + brushed * 0.2 };
  });
}

// ---------------------------------------------------------------- Shared / characters
export function clothTex(): TexSet {
  return buildSet('cloth', 512, 1, (u, v) => {
    const N = 160;
    const wx = Math.sin(u * Math.PI * 2 * N) * 0.5 + 0.5;
    const wy = Math.sin(v * Math.PI * 2 * N) * 0.5 + 0.5;
    const weave = (Math.floor(u * N) + Math.floor(v * N)) % 2 === 0 ? wx : wy;
    const f = n1.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5;
    const slub = n2.noise2(u * 6, v * 90, 6) * 0.5 + 0.5;
    const fold = Math.sin((u * 3 + f * 0.8) * Math.PI * 2) * 0.5 + 0.5;
    const l = 0.86 + weave * 0.025 + f * 0.08 + slub * 0.03 - fold * 0.06;
    return { c: [l, l, l], h: fold * 0.55 + f * 0.35 + slub * 0.1, r: 0.86 + weave * 0.08 };
  });
}

export function leatherTex(): TexSet {
  return buildSet('leather', 256, 1, (u, v) => {
    const cell = n2.ridge(u * 16, v * 16, 3, 16);
    const f = n1.fbm(u * 6, v * 6, 3, 6) * 0.5 + 0.5;
    const l = 0.75 + f * 0.2 - Math.pow(cell, 4) * 0.15;
    return { c: [l, l * 0.98, l * 0.95], h: 1 - Math.pow(cell, 4), r: 0.55 + f * 0.25 };
  });
}

export function skinTex(): TexSet {
  return buildSet('skin', 128, 1, (u, v) => {
    const f = n1.fbm(u * 8, v * 8, 4, 8) * 0.5 + 0.5;
    const pore = n2.noise2(u * 64, v * 64, 64) * 0.5 + 0.5;
    const l = 0.92 + f * 0.08;
    return { c: [l, l * 0.985, l * 0.975], h: pore * 0.4 + f * 0.3, r: 0.55 + pore * 0.15 };
  });
}

export function metalTex(): TexSet {
  return buildSet('metal', 256, 1, (u, v) => {
    const brushed = n1.noise2(u * 256, v * 3, 256) * 0.5 + 0.5;
    const knurl = Math.sin(v * Math.PI * 2 * 24) * 0.5 + 0.5;
    const l = 0.7 + brushed * 0.25;
    return { c: [l, l, l * 1.02], h: brushed * 0.3 + knurl * 0.5, r: 0.25 + brushed * 0.25 };
  });
}

export function hullTex(): TexSet {
  return buildSet('hull', 512, 1, (u, v) => {
    const px = (u * 6) % 1, py = (v * 4) % 1;
    const panel = Math.min(px, 1 - px, py, 1 - py) < 0.01 ? 1 : 0;
    const f = n1.fbm(u * 8, v * 8, 4, 8) * 0.5 + 0.5;
    const grime = sstep(0.6, 0.85, n3.fbm(u * 3, v * 3, 4, 3) * 0.5 + 0.5);
    const stripe = Math.abs(v - 0.5) < 0.035 ? 1 : 0;
    let c: RGB = mix(hex(0xe8e4dc), hex(0xcfc9bd), f * 0.5);
    if (stripe) c = hex(0xa8402e);
    c = mix(c, hex(0x8a7f70), grime * 0.35);
    c = mul(c, 1 - panel * 0.35);
    return { c, h: 0.6 - panel * 0.5 + f * 0.1, r: 0.35 + grime * 0.3 + f * 0.1 };
  });
}

// ---------------------------------------------------------------- Simple single textures
const single = new Map<string, THREE.Texture>();

export function radialTex(key: string, stops: [number, string][], size = 128): THREE.Texture {
  const hit = single.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  single.set(key, t);
  return t;
}

export const blobShadowTex = () => radialTex('blob', [[0, 'rgba(20,16,30,0.85)'], [0.45, 'rgba(20,16,30,0.45)'], [1, 'rgba(20,16,30,0)']]);
export const glowTex = () => radialTex('glow', [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]);

export type PlanetKind = 'coruscant' | 'arakoa' | 'ithera' | 'vashka';
export function planetTex(kind: PlanetKind): { map: THREE.Texture; emissive?: THREE.Texture } {
  const key = 'planet_' + kind;
  const w = 1024, h = 512;
  const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const cA = mk(), cE = mk();
  const gA = cA.getContext('2d')!, gE = cE.getContext('2d')!;
  const iA = gA.createImageData(w, h), iE = gE.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const i = (y * w + x) * 4;
      let c: RGB, e: RGB = [0, 0, 0];
      if (kind === 'arakoa') {
        const f = n1.fbm(u * 8, v * 4, 6, 8) * 0.5 + 0.5;
        const band = Math.sin((v * 9 + f * 2.5) * Math.PI) * 0.5 + 0.5;
        c = mix(hex(0xb7773f), hex(0xe2b77a), band * 0.7 + f * 0.3);
        c = mix(c, TERRACOTTA, sstep(0.6, 0.8, n2.fbm(u * 12, v * 6, 4, 12) * 0.5 + 0.5) * 0.5);
        const pole = sstep(0.42, 0.5, Math.abs(v - 0.5));
        c = mix(c, hex(0xf1dfc2), pole * 0.6);
      } else if (kind === 'ithera') {
        const f = n1.fbm(u * 8, v * 4, 6, 8) * 0.5 + 0.5;
        const land = sstep(0.48, 0.56, f);
        c = mix(hex(0x1f4a5c), mix(hex(0x2f5a3a), hex(0x5a6e44), n2.fbm(u * 20, v * 10, 4, 20) * 0.5 + 0.5), land);
        const cloud = sstep(0.52, 0.75, n3.fbm(u * 10 + n1.noise2(u * 3, v * 3, 3), v * 6, 5, 10) * 0.5 + 0.5);
        c = mix(c, hex(0xe6ece8), cloud * 0.85);
      } else if (kind === 'vashka') {
        const f = n1.fbm(u * 10, v * 5, 6, 10) * 0.5 + 0.5;
        c = mix(hex(0x1c1a1e), hex(0x4a4048), f);
        const crack = Math.pow(n2.ridge(u * 14, v * 7, 4, 14), 7);
        const ash = sstep(0.55, 0.8, n3.fbm(u * 6, v * 3, 4, 6) * 0.5 + 0.5);
        c = mix(c, hex(0x8a7e78), ash * 0.4);
        e = [crack * 1.0, crack * 0.32, crack * 0.06];
      } else {
        const f = n1.fbm(u * 16, v * 8, 5, 16) * 0.5 + 0.5;
        const grid = (Math.abs(Math.sin(u * Math.PI * 180)) > 0.97 || Math.abs(Math.sin(v * Math.PI * 90)) > 0.97) ? 1 : 0;
        c = mix(hex(0x2a2e3e), hex(0x5a5f72), f);
        c = mul(c, 1 - grid * 0.3);
        const lights = Math.pow(n2.noise2(u * 420, v * 210, 420) * 0.5 + 0.5, 9) * (0.4 + f);
        const l = sat(lights * 2.2 + grid * f * 0.4);
        e = [l * 1.0, l * 0.62, l * 0.28];
      }
      iA.data[i] = sat(c[0]) * 255; iA.data[i + 1] = sat(c[1]) * 255; iA.data[i + 2] = sat(c[2]) * 255; iA.data[i + 3] = 255;
      iE.data[i] = sat(e[0]) * 255; iE.data[i + 1] = sat(e[1]) * 255; iE.data[i + 2] = sat(e[2]) * 255; iE.data[i + 3] = 255;
    }
  }
  gA.putImageData(iA, 0, 0); gE.putImageData(iE, 0, 0);
  const map = new THREE.CanvasTexture(cA); map.colorSpace = THREE.SRGBColorSpace;
  const emissive = new THREE.CanvasTexture(cE); emissive.colorSpace = THREE.SRGBColorSpace;
  void key;
  return { map, emissive: kind === 'coruscant' || kind === 'vashka' ? emissive : undefined };
}

/** Standard PBR material built from a procedural set. */
export function pbr(set: TexSet, opts: THREE.MeshStandardMaterialParameters & { bump?: number } = {}): THREE.MeshStandardMaterial {
  const { bump = 1, ...rest } = opts;
  return new THREE.MeshStandardMaterial({
    map: set.map,
    bumpMap: set.bumpMap,
    bumpScale: bump,
    roughnessMap: set.roughnessMap,
    roughness: 1,
    metalness: 0,
    ...rest,
  });
}

// ---------------------------------------------------------------- Nihil campaign worlds
/** Wet jungle floor: dark loam, moss patches, glossy puddles. */
export function mossTex(): TexSet {
  return buildSet('moss', 512, 1, (u, v) => {
    const f = n1.fbm(u * 6, v * 6, 5, 6) * 0.5 + 0.5;
    const moss = sstep(0.45, 0.65, n2.fbm(u * 10, v * 10, 4, 10) * 0.5 + 0.5);
    const puddle = sstep(0.68, 0.74, n3.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5);
    const grain = n1.noise2(u * 200, v * 200, 200) * 0.5 + 0.5;
    let c = mix(hex(0x3a3226), hex(0x4e5a34), moss);
    c = mix(c, hex(0x6a7a48), moss * f * 0.4);
    c = mul(c, 0.85 + grain * 0.2);
    c = mix(c, hex(0x2a3034), puddle * 0.7);
    return { c, h: 0.5 + moss * 0.3 + grain * 0.2 - puddle * 0.5, r: 0.9 - puddle * 0.75 };
  });
}

/** Volcanic basalt: near-black stone, ash dusting and hairline cracks. */
export function basaltTex(): TexSet {
  return buildSet('basalt', 512, 1, (u, v) => {
    const f = n1.fbm(u * 6, v * 6, 5, 6) * 0.5 + 0.5;
    const cell = n2.ridge(u * 8, v * 8, 4, 8);
    const crack = Math.pow(cell, 9);
    const ash = sstep(0.5, 0.75, n3.fbm(u * 5, v * 5, 4, 5) * 0.5 + 0.5);
    const grain = n1.noise2(u * 220, v * 220, 220) * 0.5 + 0.5;
    let c = mix(hex(0x2a282c), hex(0x3c383c), f);
    c = mix(c, hex(0x7a726c), ash * 0.55);
    c = mul(c, 0.85 + grain * 0.2);
    c = mix(c, hex(0x120f10), crack * 0.8);
    return { c, h: 0.6 - crack * 0.6 + grain * 0.2 + ash * 0.1, r: 0.85 - ash * 0.1 };
  });
}

/** Glow map for basalt: thin ember seams for emissiveMap (kept dim; no bloom). */
export function emberTex(): THREE.CanvasTexture {
  const set = buildSet('ember', 512, 1, (u, v) => {
    const cell = n2.ridge(u * 8, v * 8, 4, 8);
    const crack = Math.pow(cell, 14) * sstep(0.45, 0.7, n1.fbm(u * 3, v * 3, 3, 3) * 0.5 + 0.5);
    return { c: [crack, crack * 0.35, crack * 0.08], h: 0, r: 0 };
  });
  return set.map;
}

/** Equirectangular nebula sky for space: muted indigo, teal and dusty rose gas with stars. */
export function nebulaTex(): THREE.CanvasTexture {
  const w = 1024, h = 512;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  const A = hex(0x0b0d18), B = hex(0x2a3a5a), C = hex(0x2f6a6e), D = hex(0x7a4a5e);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const band = Math.exp(-Math.pow((v - 0.52 + n1.noise2(u * 3, 0.5, 3) * 0.08) * 4.5, 2));
      const f1 = n1.fbm(u * 6, v * 3, 6, 6) * 0.5 + 0.5;
      const f2 = n2.fbm(u * 10 + 4, v * 5, 5, 10) * 0.5 + 0.5;
      const f3 = n3.fbm(u * 4, v * 2, 4, 4) * 0.5 + 0.5;
      let col = A;
      col = mix(col, B, sstep(0.35, 0.8, f1) * (0.35 + band * 0.65));
      col = mix(col, C, sstep(0.55, 0.85, f2) * band * 0.7);
      col = mix(col, D, sstep(0.6, 0.9, f3) * band * 0.55);
      const dark = sstep(0.55, 0.75, n2.fbm(u * 12, v * 6, 4, 12) * 0.5 + 0.5) * band;
      col = mul(col, 1 - dark * 0.55);
      const star = n3.noise2(u * 900, v * 450, 900);
      const st = star > 0.86 ? (star - 0.86) * 7 : 0;
      const i = (y * w + x) * 4;
      img.data[i] = sat(col[0] + st) * 255; img.data[i + 1] = sat(col[1] + st) * 255; img.data[i + 2] = sat(col[2] + st * 1.1) * 255; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/** Patchwork starship plating for Nihil craft: mismatched panels, scorch marks, rivets. */
export function patchTex(): TexSet {
  return buildSet('patch', 512, 1, (u, v) => {
    const px = Math.floor(u * 5 + n1.noise2(v * 3, 0.3, 3) * 0.6), py = Math.floor(v * 7);
    const id = ((px * 73856093) ^ (py * 19349663)) >>> 0;
    const tint = (id % 5) / 4;
    const fx = (u * 5) % 1, fy = (v * 7) % 1;
    const seam = Math.min(fx, 1 - fx, fy, 1 - fy) < 0.02 ? 1 : 0;
    const scorch = sstep(0.6, 0.85, n2.fbm(u * 5, v * 5, 4, 5) * 0.5 + 0.5);
    const grain = n3.noise2(u * 180, v * 180, 180) * 0.5 + 0.5;
    let c = mix(hex(0x8a8478), hex(0xb7ae9c), tint);
    c = mix(c, hex(0x2a2420), scorch * 0.6);
    c = mul(c, (0.88 + grain * 0.14) * (1 - seam * 0.45));
    return { c, h: 0.6 - seam * 0.5 + grain * 0.15, r: 0.5 + scorch * 0.4 + tint * 0.1 };
  });
}
