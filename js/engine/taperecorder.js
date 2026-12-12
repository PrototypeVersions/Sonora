// Records exact bars into the living tape, with the same interface and events
// as LoopKeeper.record(), so seeds and invitations can target either looper.
// Nothing is ever erased: each recording becomes a new fragment in the garden.

import { Emitter } from '../core/bus.js';

export class TapeRecorder extends Emitter {
  constructor({ transport, getTape, log }) {
    super();
    this.transport = transport;
    this.getTape = getTape;
    this.log = log ?? (() => {});
    this.busy = false;
  }

  get available() {
    return !!this.getTape()?.ready;
  }

  record(opts = {}) {
    const tape = this.getTape();
    if (!tape?.ready) {
      this.log('The living tape needs sound turned on before it can record.', 'warn');
      return null;
    }
    const bars = Math.max(1, Math.round(opts.bars ?? 4));
    const countIn = opts.countIn !== false;
    const startBar = this.transport.nextBar() + (countIn ? 1 : 0);
    const endBar = startBar + bars;
    this.busy = true;
    let startWhen = null;
    if (countIn) this.transport.atBar(startBar - 1, ({ when }) => this.emit('count-in', { when, startBar, label: opts.label }));
    this.transport.atBar(startBar, ({ when }) => {
      startWhen = when;
      this.emit('record-start', { when, bars, as: 'tape', label: opts.label, endBar });
      this.log(`Recording ${bars} bars into the living tape${opts.label ? `: ${opts.label}` : ''}`, 'loop');
    });
    this.transport.atBar(endBar, ({ when }) => {
      tape.recordBars(startWhen ?? when - bars * this.transport.barMs, when, { label: opts.label ?? 'Recording', play: opts.play !== false });
      this.busy = false;
      this.emit('record-end', { when, bars, label: opts.label });
    });
    return { startBar, endBar };
  }
}
