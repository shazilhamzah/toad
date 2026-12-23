'use strict';

// The speech models: hearing (Silero + Parakeet) and speaking (Supertonic). Everything runs on this phone.
// They use about 700 MB, so they load when a call starts and the service exits to free it some time after the last one.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { pronounce, resembles } = require('./text.js');

const OUT_RATE = 22050;

// Halves the sample rate (44.1 -> 22.05 kHz) with a short low-pass filter, trims silence and leaves a small gap after.
const TAPS = (() => {
  const n = 31;
  const mid = (n - 1) / 2;
  const h = Array.from({ length: n }, (_, i) => {
    const x = i - mid;
    const sinc = x === 0 ? 0.46 : Math.sin(Math.PI * 0.46 * x) / (Math.PI * x);
    return sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1)));
  });
  const sum = h.reduce((a, b) => a + b, 0);
  return h.map((v) => v / sum);
})();

// Cuts a long recording into parts of at most 24 s, each at the quietest moment near the end of the part.
function pieces(pcm, rate = 16000) {
  const out = [];
  const win = rate / 10;
  let start = 0;
  while (pcm.length - start > rate * 24) {
    let best = Infinity;
    let cut = start + rate * 24;
    for (let at = start + rate * 14; at + win <= start + rate * 24; at += win) {
      let sum = 0;
      for (let i = at; i < at + win; i += 1) sum += Math.abs(pcm[i]);
      if (sum < best) {
        best = sum;
        cut = at + win / 2;
      }
    }
    out.push(pcm.subarray(start, cut));
    start = cut;
  }
  out.push(pcm.subarray(start));
  return out;
}

// For the speech recogniser, which expects 16 kHz.
function to16k(pcm) {
  const out = new Float32Array(Math.floor((pcm.length * 16000) / OUT_RATE));
  for (let i = 0; i < out.length; i += 1) {
    const at = (i * OUT_RATE) / 16000;
    const k = Math.floor(at);
    out[i] = (pcm[k] + ((pcm[k + 1] ?? pcm[k]) - pcm[k]) * (at - k)) / 32768;
  }
  return out;
}

function toPcm(samples, rate, gapMs = 140) {
  const step = Math.round(rate / OUT_RATE);
  if (Math.abs(rate / OUT_RATE - step) > 0.001) throw new Error(`unexpected voice sample rate ${rate}`);
  let start = 0;
  let end = samples.length;
  while (start < end && Math.abs(samples[start]) < 0.012) start += 1;
  while (end > start && Math.abs(samples[end - 1]) < 0.012) end -= 1;
  if (start === end) return new Int16Array(0);
  start = Math.max(0, start - Math.round(rate * 0.03));
  end = Math.min(samples.length, end + Math.round(rate * 0.06));
  let peak = 0;
  for (let i = start; i < end; i += 1) peak = Math.max(peak, Math.abs(samples[i]));
  const gain = Math.min(3, 0.8 / Math.max(peak, 0.01));
  const n = Math.floor((end - start) / step);
  const out = new Int16Array(n + Math.round((OUT_RATE * gapMs) / 1000));
  const fade = Math.min(n / 2, OUT_RATE * 0.008);
  for (let i = 0; i < n; i += 1) {
    let v = 0;
    const at = start + i * step;
    if (step === 1) v = samples[at];
    else for (let k = 0; k < TAPS.length; k += 1) v += (samples[at + k - 15] || 0) * TAPS[k];
    const edge = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[i] = Math.max(-1, Math.min(1, v * gain * edge)) * 32767;
  }
  return out;
}

// More steps make the voice clearer and slower. Below five, short sentences regularly turn into gibberish.
const STEPS = { short: 5, long: 4, again: 8, kept: 10 };
const SHORT = 45; // letters

function createEngine({ modelDir, steps = STEPS, threads = 2, cacheDir = '', log = console }) {
  let sherpa;
  let stt;
  let tts;
  let loading = null;
  const ready = new Map(); // short phrases said often, already spoken
  const hearingDir = path.join(modelDir, 'parakeet');
  const voiceDir = path.join(modelDir, 'supertonic');

  async function loadAll() {
    sherpa = require('sherpa-onnx-node');
    const h = (f) => path.join(hearingDir, f);
    const v = (f) => path.join(voiceDir, f);
    // The voice first: it says hello while the ears are still loading.
    tts = await sherpa.OfflineTts.createAsync({
      model: {
        supertonic: {
          durationPredictor: v('duration_predictor.int8.onnx'),
          textEncoder: v('text_encoder.int8.onnx'),
          vectorEstimator: v('vector_estimator.int8.onnx'),
          vocoder: v('vocoder.int8.onnx'),
          ttsJson: v('tts.json'),
          unicodeIndexer: v('unicode_indexer.bin'),
          voiceStyle: v('voice.bin'),
        },
        numThreads: threads,
      },
      maxNumSentences: 1,
    });
    voiceReady();
    stt = await sherpa.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: h('encoder.int8.onnx'), decoder: h('decoder.int8.onnx'), joiner: h('joiner.int8.onnx') },
        tokens: h('tokens.txt'),
        modelType: 'nemo_transducer',
        numThreads: threads,
        provider: 'cpu',
      },
    });
  }
  let voiceReady;
  const voiceLoaded = new Promise((resolve) => { voiceReady = resolve; });

  const load = () => (loading ||= loadAll());

  return {
    rate: OUT_RATE,
    load,
    get loaded() { return Boolean(stt); },
    createVad() {
      sherpa ||= require('sherpa-onnx-node');
      const vad = new sherpa.Vad({
        sileroVad: { model: path.join(modelDir, 'silero_vad.onnx'), threshold: 0.5, minSilenceDuration: 0.1, minSpeechDuration: 0.06, windowSize: 512, maxSpeechDuration: 60 },
        sampleRate: 16000,
        numThreads: 1,
      }, 70);
      return {
        push(frame) {
          vad.acceptWaveform(frame);
          while (!vad.isEmpty()) vad.pop();
          return vad.isDetected();
        },
      };
    },
    async transcribe(samples) {
      await load();
      const stream = stt.createStream();
      stream.acceptWaveform({ samples, sampleRate: 16000 });
      const result = await stt.decodeAsync(stream);
      return String(result?.text ?? stt.getResult(stream).text ?? '').trim();
    },
    // A whole recording, 16-bit at 16 kHz.
    async write(pcm) {
      const words = [];
      for (const part of pieces(pcm)) words.push(await this.transcribe(Float32Array.from(part, (v) => v / 32768)));
      return words.filter(Boolean).join(' ');
    },
    async speak(text, { voice = 0, keep = false } = {}) {
      const key = `${voice}:${text}`;
      if (ready.has(key)) return ready.get(key);
      // Set phrases like the greeting are kept on disk, so Toad picks up at once while the models are still loading.
      const file = keep && cacheDir ? path.join(cacheDir, `${crypto.createHash('sha256').update(`3:${key}`).digest('hex').slice(0, 24)}.pcm`) : '';
      const saved = file && (await fs.promises.readFile(file).catch(() => null));
      if (saved?.length) {
        const pcm = new Int16Array(saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.length));
        ready.set(key, pcm);
        return pcm;
      }
      load().catch(() => {});
      await Promise.race([voiceLoaded, loading]);
      const make = async (numSteps) => {
        const { samples, sampleRate } = await tts.generateAsync({
          text: pronounce(text),
          enableExternalBuffer: false,
          generationConfig: { sid: voice, numSteps, speed: 1, extra: { lang: 'en' } },
        });
        return toPcm(samples, sampleRate);
      };
      const short = text.length < SHORT;
      let pcm = await make(keep ? steps.kept : short ? steps.short : steps.long);
      // The voice is random and a short sentence sometimes comes out wrong. Listen to it before the caller does.
      if (stt && short && pcm.length) {
        const score = async (audio) => resembles(text, await this.transcribe(to16k(audio)).catch(() => text));
        const first = await score(pcm);
        if (first < 0.7) {
          const second = await make(steps.again);
          const better = await score(second);
          log.log(`[toad-voice] a sentence sounded wrong (${first.toFixed(2)}) and was said again (${better.toFixed(2)})`);
          if (better > first) pcm = second;
        }
      }
      if (keep && ready.size < 100) ready.set(key, pcm);
      if (file) await fs.promises.mkdir(cacheDir, { recursive: true }).then(() => fs.promises.writeFile(file, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))).catch(() => {});
      return pcm;
    },
  };
}

module.exports = { createEngine, pieces, toPcm, OUT_RATE };
