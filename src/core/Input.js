// =============================================================
// Input.js — keyboard + mouse, with pointer lock for first person.
//   isDown(code)     -> key is held right now
//   wasPressed(code) -> key went down this frame
//   consumeMouse()   -> mouse movement since last call
// Key codes are KeyboardEvent.code values, e.g. 'KeyW', 'ShiftLeft'.
// =============================================================

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.mouseClicked = false;
    this.locked = false;
    this.enabled = false; // only true while a shift is running
    this.onLockChange = null;

    window.addEventListener('keydown', (e) => {
      if (this.enabled && (e.code === 'Tab' || e.code === 'Space')) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });

    canvas.addEventListener('mousedown', () => {
      if (!this.enabled) return;
      if (!this.locked) this.requestLock();
      else this.mouseClicked = true;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.keys.clear();
      this.onLockChange?.(this.locked);
    });
  }

  requestLock() {
    const req = this.canvas.requestPointerLock();
    // Newer browsers return a promise that can reject if called too soon.
    if (req && req.catch) req.catch(() => {});
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(code) {
    return this.keys.has(code);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  consumeMouse() {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  // Call once at the end of every frame.
  endFrame() {
    this.pressed.clear();
    this.mouseClicked = false;
  }
}
