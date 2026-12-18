import './style.css';
import { GameRenderer } from './core/renderer';
import { Input } from './core/input';
import { sfx } from './core/audio';
import { HUD } from './ui/hud';
import { Stats } from './game/stats';
import { defaultLook } from './game/config';
import type { Ctx, GameScene, SceneName } from './scenes/types';
import { CreatorScene } from './scenes/creator';
import { CouncilScene } from './scenes/council';
import { TravelScene } from './scenes/travel';
import { ArakoaScene } from './scenes/arakoa';
import { SpaceScene } from './scenes/space';
import { ItheraScene } from './scenes/ithera';
import { VashkaScene } from './scenes/vashka';

class Game {
  ctx: Ctx;
  current: GameScene | null = null;
  private last = performance.now();
  private pauseEl: HTMLElement | null = null;
  private switching = false;
  private unlockedT = 0;

  constructor() {
    const app = document.getElementById('app')!;
    const renderer = new GameRenderer(app);
    const input = new Input(renderer.renderer.domElement);
    const hud = new HUD();
    this.ctx = {
      renderer, input, hud, stats: new Stats(), look: defaultLook(), goto: (n) => this.goto(n), paused: false,
      travel: { from: 'coruscant', to: 'arakoa', next: 'arakoa', fromCaption: ['Coruscant', 'Departing the Core'], toCaption: ['Arakoa', 'Outer Rim · The Vexion Trail'] },
    };

    renderer.renderer.domElement.addEventListener('click', () => {
      sfx.init();
      if (this.current?.wantsLock && !this.ctx.paused) input.requestLock();
    });
    window.addEventListener('keydown', () => sfx.init(), { once: true });
    input.onLockChange = (locked) => {
      if (!this.current?.wantsLock) return;
      if (!locked && !this.switching) this.setPaused(true);
    };
    if (new URLSearchParams(location.search).has('debug')) (window as any).game = this;
    const start = (new URLSearchParams(location.search).get('scene') as SceneName) || 'creator';
    this.goto(start, true);
    requestAnimationFrame(this.loop);
  }

  setPaused(p: boolean) {
    this.ctx.paused = p;
    if (p && !this.pauseEl) {
      this.pauseEl = this.ctx.hud.overlay('pause interactive', `<h1>Paused</h1><p>The Force is patient.</p><p><button class="btn">Continue</button></p><p style="font-size:.8em;opacity:.7">Continuing captures the mouse for camera control · <kbd>Esc</kbd> releases it · <kbd>H</kbd> toggles the controls panel</p>`);
      this.pauseEl.querySelector('button')!.addEventListener('click', () => {
        sfx.uiConfirm();
        this.ctx.input.requestLock();
        this.setPaused(false);
      });
    } else if (!p && this.pauseEl) {
      this.ctx.hud.removeOverlay(this.pauseEl);
      this.pauseEl = null;
    }
  }

  goto(name: SceneName, instant = false) {
    const make = (): GameScene => {
      switch (name) {
        case 'creator': return new CreatorScene(this.ctx);
        case 'council': return new CouncilScene(this.ctx);
        case 'travel': return new TravelScene(this.ctx);
        case 'arakoa': return new ArakoaScene(this.ctx);
        case 'space': return new SpaceScene(this.ctx);
        case 'ithera': return new ItheraScene(this.ctx);
        case 'vashka': return new VashkaScene(this.ctx);
      }
    };
    const run = async () => {
      this.switching = true;
      if (!instant) await this.ctx.hud.fadeTo(true);
      this.current?.exit();
      const s = make();
      this.current = s;
      this.ctx.renderer.setScene(s.scene, s.camera);
      s.enter();
      // compile shaders up-front to avoid hitches
      this.ctx.renderer.renderer.compile(s.scene, s.camera);
      if (s.wantsLock) this.ctx.input.requestLock(); else this.ctx.input.exitLock();
      this.switching = false;
      this.ctx.hud.fadeTo(false);
    };
    run();
  }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    let dt = (now - this.last) / 1000;
    this.last = now;
    dt = Math.min(dt, 1 / 20);
    const s = this.current;
    if (s) {
      if (this.ctx.paused && (!s.wantsLock || this.ctx.input.locked)) this.setPaused(false);
      // mouse-look needs pointer lock: if we don't have it, wait on the pause screen
      this.unlockedT = s.wantsLock && !this.ctx.input.locked && !this.switching ? this.unlockedT + dt : 0;
      if (this.unlockedT > 0.6 && !this.ctx.paused) this.setPaused(true);
      if (!this.ctx.paused) s.update(dt);
      this.ctx.renderer.render();
    }
    this.ctx.input.endFrame();
  };
}

const loading = document.createElement('div');
loading.className = 'loading';
loading.textContent = 'Loading';
document.body.append(loading);
requestAnimationFrame(() => {
  new Game();
  setTimeout(() => { loading.style.opacity = '0'; setTimeout(() => loading.remove(), 700); }, 200);
});
