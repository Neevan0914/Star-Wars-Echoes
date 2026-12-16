/** Seeded, tileable value/gradient noise utilities for procedural textures & terrain. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Noise {
  private perm = new Uint16Array(512);
  private gx = new Float32Array(256);
  private gy = new Float32Array(256);

  constructor(seed = 1) {
    const rnd = mulberry32(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) {
      const a = rnd() * Math.PI * 2;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }

  private grad(ix: number, iy: number, x: number, y: number) {
    const h = this.perm[(this.perm[ix & 255] + iy) & 511] & 255;
    return this.gx[h] * x + this.gy[h] * y;
  }

  /** 2D gradient noise in ~[-1,1]. If period > 0 the result tiles with that period. */
  noise2(x: number, y: number, period = 0): number {
    let x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    let x1 = x0 + 1, y1 = y0 + 1;
    if (period > 0) {
      x0 = ((x0 % period) + period) % period; y0 = ((y0 % period) + period) % period;
      x1 = ((x1 % period) + period) % period; y1 = ((y1 % period) + period) % period;
    }
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const n00 = this.grad(x0, y0, fx, fy);
    const n10 = this.grad(x1, y0, fx - 1, fy);
    const n01 = this.grad(x0, y1, fx, fy - 1);
    const n11 = this.grad(x1, y1, fx - 1, fy - 1);
    const nx0 = n00 + u * (n10 - n00);
    const nx1 = n01 + u * (n11 - n01);
    return (nx0 + v * (nx1 - nx0)) * 1.414;
  }

  /** Fractal sum; tileable when period>0 (period doubles each octave). */
  fbm(x: number, y: number, octaves = 5, period = 0, lacunarity = 2, gain = 0.5): number {
    let amp = 0.5, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise2(x * freq, y * freq, period > 0 ? period * freq : 0);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  ridge(x: number, y: number, octaves = 4, period = 0): number {
    let amp = 0.5, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise2(x * freq, y * freq, period > 0 ? period * freq : 0));
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }
}

export const globalNoise = new Noise(1337);
