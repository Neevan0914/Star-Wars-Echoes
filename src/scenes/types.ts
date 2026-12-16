import type * as THREE from 'three';
import type { GameRenderer } from '../core/renderer';
import type { Input } from '../core/input';
import type { HUD } from '../ui/hud';
import type { Stats } from '../game/stats';
import type { JediLook } from '../game/config';

export type SceneName = 'creator' | 'council' | 'travel' | 'arakoa';

export interface Ctx {
  renderer: GameRenderer;
  input: Input;
  hud: HUD;
  stats: Stats;
  look: JediLook;
  goto: (name: SceneName) => void;
  paused: boolean;
}

export interface GameScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Whether this scene wants pointer lock for mouse-look. */
  wantsLock: boolean;
  enter(): void;
  update(dt: number): void;
  exit(): void;
}
