'use strict';
/*
 * 소리 — 외부 음원 파일 없이 Web Audio로 직접 합성합니다 (저작권·다운로드 걱정 없음).
 *  효과음: 죽도 타격 '팡', 발구름 '쿵', 죽도끼리 '탁', 휘두름, 딱따기(효시기), 태고, 범종, 박수
 *  음악: 고토(13현) 히라조시 음계 가락 + 샤쿠하치 + 태고 장단
 */
const Sound = (() => {
  let ac = null;
  let master, sfxBus, musicBus, verbIn, noiseBuf, clapBuf;
  let muted = store.get('muted', false);
  let hush = false;   // 잠깐 모든 효과음·짧은 가락을 끔 (단체전에서 남의 시합을 빨리 넘길 때)
  const MUSIC_LEVEL = 0.55;
  const kotoCache = new Map();
  const song = { name: null, wanted: null, beat: 0, loop: 0, next: 0, timer: 0 };

  function init() {
    if (ac) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ac = new AC(); } catch (e) { return false; }
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4;
    comp.attack.value = 0.003; comp.release.value = 0.25;
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(comp);
    comp.connect(ac.destination);
    sfxBus = ac.createGain();
    sfxBus.connect(master);
    musicBus = ac.createGain();
    musicBus.gain.value = MUSIC_LEVEL;
    musicBus.connect(master);
    const verb = ac.createConvolver();
    verb.buffer = impulse(2.6, 3.0);
    verbIn = ac.createGain();
    verbIn.gain.value = 0.4;
    verbIn.connect(verb);
    verb.connect(master);
    noiseBuf = makeNoise(2);
    return true;
  }

  function unlock() {
    if (!init()) return;
    if (ac.state === 'suspended') ac.resume();
    if (song.wanted !== song.name) startSong(song.wanted);
  }

  /* ── 재료 ── */
  function impulse(sec, decay) {
    const len = Math.floor(ac.sampleRate * sec);
    const buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }
  function makeNoise(sec) {
    const len = Math.floor(ac.sampleRate * sec);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  function makeClaps(sec) {
    const sr = ac.sampleRate, len = Math.floor(sr * sec);
    const buf = ac.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let k = 0; k < 300; k++) {
        const start = Math.floor(Math.pow(Math.random(), 1.7) * (len - sr * 0.05));
        const amp = 0.12 + Math.random() * 0.22;
        const clen = Math.floor(sr * (0.008 + Math.random() * 0.012));
        const a = 0.25 + Math.random() * 0.5;
        let lp = 0;
        for (let i = 0; i < clen; i++) {
          const r = Math.random() * 2 - 1;
          lp += a * (r - lp);
          d[start + i] += (r - lp) * amp * Math.exp(-i / (clen * 0.3));
        }
      }
    }
    return buf;
  }
  const now = () => ac.currentTime;
  function env(t, attack, peak, decay) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }
  function route(node, wet, bus) {
    node.connect(bus || sfxBus);
    if (wet > 0) {
      const w = ac.createGain();
      w.gain.value = wet;
      node.connect(w);
      w.connect(verbIn);
    }
  }
  function osc(type, f0, f1, t, dur) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
    return s;
  }
  function filt(type, freq, q) {
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q === undefined ? 1 : q;
    return f;
  }
  function chain(...nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; }

  /* ── 효과음 ── */
  const fx = {
    swing(t = now(), power = 1) { // 휘두르는 '휙'
      const dur = 0.17;
      const bp = filt('bandpass', 500, 1.6);
      bp.frequency.setValueAtTime(450, t);
      bp.frequency.exponentialRampToValueAtTime(2600, t + dur);
      route(chain(noise(t, dur), bp, env(t, 0.05, 0.26 * power, 0.12)), 0.05);
    },
    hit(t = now(), power = 1) { // 죽도가 호구에 맞는 '팡'
      route(chain(noise(t, 0.12), filt('bandpass', 2300, 1.1), env(t, 0.0015, 0.9 * power, 0.07)), 0.28);
      route(chain(osc('triangle', 560, 240, t, 0.08), env(t, 0.001, 0.55 * power, 0.09)), 0.2);
      route(chain(osc('sine', 190, 110, t, 0.14), env(t, 0.002, 0.45 * power, 0.14)), 0.15);
    },
    tap(t = now()) { // 끝으로 살짝 스침
      route(chain(noise(t, 0.05), filt('bandpass', 2900, 2), env(t, 0.001, 0.25, 0.04)), 0.1);
    },
    clash(t = now()) { // 죽도끼리 '탁 탁'
      for (let i = 0; i < 2; i++) {
        const tt = t + i * 0.028;
        route(chain(noise(tt, 0.05), filt('bandpass', 3200 - i * 600, 4), env(tt, 0.001, 0.6 - i * 0.25, 0.045)), 0.2);
      }
      route(chain(osc('square', 1400, 1100, t, 0.05), filt('bandpass', 1400, 6), env(t, 0.001, 0.12, 0.06)), 0.15);
    },
    stomp(t = now(), power = 1) { // 발구름(후미코미) '쿵'
      route(chain(osc('sine', 100, 46, t, 0.16), env(t, 0.002, 0.9 * power, 0.2)), 0.3);
      route(chain(noise(t, 0.1), filt('lowpass', 380, 0.7), env(t, 0.001, 0.55 * power, 0.09)), 0.3);
    },
    taiko(t = now(), power = 1, pitch = 1, bus) { // 태고 '둥'
      route(chain(osc('sine', 118 * pitch, 50 * pitch, t, 0.4), env(t, 0.003, power, 0.55)), 0.4, bus);
      route(chain(osc('triangle', 230 * pitch, 120 * pitch, t, 0.08), env(t, 0.002, 0.3 * power, 0.08)), 0.3, bus);
      route(chain(noise(t, 0.06), filt('lowpass', 1100, 0.7), env(t, 0.001, 0.45 * power, 0.05)), 0.3, bus);
    },
    ka(t = now(), power = 1, bus) { // 태고 테두리 '딱'
      route(chain(noise(t, 0.04), filt('bandpass', 3600, 2.5), env(t, 0.001, 0.4 * power, 0.03)), 0.2, bus);
      route(chain(osc('triangle', 1850, 1700, t, 0.04), env(t, 0.001, 0.15 * power, 0.035)), 0.2, bus);
    },
    hyoshigi(t = now()) { // 딱따기 '딱! 딱!'
      [0, 0.16].forEach((dt, i) => {
        const tt = t + dt, p = i ? 0.75 : 1;
        route(chain(osc('sine', 2450, 2400, tt, 0.15), env(tt, 0.001, 0.5 * p, 0.14)), 0.55);
        route(chain(osc('triangle', 1180, 1150, tt, 0.1), env(tt, 0.001, 0.4 * p, 0.09)), 0.5);
        route(chain(noise(tt, 0.03), filt('bandpass', 2600, 5), env(tt, 0.0008, 0.8 * p, 0.018)), 0.5);
      });
    },
    bell(t = now(), f = 196, dur = 5, vol = 0.5, bus) { // 종
      const parts = [[1, 1], [2.0, 0.45], [2.76, 0.5], [4.07, 0.25], [5.4, 0.16], [6.7, 0.08]];
      parts.forEach(([r, a], i) => {
        const d = dur / (1 + i * 0.7);
        route(chain(osc('sine', f * r, null, t, d), env(t, 0.004, vol * a, d)), 0.5, bus);
        if (i < 3) route(chain(osc('sine', f * r * 1.003, null, t, d), env(t, 0.004, vol * a * 0.4, d)), 0.5, bus);
      });
    },
    shutter(t = now()) { // 사진기 '찰칵' — 셔터 막이 열리고 닫히는 두 번의 짧은 소리
      for (const [d, v, f] of [[0, 0.55, 3400], [0.085, 0.4, 2300]]) {
        route(chain(noise(t + d, 0.05), filt('highpass', f, 0.8), env(t + d, 0.002, v, 0.035)), 0.02);
      }
      route(chain(osc('square', 1700, null, t, 0.014), env(t, 0.001, 0.07, 0.012)), 0);
    },
    applause(t = now(), vol = 0.45, dur = 2.4) { // 관중 박수
      if (!clapBuf) clapBuf = makeClaps(3.0);
      const s = ac.createBufferSource();
      s.buffer = clapBuf;
      s.playbackRate.value = 0.95 + Math.random() * 0.1;
      const g = ac.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.setValueAtTime(vol, t + dur * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(g);
      route(g, 0.3);
      s.start(t);
      s.stop(t + dur + 0.1);
    },
  };

  /* ── 악기 ── */
  // 고토: 카플러스-스트롱(뜯는 현) 합성
  function kotoBuffer(freq) {
    const sr = ac.sampleRate;
    const N = Math.max(2, Math.round(sr / freq));
    let item = kotoCache.get(N);
    if (item) return item;
    const len = Math.floor(sr * 2.6);
    const buf = ac.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const line = new Float32Array(N);
    let p = 0;
    for (let i = 0; i < N; i++) { p = p * 0.25 + (Math.random() * 2 - 1) * 0.75; line[i] = p; }
    let idx = 0;
    for (let i = 0; i < len; i++) {
      const nxt = idx + 1 === N ? 0 : idx + 1;
      const v = line[idx];
      line[idx] = (v + line[nxt]) * 0.5 * 0.9975;
      d[i] = v;
      idx = nxt;
    }
    let peak = 0;
    for (let i = 0; i < Math.min(len, 3000); i++) peak = Math.max(peak, Math.abs(d[i]));
    const k = peak > 0 ? 0.8 / peak : 1;
    for (let i = 0; i < len; i++) d[i] *= k;
    item = { buf, rate: freq / (sr / N) };
    kotoCache.set(N, item);
    return item;
  }
  function koto(freq, t, vel = 0.5, bendSemi = 0, bendAt = 0.3, bus) {
    const item = kotoBuffer(freq);
    const src = ac.createBufferSource();
    src.buffer = item.buf;
    const base = freq / (ac.sampleRate / Math.max(2, Math.round(ac.sampleRate / freq)));
    src.playbackRate.setValueAtTime(base, t);
    if (bendSemi) {
      src.playbackRate.setValueAtTime(base, t + bendAt);
      src.playbackRate.linearRampToValueAtTime(base * Math.pow(2, bendSemi / 12), t + bendAt + 0.12);
    }
    const body = filt('peaking', 900, 1.2);
    body.gain.value = 4;
    const g = ac.createGain();
    g.gain.setValueAtTime(vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    route(chain(src, body, filt('lowpass', 4200, 0.6), g), 0.35, bus || musicBus);
    src.start(t);
    src.stop(t + 2.6);
  }
  // 샤쿠하치(퉁소) 비슷한 숨소리 섞인 피리
  function flute(freq, t, dur, vel = 0.2, bus) {
    const out = bus || musicBus;
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 0.97, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.18);
    const o2 = ac.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq * 2 * 0.97, t);
    o2.frequency.exponentialRampToValueAtTime(freq * 2, t + 0.18);
    const lfo = ac.createOscillator();
    lfo.frequency.value = 5.2;
    const depth = ac.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(freq * 0.012, t + dur * 0.8);
    lfo.connect(depth);
    depth.connect(o.frequency);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.14);
    g.gain.setValueAtTime(vel, Math.max(t + 0.15, t + dur - 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ac.createGain();
    g2.gain.value = 0.12;
    o.connect(g);
    o2.connect(g2);
    g2.connect(g);
    route(g, 0.45, out);
    const gn = ac.createGain();
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(vel * 0.5, t + 0.05);
    gn.gain.exponentialRampToValueAtTime(vel * 0.12, t + 0.3);
    gn.gain.setValueAtTime(vel * 0.12, Math.max(t + 0.31, t + dur - 0.2));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    route(chain(noise(t, dur), filt('bandpass', freq * 2, 3), gn), 0.45, out);
    [o, o2, lfo].forEach((n) => { n.start(t); n.stop(t + dur + 0.05); });
  }

  /* ── 곡 ── (히라조시 조율: D G A B♭ D E♭ G A B♭ D E♭ G A) */
  const N = { D3: 146.83, G3: 196.0, A3: 220.0, Bb3: 233.08, D4: 293.66, Eb4: 311.13, G4: 392.0, A4: 440.0, Bb4: 466.16, D5: 587.33, Eb5: 622.25, G5: 783.99, A5: 880.0 };
  const STRINGS = ['D3', 'G3', 'A3', 'Bb3', 'D4', 'Eb4', 'G4', 'A4', 'Bb4', 'D5', 'Eb5', 'G5', 'A5'];
  const MELODY = [
    [0, 'A4', 0.55], [1, 'Bb4', 0.5], [1.5, 'A4', 0.4], [2, 'G4', 0.5], [3, 'D4', 0.5],
    [4, 'Eb4', 0.55], [5.5, 'D4', 0.4], [6, 'Bb3', 0.5],
    [8, 'A3', 0.5], [9, 'Bb3', 0.45], [9.5, 'D4', 0.45], [10, 'Eb4', 0.5], [11, 'G4', 0.5],
    [12, 'A4', 0.6, 1],
    [16, 'D5', 0.55], [17, 'Bb4', 0.5], [17.5, 'A4', 0.4], [18, 'G4', 0.5], [19, 'A4', 0.5],
    [20, 'Bb4', 0.55], [21.5, 'A4', 0.4], [22, 'G4', 0.5], [23, 'Eb4', 0.5],
    [24, 'D4', 0.55], [25, 'Eb4', 0.45], [25.5, 'D4', 0.4], [26, 'Bb3', 0.5], [27, 'A3', 0.5],
    [28, 'D4', 0.6],
  ];
  const BASS = [[0, 'D3'], [4, 'G3'], [8, 'D3'], [12, 'A3'], [16, 'D3'], [20, 'G3'], [24, 'D3'], [28, 'A3']];
  const FLUTE = [[0, 'D5', 3.6], [8, 'A4', 3.6], [16, 'G4', 3.6], [24, 'A4', 3.6]];
  const TAIKO = [[0, 'D', 1], [1.5, 'd', 0.45], [2, 'k', 0.5], [3, 'D', 0.8], [3.5, 'k', 0.4], [4, 'D', 1], [5.5, 'd', 0.5], [6, 'D', 0.7], [7, 'k', 0.5], [7.5, 'k', 0.4]];
  const OSTINATO = ['D3', 'A3', 'D4', 'A3', 'Eb4', 'D4', 'A3', 'Bb3'];

  const SONGS = {
    title: {
      bpm: 72, beats: 32,
      play(b, loop, t, spb) {
        for (const [at, n, v, bend] of MELODY) if (at >= b && at < b + 1) koto(N[n], t + (at - b) * spb, v * 0.55, bend || 0, spb * 1.4);
        for (const [at, n] of BASS) if (at === b) koto(N[n], t, 0.3);
        if (loop % 2 === 1) for (const [at, n, d] of FLUTE) if (at === b) flute(N[n], t, d * spb, 0.09);
        if (b === 30) for (let i = 0; i < 9; i++) koto(N[STRINGS[12 - i]], t + i * 0.045, 0.2);
      },
    },
    match: {
      bpm: 96, beats: 8,
      play(b, loop, t, spb) {
        for (const [at, k, v] of TAIKO) {
          if (at < b || at >= b + 1) continue;
          const tt = t + (at - b) * spb;
          if (k === 'k') fx.ka(tt, v * 0.45, musicBus);
          else fx.taiko(tt, v * (k === 'D' ? 0.5 : 0.32), k === 'D' ? 1 : 1.15, musicBus);
        }
        if (loop % 4 >= 2) koto(N[OSTINATO[b]], t, 0.16);
      },
    },
    champion: {
      bpm: 84, beats: 32,
      play(b, loop, t, spb) {
        SONGS.title.play(b, 1, t, spb);
        if (b % 4 === 0) fx.taiko(t, 0.45, 1, musicBus);
        if (b % 4 === 2) fx.taiko(t, 0.28, 1.1, musicBus);
      },
    },
  };

  function startSong(name) {
    if (song.timer) { clearInterval(song.timer); song.timer = 0; }
    song.name = name;
    if (!name || !ac) return;
    song.beat = 0;
    song.loop = 0;
    song.next = ac.currentTime + 0.12;
    const g = musicBus.gain;
    g.cancelScheduledValues(ac.currentTime);
    g.setValueAtTime(0.0001, ac.currentTime);
    g.linearRampToValueAtTime(MUSIC_LEVEL, ac.currentTime + 0.8);
    song.timer = setInterval(schedule, 40);
    schedule();
  }
  function schedule() {
    const S = SONGS[song.name];
    if (!S || !ac) return;
    const spb = 60 / S.bpm;
    if (song.next < ac.currentTime - 0.3) song.next = ac.currentTime + 0.05;
    while (song.next < ac.currentTime + 0.3) {
      if (!muted) S.play(song.beat, song.loop, song.next, spb);
      song.next += spb;
      if (++song.beat >= S.beats) { song.beat = 0; song.loop++; }
    }
  }
  function play(name) {
    song.wanted = name;
    if (ac && ac.state === 'running' && song.name !== name) startSong(name);
  }

  function jingle(name) {
    if (!ac || muted || hush) return;
    const t = ac.currentTime + 0.05;
    if (name === 'win') {
      fx.taiko(t, 0.9, 1, musicBus);
      fx.taiko(t + 0.28, 0.7, 1, musicBus);
      fx.taiko(t + 0.56, 1.0, 0.95, musicBus);
      ['D4', 'G4', 'A4', 'D5', 'G5'].forEach((n, i) => koto(N[n], t + 0.6 + i * 0.12, 0.45));
      fx.bell(t + 1.3, 880, 3, 0.16, musicBus);
    } else if (name === 'lose') {
      fx.bell(t, 130.8, 6, 0.42, musicBus);
      let at = 0.8;
      for (const [n, d] of [['A4', 0.9], ['G4', 0.9], ['Eb4', 1.0], ['D4', 2.2]]) { flute(N[n], t + at, d, 0.15); at += d; }
    } else if (name === 'champion') {
      for (let i = 0; i < 10; i++) fx.taiko(t + i * 0.09, 0.3 + i * 0.06, 1, musicBus);
      fx.taiko(t + 1.0, 1.2, 0.9, musicBus);
      fx.bell(t + 1.0, 196, 6, 0.38, musicBus);
      ['D4', 'G4', 'A4', 'Bb4', 'D5', 'Eb5', 'G5', 'A5'].forEach((n, i) => koto(N[n], t + 1.1 + i * 0.07, 0.4));
    }
  }

  function duck(level = 0.25, hold = 1.2) {
    if (!ac) return;
    const t = ac.currentTime, g = musicBus.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(MUSIC_LEVEL * level, t, 0.05);
    g.setTargetAtTime(MUSIC_LEVEL, t + hold, 0.4);
  }

  function toggleMute() {
    muted = !muted;
    store.set('muted', muted);
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ac.currentTime, 0.05);
    return muted;
  }

  // 오디오가 준비되기 전에는 아무 소리도 내지 않음
  const safeFx = {};
  for (const k of Object.keys(fx)) {
    safeFx[k] = (...args) => {
      if (!ac || muted || hush || ac.state !== 'running') return;
      try { fx[k](...args); } catch (e) { /* 소리 하나 실패해도 게임은 계속 */ }
    };
  }

  return {
    unlock,
    play,
    jingle: (n) => { try { jingle(n); } catch (e) { /* 무시 */ } },
    duck,
    toggleMute,
    fx: safeFx,
    get muted() { return muted; },
    get hush() { return hush; },
    set hush(v) { hush = !!v; },
    get ready() { return !!ac && ac.state === 'running'; },
  };
})();
