// Transport: tempo, bar counting and MIDI clock.
//
// A lookahead scheduler (Chris Wilson's "tale of two clocks" pattern) runs every
// 25 ms and schedules everything due in the next ~120 ms with exact timestamps.
// Web MIDI then sends each message at its timestamp, so clock pulses stay steady
// even when the page is busy. Callbacks get the exact `when` (performance ms)
// of the beat or bar they belong to, so MIDI actions land on the beat.

import { Emitter } from './bus.js';

export class Transport extends Emitter {
  /**
   * @param {object} opts
   * @param {(role:string, bytes:number[], ts?:number)=>void} opts.send  MIDI sender
   * @param {()=>number} [opts.now] clock in ms (defaults to performance.now)
   */
  constructor({ send, now, makeTimer } = {}) {
    super();
    // Timer factory: the app passes a Web Worker ticker (see ticker.js) so
    // hidden tabs keep exact time; tests pass a manual one.
    this.makeTimer = makeTimer ?? ((ms, fn) => {
      let id = null;
      return { start: () => { id = setInterval(fn, ms); }, stop: () => clearInterval(id) };
    });
    this.send = send ?? (() => {});
    this.now = now ?? (() => globalThis.performance.now());
    this.bpm = 90;
    this.beatsPerBar = 4;
    this.running = false;
    this.clockRoles = ['pedals']; // Blooper follows clock; add 'tmp' if wanted
    this.sendClock = true;
    this.lookahead = 120;
    this.interval = 25;
    this._timer = null;
    this._tick = 0; // clock pulses (24 per beat) since start
    this._nextTickTime = 0;
    this._startTime = 0;
    this._queue = []; // { atBeat, fn }
  }

  get tickMs() {
    return 60000 / (this.bpm * 24);
  }

  get beatMs() {
    return 60000 / this.bpm;
  }

  get barMs() {
    return this.beatMs * this.beatsPerBar;
  }

  setTempo(bpm) {
    const b = Math.min(240, Math.max(30, Number(bpm) || 90));
    this.bpm = b;
    this.emit('tempo', b);
  }

  start(atTime) {
    if (this.running) return;
    this.running = true;
    const t = atTime ?? this.now() + 60;
    this._startTime = t;
    this._nextTickTime = t;
    this._tick = 0;
    if (this.sendClock) for (const r of this.clockRoles) this.send(r, [0xfa], t);
    this.emit('start', t);
    this._loop();
    this._timer = this.makeTimer(this.interval, () => this._loop());
    this._timer.start();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this._timer?.stop();
    this._timer = null;
    const t = this.now();
    if (this.sendClock) for (const r of this.clockRoles) this.send(r, [0xfc], t);
    this._queue = [];
    this.emit('stop', t);
  }

  /** Current position in beats since start (float). */
  beatPosition(at = this.now()) {
    if (!this.running) return 0;
    // Tick count gives the exact count up to the last scheduled pulse; extrapolate.
    const ticksAhead = (this._nextTickTime - at) / this.tickMs;
    return Math.max(0, (this._tick - ticksAhead) / 24);
  }

  barPosition(at = this.now()) {
    return this.beatPosition(at) / this.beatsPerBar;
  }

  /** Index of the next whole bar boundary from now. */
  nextBar(at = this.now()) {
    return Math.floor(this.barPosition(at) + 1e-6) + 1;
  }

  /** Run fn({bar, when}) on the given bar index (0-based bar count since start). */
  atBar(bar, fn) {
    this._queue.push({ atBeat: bar * this.beatsPerBar, fn });
  }

  /** Run fn on the next bar boundary. Returns the bar index. */
  onNextBar(fn) {
    const b = this.nextBar();
    this.atBar(b, fn);
    return b;
  }

  /** Run fn after `bars` bars counted from the next bar boundary. */
  inBars(bars, fn) {
    const b = this.nextBar() + Math.max(0, Math.round(bars));
    this.atBar(b, fn);
    return b;
  }

  /** Run fn on a beat `beats` after the next beat boundary. */
  inBeats(beats, fn) {
    const b = Math.floor(this.beatPosition() + 1e-6) + 1 + Math.max(0, Math.round(beats));
    this._queue.push({ atBeat: b, fn });
    return b;
  }

  _loop() {
    if (!this.running) return;
    const horizon = this.now() + this.lookahead;
    while (this._nextTickTime < horizon) {
      const when = this._nextTickTime;
      if (this.sendClock) for (const r of this.clockRoles) this.send(r, [0xf8], when);
      if (this._tick % 24 === 0) {
        const beat = this._tick / 24;
        const bar = Math.floor(beat / this.beatsPerBar);
        const beatInBar = beat % this.beatsPerBar;
        // Queued callbacks first so actions land exactly on the boundary.
        const due = this._queue.filter((q) => q.atBeat <= beat);
        if (due.length) {
          this._queue = this._queue.filter((q) => q.atBeat > beat);
          for (const q of due) {
            try { q.fn({ bar, beat, when }); } catch (e) { console.error('[sonora] scheduled action failed', e); }
          }
        }
        this.emit('beat', { beat, bar, beatInBar, when });
        if (beatInBar === 0) this.emit('bar', { bar, when });
      }
      this._tick++;
      this._nextTickTime += this.tickMs;
    }
  }
}
