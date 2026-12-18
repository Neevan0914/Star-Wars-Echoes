import type { Ctx, SceneName } from '../scenes/types';
import type { JediLook } from './config';

const KEY = 'echoes-of-the-light/save-v1';

export interface SaveData {
  scene: SceneName;
  look: JediLook;
  stats: { level: number; xp: number; deaths: number; kills: number; played: number };
}

export const CHAPTERS: Partial<Record<SceneName, string>> = {
  arakoa: 'Chapter I · The Sith of Arakoa',
  space: 'Chapter II · Ambush on the Paths',
  ithera: 'Chapter III · The Nameless',
  vashka: 'Chapter IV · The Eye of the Nihil',
};

/** Remember the chapter the player has reached (called when a chapter begins). */
export function saveProgress(ctx: Ctx, scene: SceneName) {
  const st = ctx.stats;
  const data: SaveData = {
    scene, look: ctx.look,
    stats: { level: st.level, xp: st.xp, deaths: st.deaths, kills: st.kills, played: (performance.now() - st.startTime) / 1000 },
  };
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage unavailable: play on without saving */ }
}

export function loadProgress(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    return d && d.scene && CHAPTERS[d.scene] ? d : null;
  } catch { return null; }
}

export function clearProgress() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function restoreProgress(ctx: Ctx, d: SaveData) {
  ctx.look = { ...d.look };
  const st = ctx.stats;
  st.level = d.stats.level; st.xp = d.stats.xp; st.deaths = d.stats.deaths; st.kills = d.stats.kills;
  st.startTime = performance.now() - d.stats.played * 1000;
}
