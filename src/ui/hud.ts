import * as THREE from 'three';

const el = (tag: string, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

/** DOM-based HUD and overlays. All transitions are CSS-eased. */
export class HUD {
  root: HTMLElement;
  private hud = el('div', 'hud');
  private nameEl = el('span', 'nm');
  private lvEl = el('span', 'lv');
  private hpFill = el('div', 'fill'); private hpGhost = el('div', 'ghost'); private hpLabel = el('span', 'label');
  private fFill = el('div', 'fill'); private fGhost = el('div', 'ghost'); private fLabel = el('span', 'label');
  private xpFill = el('div', 'fill');
  private forceBar!: HTMLElement;
  private objT = el('div', 't'); private objZone = el('div', 'zone');
  private boss = el('div', 'boss'); private bossName = el('div', 'nm'); private bossSub = el('div', 'sub'); private bossFill = el('div', 'fill'); private bossGhost = el('div', 'ghost'); private bossPips = el('div', 'pips');
  private toastEl = el('div', 'toast');
  private promptEl = el('div', 'prompt');
  private subEl = el('div', 'subtitle');
  private dialogEl = el('div', 'dialog');
  private reticle = el('div', 'reticle');
  private help = el('div', 'help');
  private vignette = el('div', 'vignette');
  private lowhp = el('div', 'lowhp');
  fade = el('div', 'fade');
  private abilities: Record<string, { root: HTMLElement; cd: HTMLElement }> = {};
  private toastTimer = 0;
  private subTimer = 0;
  private dmgLayer = el('div');
  private lastHp = -1;
  private lastF = -1;

  constructor() {
    this.root = document.getElementById('ui')!;
    const status = el('div', 'status');
    const who = el('div', 'who');
    who.append(this.nameEl, this.lvEl);
    const hp = el('div', 'bar hp'); hp.append(this.hpGhost, this.hpFill, this.hpLabel);
    const fb = el('div', 'bar force'); fb.append(this.fGhost, this.fFill, this.fLabel);
    this.forceBar = fb;
    const xp = el('div', 'bar xp'); xp.append(this.xpFill);
    status.append(who, hp, fb, xp);

    const ab = el('div', 'abilities');
    const mk = (id: string, key: string, icon: string, name: string) => {
      const r = el('div', 'ability', `<span class="key">${key}</span><span class="ic">${icon}</span><span class="nm">${name}</span>`);
      const cd = el('div', 'cd'); r.append(cd); ab.append(r);
      this.abilities[id] = { root: r, cd };
    };
    mk('push', 'Q', '✋', 'Push');
    mk('heal', 'E', '✚', 'Heal');
    mk('dodge', '␣', '↻', 'Roll');

    const obj = el('div', 'objective');
    obj.append(el('div', 'h', 'Objective'), this.objT, this.objZone);

    const bossBar = el('div', 'bar'); bossBar.append(this.bossGhost, this.bossFill);
    this.boss.append(this.bossSub, this.bossName, bossBar, this.bossPips);

    this.help.innerHTML = `<div class="h">CONTROLS</div>
      <kbd>WASD</kbd> Move &nbsp; <kbd>Shift</kbd> Sprint<br>
      <kbd>LMB</kbd> Saber combo &nbsp; <kbd>RMB</kbd> Block / Parry<br>
      <kbd>Space</kbd> Dodge roll &nbsp; <kbd>Tab</kbd>/<kbd>MMB</kbd> Lock-on<br>
      <kbd>Q</kbd> Force Push &nbsp; <kbd>E</kbd> Force Heal / Interact<br>
      <kbd>F</kbd> Toggle saber &nbsp; <kbd>H</kbd> Hide help &nbsp; <kbd>Esc</kbd> Pause`;

    this.hud.append(status, ab, obj, this.boss, this.toastEl, this.promptEl, this.subEl, this.dialogEl, this.reticle, this.help, this.dmgLayer);
    this.root.append(this.lowhp, this.vignette, this.vignetteDread, this.hud, this.fade);
  }

  show(on: boolean) { this.hud.classList.toggle('show', on); }

  private chapterEl = el('div', 'chapter');
  /** Centered chapter title card that fades in and out. */
  chapter(kicker: string, title: string, dur = 4) {
    if (!this.chapterEl.parentElement) this.root.append(this.chapterEl);
    this.chapterEl.innerHTML = `<div class="k">${kicker}</div><div class="t">${title}</div>`;
    this.chapterEl.classList.remove('show');
    void this.chapterEl.offsetWidth;
    this.chapterEl.classList.add('show');
    setTimeout(() => this.chapterEl.classList.remove('show'), dur * 1000);
  }

  private terrorLevel = -1;
  /** Drains color from the view while a Force-feeding creature is near (0..1). */
  setTerror(k: number) {
    const q = Math.round(k * 20) / 20;
    if (q === this.terrorLevel) return;
    this.terrorLevel = q;
    const cv = document.querySelector('#app canvas') as HTMLElement | null;
    if (cv) cv.style.filter = q > 0 ? `saturate(${1 - q * 0.75}) brightness(${1 - q * 0.12})` : '';
    this.vignetteDread.style.opacity = String(q);
  }
  private vignetteDread = (() => { const v = el('div', 'dread'); return v; })();

  /** Replace the ability slots (e.g. starfighter controls in space). */
  configureAbilities(list: { id: string; key: string; icon: string; name: string }[]) {
    const wrap = this.hud.querySelector('.abilities') as HTMLElement;
    wrap.innerHTML = '';
    this.abilities = {};
    for (const a of list) {
      const r = el('div', 'ability', `<span class="key">${a.key}</span><span class="ic">${a.icon}</span><span class="nm">${a.name}</span>`);
      const cd = el('div', 'cd'); r.append(cd); wrap.append(r);
      this.abilities[a.id] = { root: r, cd };
    }
  }
  defaultAbilities() {
    this.configureAbilities([{ id: 'push', key: 'Q', icon: '✋', name: 'Push' }, { id: 'heal', key: 'E', icon: '✚', name: 'Heal' }, { id: 'dodge', key: '␣', icon: '↻', name: 'Roll' }]);
  }
  private defaultHelp = '';
  setHelp(html: string | null) {
    if (!this.defaultHelp) this.defaultHelp = this.help.innerHTML;
    this.help.innerHTML = html ?? this.defaultHelp;
  }
  setBarLabels(top: string, second: string) {
    (this.hud.querySelector('.bar.hp') as HTMLElement).dataset.name = top;
    (this.hud.querySelector('.bar.force') as HTMLElement).dataset.name = second;
  }
  showCombatUI(on: boolean) {
    for (const k in this.abilities) this.abilities[k].root.parentElement!.style.display = on ? '' : 'none';
    (this.hud.querySelector('.status') as HTMLElement).style.display = on ? '' : 'none';
    this.help.style.display = on ? '' : 'none';
  }
  toggleHelp() { this.help.classList.toggle('hide'); }

  setName(name: string, level: number) {
    this.nameEl.textContent = name;
    this.lvEl.textContent = `Lv ${level}`;
  }

  setBars(hp: number, maxHp: number, f: number, maxF: number, xp: number, xpNext: number) {
    const hpP = Math.max(0, hp / maxHp) * 100;
    if (Math.abs(hpP - this.lastHp) > 0.05) {
      this.hpFill.style.width = hpP + '%';
      this.hpGhost.style.width = hpP + '%';
      this.hpLabel.textContent = `${Math.ceil(hp)} / ${maxHp}`;
      this.lastHp = hpP;
      this.lowhp.style.opacity = hpP < 25 ? '1' : '0';
    }
    const fP = Math.max(0, f / maxF) * 100;
    if (Math.abs(fP - this.lastF) > 0.05) {
      this.fFill.style.width = fP + '%';
      this.fGhost.style.width = fP + '%';
      this.fLabel.textContent = `${Math.floor(f)}`;
      this.lastF = fP;
    }
    this.xpFill.style.width = (xp / xpNext) * 100 + '%';
  }

  forceDenied() {
    this.forceBar.classList.remove('flash');
    void this.forceBar.offsetWidth;
    this.forceBar.classList.add('flash');
  }

  setAbility(id: string, cooldown01: number, affordable: boolean) {
    const a = this.abilities[id];
    if (!a) return;
    a.cd.style.height = cooldown01 * 100 + '%';
    a.root.classList.toggle('off', !affordable);
  }

  setObjective(text: string, zone = '') {
    this.objT.style.opacity = '0';
    setTimeout(() => { this.objT.textContent = text; this.objT.style.opacity = '1'; }, 250);
    this.objZone.textContent = zone;
  }

  showBoss(name: string, sub: string, phases = 1) {
    this.bossName.textContent = name;
    this.bossSub.textContent = sub;
    this.bossPips.innerHTML = '';
    for (let i = 0; i < phases; i++) this.bossPips.append(el('div', 'pip'));
    this.bossPips.style.display = phases > 1 ? '' : 'none';
    this.bossFill.style.width = '100%'; this.bossGhost.style.width = '100%';
    this.boss.classList.add('show');
  }
  setBoss(hp01: number, phase = 0) {
    const p = Math.max(0, hp01) * 100 + '%';
    this.bossFill.style.width = p; this.bossGhost.style.width = p;
    this.bossPips.querySelectorAll('.pip').forEach((e, i) => e.classList.toggle('spent', i < phase));
  }
  hideBoss() { this.boss.classList.remove('show'); }

  toast(big: string, small = '', dur = 2.4) {
    this.toastEl.innerHTML = `<div class="big">${big}</div>${small ? `<div class="small">${small}</div>` : ''}`;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), dur * 1000);
  }

  prompt(html: string | null) {
    if (html) { this.promptEl.innerHTML = html; this.promptEl.classList.add('show'); }
    else this.promptEl.classList.remove('show');
  }

  say(speaker: string, text: string, dur = 4, sith = false) {
    this.subEl.innerHTML = `<span class="sp ${sith ? 'sith' : ''}">${speaker}</span>${text}`;
    this.subEl.classList.add('show');
    clearTimeout(this.subTimer);
    this.subTimer = window.setTimeout(() => this.subEl.classList.remove('show'), dur * 1000);
  }

  private typeTimer = 0;
  dialogFull = true;
  private fullText = '';
  dialog(speaker: string | null, text = '') {
    if (!speaker) { this.dialogEl.classList.remove('show'); return; }
    this.dialogEl.innerHTML = `<div class="sp">${speaker}</div><div class="tx"></div><div class="nx"><kbd>E</kbd> / <kbd>Click</kbd> continue</div>`;
    this.dialogEl.classList.add('show');
    const tx = this.dialogEl.querySelector('.tx')!;
    this.fullText = text;
    this.dialogFull = false;
    let i = 0;
    clearInterval(this.typeTimer);
    this.typeTimer = window.setInterval(() => {
      i += 2;
      tx.textContent = text.slice(0, i);
      if (i >= text.length) { clearInterval(this.typeTimer); this.dialogFull = true; }
    }, 22);
  }
  completeDialog() {
    clearInterval(this.typeTimer);
    const tx = this.dialogEl.querySelector('.tx');
    if (tx) tx.textContent = this.fullText;
    this.dialogFull = true;
  }

  hurtFlash(strength = 1) {
    this.vignette.style.transition = 'none';
    this.vignette.style.opacity = String(Math.min(1, 0.5 + strength * 0.5));
    void this.vignette.offsetWidth;
    this.vignette.style.transition = 'opacity 0.5s ease-out';
    this.vignette.style.opacity = '0';
  }

  setReticle(screen: { x: number; y: number } | null) {
    if (!screen) { this.reticle.classList.remove('show'); return; }
    this.reticle.classList.add('show');
    this.reticle.style.left = screen.x + 'px';
    this.reticle.style.top = screen.y + 'px';
  }

  damageNumber(world: THREE.Vector3, camera: THREE.Camera, text: string, kind: 'normal' | 'crit' | 'player' | 'info' = 'normal') {
    const v = world.clone().project(camera);
    if (v.z > 1) return;
    const x = (v.x * 0.5 + 0.5) * window.innerWidth, y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    const d = el('div', 'dmg ' + kind, text);
    d.style.left = x + (Math.random() * 30 - 15) + 'px';
    d.style.top = y + 'px';
    this.dmgLayer.append(d);
    requestAnimationFrame(() => {
      d.style.transform = `translate(-50%, -${40 + Math.random() * 20}px) scale(${kind === 'crit' ? 1.15 : 1})`;
      d.style.opacity = '0';
    });
    setTimeout(() => d.remove(), 850);
  }

  fadeTo(black: boolean): Promise<void> {
    this.fade.classList.toggle('on', black);
    return new Promise((r) => setTimeout(r, 720));
  }

  overlay(cls: string, html: string): HTMLElement {
    const o = el('div', 'overlay ' + cls, `<div>${html}</div>`);
    this.root.append(o);
    requestAnimationFrame(() => requestAnimationFrame(() => o.classList.add('show')));
    return o;
  }
  removeOverlay(o: HTMLElement) {
    o.classList.remove('show');
    setTimeout(() => o.remove(), 600);
  }
}
