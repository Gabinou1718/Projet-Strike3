// Clavier / souris / verrouillage du pointeur.
export class Controls {
  constructor(settings) {
    this.s = settings;          // référence vers les paramètres (touches personnalisables)
    this.keys = new Set();
    this.pressedCodes = new Set();
    this.mouse = { dx: 0, dy: 0, left: false, right: false };
    this.clicked = false;
    this.locked = false;
    this.active = false;        // true pendant une partie
    this.el = null;
    this.onLock = null;
    this.capture = null;        // utilisé pour modifier les touches dans les paramètres
    this.attach();
  }

  attach() {
    document.addEventListener('keydown', (e) => {
      if (this.capture) {
        e.preventDefault();
        const cb = this.capture; this.capture = null; cb(e.code);
        return;
      }
      if (!this.active) return;
      if (this.isMapped(e.code) || e.code === 'KeyT') e.preventDefault();
      if (!e.repeat) { this.keys.add(e.code); this.pressedCodes.add(e.code); }
    });
    document.addEventListener('keyup', (e) => this.keys.delete(e.code));
    document.addEventListener('mousemove', (e) => {
      if (this.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; }
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.clicked = true; }
      if (e.button === 2) this.mouse.right = true;
      e.preventDefault();
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    document.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.clear();
      if (this.onLock) this.onLock(this.locked);
    });
    window.addEventListener('blur', () => this.clear());
  }

  isMapped(code) { return Object.values(this.s.keys).includes(code); }
  clear() { this.keys.clear(); this.pressedCodes.clear(); this.mouse.left = this.mouse.right = false; this.clicked = false; }
  down(action) { return this.keys.has(this.s.keys[action]); }
  pressed(action) { return this.pressedCodes.delete(this.s.keys[action]); }
  pressedCode(code) { return this.pressedCodes.delete(code); }
  takeClick() { const c = this.clicked; this.clicked = false; return c; }
  consumeMouse() { const m = { dx: this.mouse.dx, dy: this.mouse.dy }; this.mouse.dx = this.mouse.dy = 0; return m; }
  endFrame() { this.pressedCodes.clear(); this.clicked = false; }

  lock() {
    if (!this.el || !this.el.requestPointerLock) return;
    try {
      const r = this.el.requestPointerLock({ unadjustedMovement: true }); // souris brute si disponible
      if (r && r.catch) r.catch(() => { try { this.el.requestPointerLock(); } catch { /* ignoré */ } });
    } catch { /* ignoré */ }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
}
