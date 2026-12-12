// Streams the input to the main thread in blocks, tagged with the audio frame
// at which each block ends, so recordings can be cut to the exact bar.
class SonoraCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 4096;
    this.buf = new Float32Array(this.size);
    this.n = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (input && input.length) {
      const L = input[0];
      const R = input[1];
      for (let i = 0; i < L.length; i++) {
        this.buf[this.n++] = R ? (L[i] + R[i]) * 0.5 : L[i];
        if (this.n === this.size) {
          this.port.postMessage({ frame: currentFrame + i + 1, data: this.buf }, [this.buf.buffer]);
          this.buf = new Float32Array(this.size);
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('sonora-capture', SonoraCapture);
