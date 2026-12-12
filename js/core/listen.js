// Listening: measures your playing (and optionally the rig's output) so worlds
// can respond to intensity, silence, note density, brightness and pitch.
//
// On the real rig the input is the Tone Master Pro's USB audio. Its first two
// channels carry the processed stereo signal; the dry guitar may be on 3/4
// (confirm in Hardware Lab). Browsers only open the first channels of a device,
// so Sonora measures what it gets and labels it honestly.
//
// Features are computed at ~20 Hz from an AnalyserNode: cheap and robust.

const FFT = 2048;

export class Listener {
  constructor(metrics) {
    this.metrics = metrics;
    this.ctx = null;
    this.analyser = null;
    this.source = null;
    this.stream = null;
    this.timer = null;
    this.prevSpectrum = null;
    this.onsets = [];
    this.lastSound = 0;
    this.threshold = 0.012; // RMS gate for "playing"
    this.mode = 'off'; // off | device | sim
    this.deviceLabel = '';
  }

  static async inputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const list = await navigator.mediaDevices.enumerateDevices();
    return list.filter((d) => d.kind === 'audioinput');
  }

  async startDevice(deviceId, audioContext) {
    this.stop();
    this.ctx = audioContext ?? new AudioContext();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.deviceLabel = this.stream.getAudioTracks()[0]?.label ?? 'audio input';
    this._attach(this.source);
    this.mode = 'device';
    return this.deviceLabel;
  }

  /** Listen to a node inside the simulator instead of a device. */
  startNode(node, audioContext, label = 'Simulator') {
    this.stop();
    this.ctx = audioContext;
    this.deviceLabel = label;
    this._attach(node);
    this.mode = 'sim';
  }

  _attach(node) {
    this.node = node;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = FFT;
    this.analyser.smoothingTimeConstant = 0.2;
    node.connect(this.analyser);
    this.time = new Float32Array(FFT);
    this.freq = new Float32Array(this.analyser.frequencyBinCount);
    this.prevSpectrum = null;
    this.metrics.listening = true;
    this.timer = setInterval(() => this._measure(), 50);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    try { this.analyser?.disconnect(); } catch { /* ignore */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.analyser = null;
    this.node = null;
    this.mode = 'off';
    this.metrics.listening = false;
    this.metrics.playing = false;
  }

  _measure() {
    const a = this.analyser;
    if (!a) return;
    a.getFloatTimeDomainData(this.time);
    a.getFloatFrequencyData(this.freq);
    let sum = 0;
    for (let i = 0; i < this.time.length; i++) sum += this.time[i] * this.time[i];
    const rms = Math.sqrt(sum / this.time.length);
    const now = performance.now();
    const m = this.metrics;
    // Level in 0..1 on a dB scale (-60 dBFS → 0, -6 dBFS → 1).
    const db = 20 * Math.log10(rms + 1e-9);
    const level = Math.max(0, Math.min(1, (db + 60) / 54));
    m.level = level;
    m.intensity = m.intensity == null ? level : m.intensity * 0.8 + level * 0.2;
    const playing = rms > this.threshold;
    if (playing) this.lastSound = now;
    m.playing = playing || now - this.lastSound < 400;
    m.silence = (now - this.lastSound) / 1000;

    // Spectral flux onsets and centroid brightness.
    let flux = 0;
    let num = 0;
    let den = 0;
    const mags = this.freq;
    if (!this.prevSpectrum) this.prevSpectrum = new Float32Array(mags.length);
    for (let i = 2; i < mags.length / 2; i++) {
      const mag = Math.pow(10, mags[i] / 20);
      const d = mag - this.prevSpectrum[i];
      if (d > 0) flux += d;
      this.prevSpectrum[i] = mag;
      num += i * mag;
      den += mag;
    }
    if (flux > 0.6 && playing && (!this.onsets.length || now - this.onsets[this.onsets.length - 1] > 90)) this.onsets.push(now);
    this.onsets = this.onsets.filter((t) => now - t < 4000);
    m.density = this.onsets.length / 4;
    const centroidHz = den > 0 ? (num / den) * (this.ctx.sampleRate / FFT) : 0;
    m.brightness = Math.max(0, Math.min(1, (centroidHz - 300) / 3000));
    if (playing) {
      const f = detectPitch(this.time, this.ctx.sampleRate);
      if (f) m.pitch = 69 + 12 * Math.log2(f / 440);
    }
  }
}

/** Autocorrelation pitch detector (guitar range 70-1200 Hz). Returns Hz or null. */
export function detectPitch(buf, sampleRate) {
  const n = buf.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
  if (Math.sqrt(rms / n) < 0.01) return null;
  const minLag = Math.floor(sampleRate / 1200);
  const maxLag = Math.floor(sampleRate / 70);
  let best = -1;
  let bestLag = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0;
    for (let i = 0; i < n - lag; i += 2) c += buf[i] * buf[i + lag];
    if (c > best) { best = c; bestLag = lag; }
  }
  return bestLag > 0 ? sampleRate / bestLag : null;
}
