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

1. **Forge your Jedi** — name, robes, skin tone, hair/hood, kyber crystal color and hilt style, with a live rotating preview.
2. **The High Council** — walk into the sunlit Council chamber on Coruscant and receive your mission: hunt down the Sith Lord **Darth Vexion**.
3. **The journey** — depart Coruscant, jump to hyperspace, and arrive over the desert world **Arakoa** (press Space to skip).
4. **Arakoa** — fight through the Landing Flats and the Rakkan scavenger camp, defeat the Sith apprentice **Vael Morrin** in the Ruins of Kesh-Tal…
5. **…and face Darth Vexion** in his Sanctum: a three-phase duel (saber combos → saber-staff, thrown saber and Force lightning → ground eruptions and dark-orb volleys).

Dying respawns you at the last checkpoint beacon with full health and Force; the current area's enemies reset. XP and levels are kept.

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

Defeated enemies grant XP; each level raises max health, saber damage and Force regeneration.

## Tech notes

- `src/core/renderer.ts` — WebGL renderer (pixel ratio capped at 2, ACES Filmic, soft PCF shadows) and a
  **selective UnrealBloom** pipeline: only objects on the bloom layer (blades, bolts, holograms, pickups, hazards) glow.
- `src/core/textures.ts` — procedural CanvasTexture albedo / bump / roughness sets (sand, sandstone, marble, slate, gold, cloth…).
- `src/core/audio.ts` — synthesized Web Audio SFX (saber hum that follows swing speed, clashes, blasters, Force powers, wind).
- `src/game/` — rigged procedural humanoids with keyframed pose clips, lightsabers + trail ribbons, particles, player, enemies, combat world.
- `src/scenes/` — character creator, Council chamber, travel cinematic, Arakoa.

Append `?scene=council`, `?scene=travel` or `?scene=arakoa` to the URL to jump straight to a scene while testing.
