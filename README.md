# Echoes of the Light — A High Republic Tale

A personal, non-commercial fan project: a browser-based 3D third-person action-RPG built with
**TypeScript + Vite + Three.js**. Every model, texture and sound is generated procedurally at runtime —
there are no external model, image or audio files.

## Run it

```bash
npm install
npm run dev
```

Then open the printed local URL (usually http://localhost:5173). `npm run build` produces a static build in `dist/`.

**Single-file version:** `echoes-of-the-light.html` in the repo root is the whole game in one self-contained file —
download it and open it in Chrome, Edge or Firefox; no server or internet needed. Regenerate it after changes with
`npm run build:single`.

## Story

**Chapter I · The Sith of Arakoa**
1. **Forge your Jedi** — name, robes, skin tone, hair/hood, kyber crystal color and hilt style, with a live preview.
2. **The High Council** — receive your mission on Coruscant: hunt down the Sith Lord **Darth Vexion**.
3. **Arakoa** — fight scavengers, defeat the Sith apprentice **Vael Morrin**, then Vexion himself in a three-phase duel.

**Chapter II · Ambush on the Paths** — a space battle in the Kur Nebula. Fly your starfighter against Nihil
Strikers, stop the bombers hunting the medical frigate *Hesper's Light*, then destroy a Nihil Stormship's shield
turrets and reactor core.

**Chapter III · The Nameless** — on the rain-soaked jungle world **Ithera**, retake an overrun Republic outpost from
Nihil raiders (rifle Strikes, axe-wielding Marauders, gas grenadiers), then face the **Nameless**: a Force-feeding
creature that drains your Force and makes your powers fail while you are near it.

**Chapter IV · The Eye of the Nihil** — on the ash world **Vashka**, fight through the Path-engine yards, defeat
Tempest Runner Dravva Kell, and confront **Marchion Ro**, the Eye of the Nihil (pistol volleys, gas storms,
Path-jump blinks and Force-dampening pulses).

Dying respawns you at the last checkpoint with full health and Force; the current area resets. XP and levels are
kept. Your progress is saved at the start of each chapter, and the menu offers **Continue**.

## Controls

| Input | Action |
| --- | --- |
| WASD / Shift | Move / sprint |
| Mouse | Orbit camera (click the game to capture the mouse) |
| Left click | Lightsaber combo (3 hits, the last is heavy) |
| Right click (hold) | Block — tap just before a hit to **parry** (staggers the attacker); blocking deflects blaster bolts |
| Space | Dodge roll (brief invulnerability) |
| Q | Force Push — knockback, staggers, reflects projectiles (30 Force) |
| E | Force Heal (50 Force) / interact |
| Tab / middle click | Toggle lock-on |
| F | Ignite / extinguish saber (out of combat) |
| H | Toggle controls panel |
| Esc | Pause / release mouse |

**Starfighter (Chapter II):** mouse steers, <kbd>A</kbd>/<kbd>D</kbd> roll, <kbd>W</kbd>/<kbd>S</kbd> throttle,
<kbd>Shift</kbd> boost, left click lasers, hold right click to lock on and release to fire a homing torpedo,
<kbd>Space</kbd> evasive barrel roll, <kbd>Tab</kbd> cycle targets.

Defeated enemies grant XP; each level raises max health, saber damage and Force regeneration.

## Tech notes

- `src/core/renderer.ts` — WebGL renderer (pixel ratio capped at 2, ACES Filmic, soft PCF shadows) and a
  **selective UnrealBloom** pipeline: only objects on the bloom layer (blades, bolts, holograms, pickups, hazards) glow.
- `src/core/textures.ts` — procedural CanvasTexture albedo / bump / roughness sets (sand, sandstone, marble, slate, gold, cloth…).
- `src/core/audio.ts` — synthesized Web Audio SFX (saber hum that follows swing speed, clashes, blasters, Force powers, wind).
- `src/game/` — rigged procedural humanoids with keyframed pose clips, lightsabers + trail ribbons, particles, player, enemies, combat world.
- `src/scenes/` — character creator, Council chamber, travel cinematic, the space battle, and the ground levels
  (`level.ts` is the shared zone/checkpoint engine used by Arakoa, Ithera and Vashka).
- `src/game/nihil.ts` — Nihil raiders, the Nameless creature, the Tempest Runner and Marchion Ro.

Append `?scene=council`, `?scene=arakoa`, `?scene=space`, `?scene=ithera` or `?scene=vashka` to the URL to jump straight to a scene while testing.
