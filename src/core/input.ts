/** Keyboard + mouse input with per-frame "pressed" edges and pointer-lock mouse deltas. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private released = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  mouseX = 0;
  mouseY = 0;
  locked = false;
  enabled = true;
  onLockChange: ((locked: boolean) => void) | null = null;

  constructor(private canvas: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.code;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(k)) e.preventDefault();
      if (!this.down.has(k)) this.pressed.add(k);
      this.down.add(k);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    });
    window.addEventListener('blur', () => this.down.clear());
    window.addEventListener('mousedown', (e) => {
      if (!this.locked) return; // clicks that (re)capture the mouse are not attacks
      const k = 'Mouse' + e.button;
      if (!this.down.has(k)) this.pressed.add(k);
      this.down.add(k);
    });
    window.addEventListener('mouseup', (e) => {
      const k = 'Mouse' + e.button;
      this.down.delete(k);
      this.released.add(k);
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX; this.mouseY = e.clientY;
      if (this.locked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; }
    });
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) { this.down.delete('Mouse0'); this.down.delete('Mouse1'); this.down.delete('Mouse2'); }
      this.onLockChange?.(this.locked);
    });
  }

  requestLock() {
    if (!this.locked) {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }
  exitLock() { if (this.locked) document.exitPointerLock(); }

  isDown(k: string) { return this.enabled && this.down.has(k); }
  wasPressed(k: string) { return this.enabled && this.pressed.has(k); }
  wasReleased(k: string) { return this.released.has(k); }
  anyPressed(...ks: string[]) { return ks.some((k) => this.wasPressed(k)); }

  /** Call at the end of each frame. */
  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0;
  }
}
