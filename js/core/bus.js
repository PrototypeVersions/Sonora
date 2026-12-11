// Minimal event emitter used across the app.
export class Emitter {
  constructor() {
    this._handlers = new Map();
  }
  on(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, new Set());
    this._handlers.get(type).add(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    this._handlers.get(type)?.delete(fn);
  }
  emit(type, payload) {
    for (const fn of this._handlers.get(type) ?? []) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[sonora] handler for "${type}" failed`, err);
      }
    }
    for (const fn of this._handlers.get('*') ?? []) {
      try {
        fn({ type, payload });
      } catch (err) {
        console.error('[sonora] wildcard handler failed', err);
      }
    }
  }
}

/** App-wide bus for UI notifications (log lines, toasts, state changes). */
export const bus = new Emitter();
