/** Persistent RPG progression shared across scenes. */
export class Stats {
  level = 1;
  xp = 0;
  deaths = 0;
  kills = 0;
  startTime = performance.now();

  get xpToNext() { return Math.round(80 * Math.pow(this.level, 1.35)); }
  get maxHp() { return 100 + (this.level - 1) * 18; }
  get maxForce() { return 100 + (this.level - 1) * 5; }
  get saberDamage() { return 14 * (1 + (this.level - 1) * 0.14); }
  get forceRegen() { return 7 * (1 + (this.level - 1) * 0.12); }

  /** Adds XP; returns number of levels gained. */
  addXp(n: number): number {
    this.xp += n;
    let gained = 0;
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      gained++;
    }
    return gained;
  }
}
