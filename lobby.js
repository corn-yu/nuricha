// 対戦の一覧と、出入り。つないだ人は、まず広場（だれも試合をしない、デモとショップの部屋）に入る
// 対戦を立てると game.js の部屋が1つでき、だれもいなくなると消える。server.js・worker.js・room.js が使う
const Up = require("./upgrades.js"), makeGame = require("./arena.js");
const MATCHES = 8, MEGAS = 2, PEOPLE = 40;    // 同時に立てられる対戦の数（そのうちメガバトルの数）と、つなげる人数
const clean = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, n) : "");

// 回線が急に切れると、いなくなった知らせが来ないことがある。画面は20秒ごとに ping を送るので、QUIET ミリ秒だまっている人は外す
// （かくれたタブは1分に1回しか送れないので、長めに待つ。ping を送らない前の版の画面は、外さない）
const QUIET = 150000, SWEEP = 15000;
module.exports = ({ quiet = QUIET, sweep = SWEEP } = {}) => {
  const people = new Set(), matches = new Map(), bags = new Map();
  let store = { get: () => null, put: () => {} }, nextId = 1, told = "", watch = null;
  // 持ちものは、同じ人なら広場でも対戦でも同じ1つを使う（別々に書きかえて、片方が消えないように）
  const shared = {
    get(key) { if (!bags.has(key)) { const bag = Promise.resolve(store.get(key)).then((v) => v || Up.blank()); bags.set(key, bag); bag.catch(() => bags.delete(key)); } return bags.get(key); },
    put: (key, v) => store.put(key, v), get noPay() { return store.noPay; },
  };
  const plaza = makeGame(); plaza.useStore(shared);
  const list = () => JSON.stringify({ type: "rooms", rooms: [...matches.values()].map((m) => ({ id: m.id, lock: !!m.lock, ...m.game.info() })) });
  function tell() { const t = list(); if (t === told) return; told = t; for (const p of people) if (!p.match) p.send(t); }
  function enter(p, match, m) {
    const from = p.match;
    p.inner.leave(); p.match = match; p.inner = (match ? match.game : plaza).connect(p.send);
    if (p.login) p.inner.message(p.login);
    if (match) p.inner.message(JSON.stringify({ type: "join", name: clean(m.name, 8), team: m.team, weapon: m.weapon, kit: m.kit }));
    else p.send(list());
    close(from); tell();
  }
  function close(match) { if (match && !match.game.info().n) matches.delete(match.id); }
  function look() { for (const p of [...people]) if (p.pings && Date.now() - p.heard > quiet) { p.leave(); p.drop?.(); } }
  // drop＝だまっている人を外したあと、つなぎを閉じる
  function connect(send, drop) {
    if (people.size >= PEOPLE) return null;
    const p = { send, match: null, inner: plaza.connect(send), login: "", key: "", wait: 0, heard: Date.now(), pings: false, drop }, no = (why) => send(JSON.stringify({ type: "no", why }));
    people.add(p); send(list()); watch ||= setInterval(look, sweep);
    const player = {
      message(text) {
        if (typeof text !== "string" || text.length > 700 || !people.has(p)) return;
        let m; try { m = JSON.parse(text); } catch { return; }
        if (!m) return;
        p.heard = Date.now();
        if (m.type === "ping") { p.pings = true; return; }
        if (m.type === "login" && !p.login && typeof m.key === "string") { p.login = text; p.key = m.key; }
        if (m.type === "make") {
          if (p.match) return;
          const mega = [4, 5, 6, 8].includes(m.mode);                           // 10対10。計算が重いので、数をしぼる
          if (matches.size >= MATCHES) return no("many");
          if (mega && [...matches.values()].filter((x) => x.mega).length >= MEGAS) return no("mega");
          const solo = m.mode === 8 ? ([10, 20, 30, 40].includes(m.people) ? m.people : 10) : 0;   // サバイバルの人数。人数に合った広さの島になる
          const match = { id: String(nextId++), lock: clean(m.lock, 12), mega, game: makeGame(solo || mega) };
          match.game.useStore(shared); match.game.host(m, (clean(m.name, 8) || "ゲスト") + "の対戦", tell);
          matches.set(match.id, match); enter(p, match, m);
        } else if (m.type === "enter") {
          const match = matches.get(m.id);
          if (p.match) return;
          if (!match) return no("gone");
          if (match.lock) {                                    // 鍵を続けて試せないように、まちがえたら少し待たせる
            if (Date.now() < p.wait) return no("wait");
            if (clean(m.lock, 12) !== match.lock) { p.wait = Date.now() + 1500; return no("lock"); }
          }
          const { n, max } = match.game.info();
          if (n >= max) return no("full");
          enter(p, match, m);
        } else if (m.type === "quit") { if (p.match) enter(p, null); }
        else if (p.match ? m.type !== "join" : !["join", "team", "start", "input"].includes(m.type)) p.inner.message(text);
      },
      leave() {
        if (!people.delete(p)) return;
        p.inner.leave(); close(p.match); tell();
        if (p.key && ![...people].some((o) => o.key === p.key)) bags.delete(p.key);
        if (!people.size) { clearInterval(watch); watch = null; }
      },
    };
    p.leave = player.leave; return player;
  }
  return { connect, idle: () => [...matches.values()].every((m) => m.game.idle()), empty: () => !matches.size, useStore: (s) => { store = s; } };
};
