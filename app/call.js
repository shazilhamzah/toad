/* A voice call with Toad. It keeps itself alive: a lost connection, a phone call, a locked screen or a change of
   headphones all lead back to the same call. Both sides number what they send, so nothing said in a gap is lost. */
window.toadCall = ({ on, voice = () => 0 }) => {
  const KEEP = 250; // the last 10 s of microphone, sent again after a reconnect
  const GIVE_UP = 85000;
  let run = 0, live = false, state = 'join', muted = false, problem = '';
  let ctx = null, mic = null, ears = null, mouth = null, source = null, lock = null, getting = null;
  let ws = null, ready = false, id = '', got = 0, frame = 0, kept = [], lastWord = 0, lostAt = 0, tries = 0, timer = 0, beat = 0;
  let reply = 0, playedMs = 0, micAt = 0;

  const show = () => on.state(muted && state !== 'join' && !problem ? 'mute' : state, problem);
  const setProblem = (p) => { if (problem !== p) { problem = p; if (live) show(); } };
  const tell = (m) => { if (ready && ws?.readyState === 1) ws.send(JSON.stringify(m)); };

  /* ── Sound ── */
  async function microphone() {
    // Set before asking, so an iPhone uses its echo canceller and plays through the speaker.
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    return stream;
  }
  function plug(stream) {
    source?.disconnect();
    mic?.getTracks().forEach((t) => { t.onended = t.onmute = t.onunmute = null; t.stop(); });
    mic = stream;
    const track = stream.getAudioTracks()[0];
    track.enabled = !muted;
    track.onended = () => remic();
    track.onmute = () => { if (!muted) setProblem('mic'); };
    track.onunmute = () => { if (problem === 'mic') setProblem(''); };
    source = ctx.createMediaStreamSource(stream);
    source.connect(ears);
    micAt = Date.now();
  }
  // The microphone went away (headphones unplugged, another app took it). Get it back.
  function remic() {
    if (!live || getting || document.hidden) return;
    const mine = run;
    getting = microphone().then((s) => { if (mine !== run) s.getTracks().forEach((t) => t.stop()); else { plug(s); if (problem === 'mic') setProblem(''); } }, () => { if (mine === run) setProblem('mic'); }).finally(() => { getting = null; });
  }
  async function wake() {
    if (!live) return;
    if (ctx && ctx.state !== 'running') {
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 800))]);
      if (!live) return;
      if (ctx.state !== 'running') { if (!document.hidden) setProblem('paused'); } else if (problem === 'paused') setProblem('');
    }
    const track = mic?.getAudioTracks()[0];
    if (!track || track.readyState === 'ended') remic();
    if (!document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen').catch(() => null) || null;
    if (!live) lock?.release().catch(() => {});
  }

  /* ── Connection ── */
  function connect() {
    clearTimeout(timer);
    if (!live) return;
    ready = false;
    const mine = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/call`);
    ws = mine;
    mine.binaryType = 'arraybuffer';
    const slow = setTimeout(() => mine.close(), 8000);
    mine.onopen = () => mine.send(JSON.stringify({ t: 'hello', call: id || undefined, q: got, voice: voice() }));
    mine.onmessage = ({ data }) => {
      if (ws !== mine) return;
      lastWord = Date.now();
      if (typeof data !== 'string') return heard(data);
      const m = JSON.parse(data);
      if (m.t === 'ready') {
        clearTimeout(slow);
        id = m.call;
        ready = true;
        lostAt = tries = 0;
        mouth.port.postMessage({ t: 'rate', rate: m.rate });
        kept = kept.filter((f) => f.n > m.heard);
        kept.forEach((f) => mine.send(f.data));
        tell({ t: 'mute', on: muted });
        if (problem === 'line') setProblem('');
      }
      return event(m);
    };
    mine.onclose = (e) => {
      clearTimeout(slow);
      if (ws !== mine || !live) return;
      ready = false;
      ws = null;
      if (e.code === 4000) return finish('');
      if (e.code === 4001) return finish('The call moved to another device');
      lostAt ||= Date.now();
      if (Date.now() - lostAt > GIVE_UP) return finish(id ? 'The connection was lost' : 'Couldn’t reach Toad');
      // A first try that fails is usually a real problem, so say so sooner.
      if (!id && tries >= 4) return finish('Couldn’t reach Toad’s voice');
      setTimeout(() => { if (live && !ready) setProblem('line'); }, 600);
      timer = setTimeout(connect, Math.min(4000, 250 * 2 ** tries++));
    };
  }
  function heard(data) {
    const v = new DataView(data), q = v.getUint32(0, true), r = v.getUint32(4, true);
    if (q <= got) return;
    got = q;
    const pcm = data.slice(8);
    mouth.port.postMessage({ t: 'play', r, pcm }, [pcm]);
  }
  function event(m) {
    if (m.q) { if (m.q <= got) return; got = m.q; }
    if (m.t === 'pong') kept = kept.filter((f) => f.n > m.heard);
    if (m.t === 'state') { state = m.state; show(); }
    if (m.t === 'hearing') on.hearing?.(m.on);
    if (m.t === 'you') on.you(m.text);
    if (m.t === 'say') { if (m.r !== reply) { reply = m.r; playedMs = 0; } on.say(m.r, m.text); }
    if (m.t === 'said') mouth.port.postMessage({ t: 'end', r: m.r });
    if (m.t === 'duck') mouth.port.postMessage({ t: 'duck', on: m.on });
    if (m.t === 'stop') { mouth.port.postMessage({ t: 'stop', r: m.r }); on.cut?.(m.r); }
    if (m.t === 'task') on.task?.(m.goal);
    if (m.t === 'end') finish({ 'said goodbye': '', 'hung up': '', 'nobody was talking': 'Nobody was talking, so Toad hung up', 'the call is over': 'The call ended while you were away', 'answered somewhere else': 'The call moved to another device', 'Toad is restarting': 'Toad is restarting. Try again in a moment', 'speech is not working': 'Toad’s voice isn’t working right now' }[m.reason] ?? '');
  }
  function pulse() {
    if (!live) return;
    const now = Date.now();
    if (ws?.readyState === 1 && ready) {
      if (now - lastWord > 6500) { const w = ws; ws = null; w.onclose = null; w.close(); ready = false; lostAt ||= now; setProblem('line'); connect(); }
      else tell({ t: 'ping', q: got, r: reply, at: Math.round(playedMs) });
    }
    // The microphone can stop without saying so, for example after a phone call.
    if (!muted && !document.hidden && !getting && ctx?.state === 'running' && micAt && now - micAt > 4000) { micAt = now; remic(); }
    if (ctx && ctx.state !== 'running') wake();
  }

  /* ── The call ── */
  async function start() {
    if (live) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) { on.ended('unsupported'); return; }
    const mine = ++run;
    live = true;
    state = 'join';
    muted = false;
    problem = id = '';
    got = frame = lostAt = tries = reply = playedMs = micAt = 0;
    kept = [];
    show();
    try {
      // Made during the tap: iPhones only let sound start from one.
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      const awake = ctx.resume().catch(() => {});
      const loaded = ctx.audioWorklet.addModule('audio.js');
      const stream = await microphone();
      if (mine !== run) return stream.getTracks().forEach((t) => t.stop());
      try {
        await loaded;
        await Promise.race([awake, new Promise((r) => setTimeout(r, 1000))]);
      } catch (e) { stream.getTracks().forEach((t) => t.stop()); throw e; }
      if (mine !== run) return stream.getTracks().forEach((t) => t.stop());
      ears = new AudioWorkletNode(ctx, 'ears', { numberOfOutputs: 1 });
      mouth = new AudioWorkletNode(ctx, 'mouth', { numberOfInputs: 0, outputChannelCount: [1] });
      ears.port.onmessage = ({ data: m }) => {
        if (mine !== run) return;
        micAt = Date.now();
        if (muted) return;
        const data = new Uint8Array(4 + m.pcm.byteLength);
        new DataView(data.buffer).setUint32(0, ++frame, true);
        data.set(new Uint8Array(m.pcm), 4);
        kept.push({ n: frame, data });
        if (kept.length > KEEP) kept.shift();
        if (ready && ws?.readyState === 1) ws.send(data);
        if (state !== 'speak') on.level(Math.min(1, m.peak * 1.6), 0);
      };
      mouth.port.onmessage = ({ data: m }) => {
        if (mine !== run) return;
        if (m.r >= reply) { reply = m.r; playedMs = m.ms; }
        if (state === 'speak') on.level(Math.min(1, m.level * 1.5), 1);
        if (m.done) tell({ t: 'played', r: m.r, at: Math.round(m.ms), done: true });
      };
      // Connected to the output so browsers keep it running. It makes no sound itself.
      ears.connect(ctx.destination);
      mouth.connect(ctx.destination);
      ctx.onstatechange = () => { if (mine === run && live) wake(); };
      plug(stream);
      beat = setInterval(pulse, 2000);
      wake();
      connect();
    } catch (e) {
      if (mine === run) finish(e?.name === 'NotAllowedError' ? 'denied' : e?.name === 'NotFoundError' ? 'No microphone was found' : 'The call couldn’t start');
    }
    return undefined;
  }
  function finish(why) {
    if (!live) return;
    live = false;
    run++;
    clearTimeout(timer);
    clearInterval(beat);
    const w = ws;
    ws = null;
    if (w) { w.onclose = null; w.close(); }
    mic?.getTracks().forEach((t) => { t.onended = t.onmute = t.onunmute = null; t.stop(); });
    source?.disconnect();
    lock?.release().catch(() => {});
    if (ctx) { ctx.onstatechange = null; ctx.close().catch(() => {}); }
    ctx = mic = ears = mouth = source = lock = null;
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch {}
    kept = [];
    on.ended(why);
  }

  const again = () => { if (!live) return; if (!ready && ws?.readyState !== 0) { tries = 0; connect(); } wake(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) again(); });
  addEventListener('online', again);
  addEventListener('pageshow', again);
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (live) setTimeout(wake, 300); });
  addEventListener('pagehide', (e) => { if (live && !e.persisted) tell({ t: 'bye' }); });

  return {
    start,
    get live() { return live; },
    get muted() { return muted; },
    end() { tell({ t: 'bye' }); finish(''); },
    mute(onoff = !muted) {
      if (!live) return;
      muted = onoff;
      mic?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
      tell({ t: 'mute', on: muted });
      show();
    },
    // A file opened during the call, so "make this shorter" means something.
    view(file) { if (live) tell({ t: 'view', file }); },
    // Tapping Toad: carry on after an interruption, or stop it talking.
    tap() {
      if (!live) return;
      if (problem) { again(); if (problem === 'mic') remic(); } else if (state === 'speak') tell({ t: 'hush' });
    },
  };
};
