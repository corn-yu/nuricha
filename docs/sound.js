// 効果音とBGM。音のファイルは使わず、その場で音を作る。どれもこのゲームのためのオリジナル
(() => {
  let ac = null, out = null, sfx = null, music = null, hiss = null, on = true;
  try { on = localStorage.getItem("nuricha-sound") !== "off"; } catch {}
  const last = {};
  // ブラウザは、最初にクリックやキーを押すまで音を出せない
  function wake() {
    if (!ac) {
      ac = new AudioContext();
      const limit = ac.createDynamicsCompressor(); limit.threshold.value = -16; limit.ratio.value = 8; limit.connect(ac.destination);
      out = ac.createGain(); out.gain.value = on ? 0.6 : 0; out.connect(limit);
      sfx = ac.createGain(); sfx.connect(out); music = ac.createGain(); music.gain.value = 0.3; music.connect(out);
      hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      setInterval(tick, 60);
    }
    if (ac.state === "suspended" && !document.hidden) ac.resume();
  }
  for (const e of ["pointerdown", "keydown"]) addEventListener(e, wake, true);
  document.addEventListener("visibilitychange", () => { if (ac) document.hidden ? ac.suspend() : ac.resume(); });

  function shape(vol, at, dur, to, pan, attack = 0.004) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    if (pan) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(to); } else g.connect(to);
    return g;
  }
  // f1 から f2 へすべる音 / ザーッという音（f1 から f2 へこもり方が変わる）
  function tone(f1, f2, dur, vol, { type = "sine", wait = 0, pan = 0, to = sfx, attack } = {}) {
    const at = ac.currentTime + wait, o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f1, at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), at + dur);
    o.connect(shape(vol, at, dur, to, pan, attack)); o.start(at); o.stop(at + dur + 0.02);
  }
  function noise(f1, f2, dur, vol, { type = "lowpass", q = 1, wait = 0, pan = 0, to = sfx, attack } = {}) {
    const at = ac.currentTime + wait, s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = hiss; s.loop = true;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f1, at); f.frequency.exponentialRampToValueAtTime(Math.max(30, f2), at + dur);
    s.connect(f); f.connect(shape(vol, at, dur, to, pan, attack)); s.start(at, Math.random() * 0.8); s.stop(at + dur + 0.02);
  }
  const tune = (notes, step, vol, o = {}) => notes.forEach((f, i) => f && tone(f, f, o.len || step * 1.6, vol, { type: "triangle", ...o, wait: (o.wait || 0) + i * step }));
  const wob = (f) => f * (0.93 + Math.random() * 0.14);        // 毎回すこしちがう高さにする

  // v=大きさ、p=左右。名前ごとの音
  const make = {
    shot: (v, p) => { noise(wob(2400), 600, 0.09, 0.3 * v, { pan: p }); tone(wob(520), 190, 0.08, 0.16 * v, { pan: p }); },
    flick: (v, p) => noise(600, 2600, 0.16, 0.35 * v, { type: "bandpass", pan: p }),
    lob: (v, p) => { tone(wob(240), 520, 0.16, 0.35 * v, { pan: p }); noise(900, 400, 0.14, 0.25 * v, { pan: p }); },
    cannon: (v, p) => { tone(170, 45, 0.35, 0.8 * v, { pan: p }); noise(1200, 150, 0.3, 0.5 * v, { pan: p }); },
    beam: (v, p) => { tone(1500, 260, 0.24, 0.3 * v, { type: "sawtooth", pan: p }); noise(5000, 700, 0.25, 0.4 * v, { pan: p }); },
    sweep: (v, p) => { noise(400, 3200, 0.13, 0.45 * v, { type: "bandpass", q: 0.8, pan: p }); noise(1500, 300, 0.2, 0.25 * v, { wait: 0.1, pan: p }); },
    boom: (v, p) => { tone(130, 32, 0.6, 1 * v, { pan: p }); noise(2200, 80, 0.6, 0.8 * v, { pan: p }); },
    splash: (v, p) => { noise(1700, 380, 0.17, 0.3 * v, { pan: p }); tone(wob(300), 620, 0.09, 0.14 * v, { pan: p }); },
    hit: (v, p) => { tone(wob(900), 420, 0.07, 0.25 * v, { type: "square", pan: p }); noise(3000, 1200, 0.05, 0.25 * v, { pan: p }); },
    heal: (v, p) => { tone(784, 1175, 0.14, 0.22 * v, { pan: p }); tone(1175, 1568, 0.16, 0.16 * v, { wait: 0.07, pan: p }); },
    hurt: (v) => { tone(230, 85, 0.17, 0.5 * v, { type: "triangle" }); noise(700, 200, 0.12, 0.35 * v); },
    down: () => { tune([440, 370, 311, 220], 0.13, 0.4); tone(300, 50, 0.6, 0.4, { type: "sawtooth" }); },
    ko: (v, p) => { tone(700, 90, 0.35, 0.35 * v, { type: "triangle", pan: p }); noise(2600, 200, 0.35, 0.4 * v, { pan: p }); },
    myko: () => { tone(150, 40, 0.4, 0.8); noise(6000, 400, 0.5, 0.4); tune([659, 880, 1175, 1568], 0.06, 0.3, { type: "square", len: 0.16 }); for (let i = 0; i < 7; i++) tone(wob(2400), wob(3600), 0.12, 0.08, { wait: 0.2 + i * 0.06 }); },
    awake: () => { noise(200, 6000, 0.7, 0.4, { attack: 0.5 }); tone(110, 880, 0.6, 0.35, { type: "sawtooth", attack: 0.3 }); tune([523, 659, 784, 1047, 1319], 0.08, 0.35, { type: "square", wait: 0.5, len: 0.5 }); tone(65, 60, 1, 0.7, { wait: 0.5 }); },
    cutin: () => { noise(500, 5000, 0.2, 0.45, { type: "bandpass" }); tone(196, 98, 0.25, 0.5, { type: "sawtooth", wait: 0.15 }); },
    parry: (v = 1, p = 0) => { tone(wob(1900), 2500, 0.28, 0.3 * v, { type: "triangle", pan: p }); tone(wob(3100), 3300, 0.2, 0.16 * v, { pan: p }); noise(6000, 2500, 0.08, 0.3 * v, { type: "highpass", pan: p }); },        // 計算ふでで、キンッとはね返す
    take: () => { tune([392, 523, 659, 784, 1047, 1319, 1568], 0.055, 0.3, { len: 0.4 }); noise(1000, 8000, 0.6, 0.25, { attack: 0.3 }); },
    sp: (v, p) => { tone(220, 1100, 0.35, 0.4 * v, { type: "sawtooth", pan: p }); tune([523, 784, 1047], 0.07, 0.3 * v, { wait: 0.25, pan: p, len: 0.4 }); },
    spready: () => tune([784, 988, 1175, 1568], 0.07, 0.25),
    full: () => tune([1319, 1760], 0.06, 0.25),
    empty: () => tone(170, 140, 0.09, 0.22, { type: "square" }),
    jump: () => tone(260, 620, 0.15, 0.25),
    land: () => { tone(180, 70, 0.1, 0.35); noise(900, 300, 0.08, 0.18); },
    boing: () => { tone(160, 760, 0.3, 0.5, { type: "triangle" }); tone(330, 1200, 0.28, 0.2, { wait: 0.06 }); },
    dive: () => { noise(1600, 260, 0.24, 0.4); tone(520, 170, 0.2, 0.2); },
    rise: () => { noise(300, 1700, 0.15, 0.3); tone(200, 520, 0.12, 0.18); },
    step: (v) => noise(wob(800), 260, 0.05, 0.13 * v),
    roll: () => { tone(wob(90), 60, 0.12, 0.35); noise(420, 160, 0.1, 0.2); },
    back: () => tune([392, 523, 784], 0.07, 0.28),
    break: (v, p) => { noise(5000, 300, 0.4, 0.6 * v, { pan: p }); tune([880, 622, 440, 220], 0.05, 0.3 * v, { type: "square", pan: p, len: 0.1 }); },
    event: () => tune([784, 1047, 784, 1047, 1319], 0.1, 0.32, { type: "square", len: 0.13 }),
    wipe: () => noise(300, 5000, 0.8, 0.5, { type: "bandpass", attack: 0.4 }),
    fall: () => tone(1100, 260, 0.9, 0.16),
    count: () => tone(880, 880, 0.1, 0.35, { type: "square" }),
    start: () => { tune([523, 523, 0, 784], 0.13, 0.38, { type: "square", len: 0.16 }); noise(3000, 6000, 0.4, 0.2, { type: "highpass", wait: 0.39 }); },
    end: () => { for (let i = 0; i < 3; i++) tone(2100, 2000, i === 2 ? 0.6 : 0.18, 0.28, { type: "square", wait: i * 0.24, attack: 0.02 }); },
    drum: () => { for (let i = 0; i < 38; i++) noise(700, 260, 0.07, 0.1 + i * 0.006, { wait: i * 0.09 }); },
    win: () => { tune([523, 659, 784, 1047, 784, 1047, 1319], 0.13, 0.38, { type: "square", len: 0.26 }); tune([262, 330, 392, 523, 392, 523, 659], 0.13, 0.3, { len: 0.3 }); },
    lose: () => tune([494, 440, 392, 330, 262], 0.2, 0.34, { len: 0.4 }),
    point: () => tune([988, 1319, 988, 1319, 1976], 0.07, 0.2, { len: 0.2 }),
    click: () => tone(700, 940, 0.06, 0.22),
    no: () => tune([220, 175], 0.09, 0.25, { type: "square", len: 0.1 }),
    buy: () => tune([988, 1319], 0.07, 0.28, { type: "square", len: 0.18 }),
    grab: () => tone(420, 640, 0.07, 0.25), drop: () => { tone(640, 320, 0.09, 0.3); tune([784, 1175], 0.06, 0.2, { wait: 0.05 }); }, off: () => tone(520, 260, 0.1, 0.25),
    merge: () => { noise(400, 7000, 0.5, 0.25, { attack: 0.4 }); tune([523, 659, 784, 1047, 1319, 1568], 0.07, 0.32, { wait: 0.35, len: 0.45 }); },
    beat: () => { tone(70, 45, 0.12, 0.6); tone(62, 42, 0.12, 0.45, { wait: 0.17 }); },
  };
  // 同じ音が重なりすぎないように、短い間は鳴らさない
  function play(name, v = 1, p = 0, gap = 0.045) {
    if (!ac || !on || ac.state !== "running" || v < 0.03) return;
    if (ac.currentTime - (last[name] ?? -9) < gap) return;
    last[name] = ac.currentTime; Sound.played[name] = (Sound.played[name] || 0) + 1;
    make[name](v, Math.max(-0.8, Math.min(0.8, p)));
  }

  // ---- BGM：和音4つを回しながら、低音・メロディー・リズムを重ねる ----
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);
  const SONG = {
    menu: { bpm: 96, chords: [[48, 64, 67, 71], [45, 64, 67, 72], [50, 65, 69, 72], [43, 65, 69, 71]], wave: "sine",
      tune: [79, 0, 76, 0, 74, 76, 0, 72, 0, 0, 74, 0, 76, 0, 0, 0, 77, 0, 76, 0, 74, 72, 0, 69, 0, 0, 71, 0, 74, 0, 0, 0] },
    battle: { bpm: 142, chords: [[45, 60, 64, 69], [41, 60, 65, 69], [48, 60, 64, 67], [43, 59, 62, 67]], wave: "square",
      tune: [81, 0, 81, 84, 0, 83, 81, 0, 76, 0, 79, 0, 81, 0, 0, 0, 84, 0, 83, 0, 79, 0, 76, 79, 0, 74, 0, 76, 0, 72, 74, 0] },
  };
  let mode = "", beat = 0, next = 0, fast = 1;
  function tick() {
    if (!on || !mode || ac.state !== "running") return;
    if (next < ac.currentTime) next = ac.currentTime + 0.05;
    while (next < ac.currentTime + 0.2) {
      const s = SONG[mode], i = beat % 64, chord = s.chords[i >> 4], wait = next - ac.currentTime, len = 60 / (s.bpm * fast) / 4, o = { to: music, wait };
      const hard = mode === "battle";
      if (i % 4 === 0 || (hard && i % 4 === 2)) tone(hz(chord[0]), hz(chord[0]), len * 1.8, 0.55, { ...o, type: "triangle" });
      if (i % 8 === 4 || (!hard && i % 8 === 0)) for (const n of chord.slice(1)) tone(hz(n), hz(n), len * (hard ? 1.5 : 6), 0.13, { ...o, type: hard ? "sawtooth" : "sine" });
      const m = s.tune[beat % 32];
      if (m) tone(hz(m + (beat & 64 && hard ? -12 : 0)), hz(m + (beat & 64 && hard ? -12 : 0)), len * 1.9, 0.2, { ...o, type: s.wave });
      if (hard) {
        if (i % 4 === 0) tone(140, 42, 0.12, 0.7, o);
        if (i % 8 === 4) noise(3500, 900, 0.11, 0.4, o);
        if (i % 2 === 0) noise(8000, 7000, 0.03, 0.14, { ...o, type: "highpass" });
      } else if (i % 8 === 0) noise(6000, 5000, 0.04, 0.08, { ...o, type: "highpass" });
      next += len; beat++;
    }
  }
  const Sound = {
    play, played: {}, get on() { return on; }, get level() { return ac; },
    bgm(m, speed = 1) { fast = speed; if (m !== mode) { mode = m; beat = 0; next = 0; } },
    toggle() {
      on = !on; wake(); out.gain.setTargetAtTime(on ? 0.6 : 0, ac.currentTime, 0.02);
      try { localStorage.setItem("nuricha-sound", on ? "on" : "off"); } catch {}
      return on;
    },
    tap: (node) => { out.connect(node); },
  };
  globalThis.Sound = Sound;
})();
