/* The two ends of a call, running on the browser's audio thread so a busy page can't make them stutter.
   "ears" turns the microphone into 16 kHz pieces of 40 ms. "mouth" plays Toad's speech with no gaps between pieces. */
class Ears extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    // Low-pass before lowering the rate, or high sounds fold back in as noise.
    const n = 2 * Math.ceil(8 * this.step) + 1, mid = (n - 1) / 2, fc = Math.min(0.5, 7200 / sampleRate);
    this.taps = Float32Array.from({ length: n }, (_, i) => {
      const x = i - mid, s = x ? Math.sin(2 * Math.PI * fc * x) / (Math.PI * x) : 2 * fc;
      return s * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1)));
    });
    const sum = this.taps.reduce((a, b) => a + b, 0);
    this.taps = this.taps.map((t) => t / sum);
    this.past = new Float32Array(n);
    this.pos = 0;
    this.out = new Int16Array(640);
    this.n = 0;
    this.peak = 0;
  }
  process([input]) {
    const x = input && input[0];
    if (!x || !x.length) return true;
    const { taps } = this, N = taps.length, all = new Float32Array(this.past.length + x.length);
    all.set(this.past);
    all.set(x, this.past.length);
    for (; this.pos < x.length; this.pos += this.step) {
      const at = Math.floor(this.pos), f = this.pos - at;
      let a = 0, b = 0;
      for (let k = 0; k < N; k++) {
        a += all[at + k] * taps[k];
        b += all[at + k + 1] * taps[k];
      }
      const v = Math.max(-1, Math.min(1, a + (b - a) * f));
      this.out[this.n++] = v * 32767;
      this.peak = Math.max(this.peak, Math.abs(v));
      if (this.n === 640) {
        this.port.postMessage({ pcm: this.out.buffer, peak: this.peak }, [this.out.buffer]);
        this.out = new Int16Array(640);
        this.n = 0;
        this.peak = 0;
      }
    }
    this.pos -= x.length;
    this.past = all.slice(x.length);
    return true;
  }
}

class Mouth extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = []; // { r, pcm, end }
    this.at = 0; // position in the first piece, in its own samples
    this.rate = 22050;
    this.played = 0;
    this.r = 0;
    this.gain = 1;
    this.want = 1;
    this.tick = 0;
    this.level = 0;
    this.last = 0;
    this.port.onmessage = ({ data: m }) => {
      if (m.t === 'rate') this.rate = m.rate;
      if (m.t === 'play') this.queue.push({ r: m.r, pcm: new Int16Array(m.pcm) });
      if (m.t === 'end') this.queue.push({ r: m.r, end: true });
      if (m.t === 'duck') this.want = m.on ? 0.18 : 1;
      if (m.t === 'stop') {
        this.queue = this.queue.filter((q) => q.r > m.r);
        if (this.r <= m.r) this.at = 0;
        this.want = 1;
        this.report();
      }
    };
  }
  report(done) {
    this.port.postMessage({ r: this.r, ms: (this.played / this.rate) * 1000, level: this.level, done: !!done });
    this.level = 0;
  }
  sample(i) {
    // Looks into the next piece, so two pieces join without a click.
    let q = 0, p = this.queue[0].pcm;
    while (i >= p.length) {
      i -= p.length;
      p = this.queue[++q] && this.queue[q].pcm;
      if (!p) return 0;
    }
    return p[i] / 32768;
  }
  process(_, [output]) {
    const out = output[0], step = this.rate / sampleRate;
    for (let i = 0; i < out.length; i++) {
      while (this.queue.length) {
        const q = this.queue[0];
        if (q.r !== this.r) {
          this.r = q.r;
          this.played = 0;
        }
        if (q.end) {
          this.queue.shift();
          this.report(true);
        } else if (this.at >= q.pcm.length) {
          this.at -= q.pcm.length;
          this.queue.shift();
        } else break;
      }
      let v = 0;
      if (this.queue.length) {
        const k = Math.floor(this.at), f = this.at - k, a = this.sample(k), b = this.sample(k + 1);
        v = a + (b - a) * f;
        this.at += step;
        this.played += step;
      } else this.at = 0;
      this.gain += (this.want - this.gain) * 0.002;
      // Ends softly if it is cut off in the middle of a word.
      v = this.last += (v * this.gain - this.last) * 0.85;
      out[i] = v;
      this.level = Math.max(this.level, Math.abs(v));
    }
    for (let c = 1; c < output.length; c++) output[c].set(out);
    if (++this.tick % 24 === 0 && (this.queue.length || this.level > 0.001)) this.report();
    return true;
  }
}
registerProcessor('ears', Ears);
registerProcessor('mouth', Mouth);
