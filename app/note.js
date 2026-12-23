/* Records a voice message. The phone turns it into words afterwards; the recording itself is never kept. */
window.toadNote = ({ on }) => {
  const MAX = 5 * 60 * 1000;
  let run = 0, live = false, ctx = null, mic = null, lock = null, parts = [];
  const ms = () => parts.length * 40;

  // Releases the microphone but keeps what was said.
  function release() {
    mic?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    if (ctx) { ctx.onstatechange = null; ctx.close().catch(() => {}); }
    lock?.release().catch(() => {});
    ctx = mic = lock = null;
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch {}
  }
  function stop() {
    if (!live) return;
    live = false;
    run++;
    release();
    on.stopped();
  }
  async function start() {
    if (live) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) { on.failed('unsupported'); return; }
    const mine = ++run;
    live = true;
    parts = [];
    try {
      try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
      // Made during the tap: iPhones only let sound start from one.
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      ctx.resume().catch(() => {});
      const loaded = ctx.audioWorklet.addModule('audio.js');
      loaded.catch(() => {});
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      if (mine !== run) return stream.getTracks().forEach((t) => t.stop());
      mic = stream;
      await loaded;
      if (mine !== run) return;
      const ears = new AudioWorkletNode(ctx, 'ears', { numberOfOutputs: 1 });
      ears.port.onmessage = ({ data }) => {
        if (mine !== run) return;
        parts.push(new Int16Array(data.pcm));
        on.level(Math.min(1, data.peak * 1.6), ms());
        if (ms() >= MAX) stop();
      };
      // An incoming call or another app can take the microphone. What was said so far is kept.
      stream.getAudioTracks()[0].onended = stop;
      ctx.onstatechange = () => { if (mine === run && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); };
      ctx.createMediaStreamSource(stream).connect(ears);
      ears.connect(ctx.destination);
      if (ctx.state !== 'running') await ctx.resume();
      const wake = await navigator.wakeLock?.request('screen').catch(() => null);
      if (mine === run) lock = wake; else wake?.release().catch(() => {});
    } catch (e) {
      if (mine !== run) return;
      live = false;
      run++;
      release();
      on.failed(e?.name === 'NotAllowedError' ? 'denied' : e?.name === 'NotFoundError' ? 'No microphone was found' : 'Recording couldn’t start');
    }
    return undefined;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && parts.length) stop(); });
  return {
    start,
    stop,
    get live() { return live; },
    get ms() { return ms(); },
    get audio() { return new Blob(parts); },
    clear() { if (live) { live = false; run++; release(); } parts = []; },
  };
};
