import type * as THREE from 'three';
import type { GameRenderer } from '../core/renderer';
import type { Input } from '../core/input';
import type { HUD } from '../ui/hud';
import type { Stats } from '../game/stats';
import type { JediLook } from '../game/config';
import type { PlanetKind } from '../core/textures';

export type SceneName = 'creator' | 'council' | 'travel' | 'arakoa' | 'space' | 'ithera' | 'vashka';

/** A hyperspace hop between two locations, played by the travel scene. */
export interface TravelPlan {
  from: PlanetKind | 'nebula';
  /** null: end in hyperspace (the next scene plays its own arrival) */
  to: PlanetKind | null;
  next: SceneName;
  fromCaption: [string, string];
  toCaption: [string, string];
}

export interface Ctx {
  renderer: GameRenderer;
  input: Input;
  hud: HUD;
  stats: Stats;
  look: JediLook;
  goto: (name: SceneName) => void;
  paused: boolean;
  travel: TravelPlan;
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
