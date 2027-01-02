// サバイバルの島の「使える構造物」14こ。場所と形は docs/stage.js の WORKS、動きの式は Stage.RIDES にあって、画面とサーバーで同じものを使う
// だから送るのは、時計（k）と、だれかが動かしている物だけ。survive.js が使う
const SEAT_WAIT = 4;                                            // 乗り物が来るまで、待てる秒
const SHOT = { fast: 1150, up: 980, wait: 12 };                 // 大砲：よこの速さ・上への速さ・うたないでいられる秒
const SINK = { down: 1.3, rest: 4, up: 430 };                   // 流砂：しずむ秒・つぎに入れるまでの秒・とびだす速さ
const BATH = { hp: 18 };                                        // 温泉：1秒にもどるHP。入っている間は、みんなの地図にうつる
const TOWER = { far: 1800, every: 1 };                          // 見はり塔：敵が見える広さ・しらべる間かく
const PLANT = { time: 5, need: 2 };                             // 工場：できるまでの秒・いるアイテムの数
const BALL = { small: 26, big: 84, grow: 0.045, hurt: 30, more: 0.45, fast: 190, back: 9, top: 620 };   // 雪玉：はじめと最大の大きさ・育ち方・当たったダメージ（大きいほど more の分ふえる）・痛くなる速さ・もどるまでの秒・いちばん速いとき

module.exports = ({ Stage, W, H, DT, slots, rand, ground, blocked, inPond, support, paint, damage, EXTRAS, fx, who, dist, mates, up, human, toss, loot, boxesNear, top, zone, now }) => {
  const x = {}, R = Stage.RIDES; let list = [], busy = new Map(), balls = new Map(), seen = new Map(), hot = [], t = 0;
  const workOf = (c) => Stage.workAt(c.x, c.y), from = (g) => busy.get(g.no) ?? null, taken = (g, n) => slots.some((c) => c.haul?.g === g && c.haul.n === n);
  const say = (c, k) => fx(["work", who(c), k]), inZone = (o, k = 0.95) => { const z = zone(); return Math.hypot(o.cx - z.x, o.cy - z.y) < z.r * k; };
  x.begin = () => { list = Stage.current.works || []; busy = new Map(); balls = new Map(); seen = new Map(); hot = []; Stage.dry = new Set(); for (const c of slots) Object.assign(c, { haul: null, sinkT: 0, wantWork: null, workRest: 0, deck: null, shot: null }); };
  x.stop = () => { x.begin(); list = []; };

  // ---- 乗る・動かす（Rキー）。できたら true
  const near = (c, g) => g && Stage.stations(g).find(([u, v, r, z]) => Math.hypot(c.x - u, c.y - v) < r && Math.abs(c.z - z) < 50);
  x.press = (c) => {
    if (c.haul) { leave(c, true); return true; } const g = workOf(c), at = near(c, g); if (!g || !at || !up(c) || c.sky || c.roll > 0 || c.air) return false; const k = g.kind;
    if (R[k]?.board) {
      let best = null; for (let d = 0; d < SEAT_WAIT * 2.5 && !best; d += 0.05) for (let n = 0; n < R[k].n; n++) if (!taken(g, n) && R[k].board(g, n, now() + d)) { best = { g, n, from: now() + d }; break; }
      if (!best) { say(c, "full"); return true; } ride(c, best); return true;
    }
    if (k === "tree") { ride(c, { g, n: at[4], from: now(), slide: 0 }); return true; }
    if (k === "cannon") { if (slots.some((o) => o.haul?.g === g)) { say(c, "full"); return true; } ride(c, { g, n: 0, from: now(), wait: SHOT.wait, ready: false }); return true; }
    if (k === "gate" || k === "crane") { if (from(g) === null) { busy.set(g.no, now()); fx(["lever", k === "gate" ? 0 : 1, Math.round(at[0]), Math.round(at[1]), who(c)]); } return true; }
    if (k === "plant") {
      if (from(g) !== null) return true; const mats = c.pouch.map((q, i) => [q.k, i]).filter((q) => q[0] < 50).sort((a, b) => a[0] % 4 - b[0] % 4).slice(0, PLANT.need); if (mats.length < PLANT.need) { say(c, "need"); return true; }
      const lv = Math.min(3, Math.max(...mats.map((q) => q[0] % 4)) + 1); for (const i of mats.map((q) => q[1]).sort((a, b) => b - a)) c.pouch.splice(i, 1);
      busy.set(g.no, now()); g.make = { lv, c }; fx(["lever", 2, Math.round(at[0]), Math.round(at[1]), who(c)]); return true;
    }
    return false;
  };
  function ride(c, haul) { Object.assign(c, { haul, using: null, dive: false, climb: null, wall: null, path: null, charge: 0, held: false, jump: false, vx: 0, vy: 0, vz: 0, lunge: null, wantWork: null, deck: null }); haul.ready = false; fx(["hop", who(c), haul.g.kind]); }
  function leave(c, hop) {
    const q = c.haul; if (!q) return; c.haul = null; const high = c.z - support(c.x, c.y, c.z + 4);
    Object.assign(c, { vx: 0, vy: 0, vz: hop ? 200 : 0, onFloor: false, think: 0, goal: null, held: false, charge: 0, hopped: false, workRest: now() + 25 });
    if (high > 150) Object.assign(c, { sky: 2, glide: true, lift: 0, vz: -60, plan: c.wantUp || null, wantUp: null });   // 高い所からは、すべるように飛ぶ
    else if (c.z < ground(c.x, c.y)) { c.z = ground(c.x, c.y); c.onFloor = true; }
  }
  x.drop = (c) => { c.haul = null; c.shot = null; };
  // 乗っている人の1こま。撃てるときは true
  x.sit = (c, input) => {
    const q = c.haul, g = q.g, k = g.kind, T = now(); if (input) { c.aim = input.aim; c.pitch = input.pitch; if (!input.jump && !input.shoot) q.ready = true; } c.tea = Math.min(100, c.tea + DT * 8 * (c.b.refill || 1)); c.onFloor = false; c.vz = 0;
    if (T < q.from) { if (input?.jump && q.ready) { leave(c, false); return false; } c.onFloor = true; return true; }   // 来るのを待っている
    if (k === "sink") {
      if (!q.out) { c.z -= 60 * DT; if (T - q.from > SINK.down) { q.out = true; const to = hole(g); c.haul = null; Object.assign(c, { x: to.cx, y: to.cy, z: ground(to.cx, to.cy) + 4, vz: SINK.up, onFloor: false, sinkT: T + SINK.rest, safe: Math.max(c.safe, 0.8), think: 0, goal: null, path: null, workRest: T + 30 }); paint(to.cx, to.cy, 46, c.team, c); fx(["pops", to.cx, to.cy, who(c)]); } } return false;
    }
    if (k === "cannon") {
      [c.x, c.y, c.z] = [g.cx, g.cy, ground(g.cx, g.cy) + 62]; q.wait -= DT; let go = q.wait <= 0 || (input && q.ready && (input.jump || input.shoot));
      if (!input) { const to = c.wantUp || zone(); c.aim = Math.atan2(to.y - c.y, to.x - c.x); go = T - q.from > 0.8; }
      if (go) { const a = Math.cos(c.aim), b = Math.sin(c.aim); c.haul = null; Object.assign(c, { x: c.x + a * 40, y: c.y + b * 40, sky: 2, glide: true, lift: 1, shot: { vx: a * SHOT.fast, vy: b * SHOT.fast, vz: SHOT.up }, jump: false, held: false, plan: c.wantUp || null, wantUp: null, workRest: T + 30 }); fx(["shoot", Math.round(g.cx), Math.round(g.cy), Math.round(c.z), who(c)]); }
      return false;
    }
    if (input?.jump && q.ready) { leave(c, true); return false; }
    if (k === "tree") { q.slide += DT / 1.5; const [x0, y0, z0, x1, y1, z1] = Stage.ropes(g)[q.n], s = Math.min(1, q.slide); [c.x, c.y, c.z] = [x0 + (x1 - x0) * s, y0 + (y1 - y0) * s, z0 + (z1 - z0) * s - 46]; if (s >= 1) { c.z = Math.max(c.z, ground(c.x, c.y)); leave(c, false); } return true; }
    [c.x, c.y, c.z] = R[k].at(g, q.n, T);
    if (k === "cart" && (q.ink = (q.ink || 0) - DT) <= 0) { q.ink = 0.09; paint(Math.round(c.x), Math.round(c.y), 28, c.team, c); }   // 線路の上が、自分の色になる
    if (k === "cart" && !input && T - q.from > 7) leave(c, true); else if (R[k].exit?.(g, q.n, T)) leave(c, false); return true;
  };
  // 流砂の出口：円の中の、ほかの流砂。なければ、いちばん円に近い所
  function hole(g) { const all = list.filter((o) => o.kind === "sink" && o !== g), ok = all.filter((o) => inZone(o, 0.9)).sort((a, b) => Math.hypot(a.cx - g.cx, a.cy - g.cy) - Math.hypot(b.cx - g.cx, b.cy - g.cy)).slice(0, 4), z = zone(); return ok.length ? ok[Math.random() * ok.length | 0] : all.sort((a, b) => Math.hypot(a.cx - z.x, a.cy - z.y) - Math.hypot(b.cx - z.x, b.cy - z.y))[0] || g; }

  // ---- 動く床（渡し船・クレーン）：上にいる人を、いっしょに運ぶ。game.js の move が、足をつける高さをきく
  const decks = (g, T) => g.kind === "ferry" ? [0, 1].map((n) => [...R.ferry.at(g, n, T).slice(0, 3), 78, 48]) : g.kind === "crane" ? [[...R.crane.at(g, 0, from(g) === null ? null : T - from(g)).slice(0, 3), 62, 62]] : [];
  x.deck = (c, base) => { const g = workOf(c); c.deck = null; if (!g || (g.kind !== "ferry" && g.kind !== "crane")) return base; for (const [u, v, z, a, b] of decks(g, now())) if (Math.abs(c.x - u) < a && Math.abs(c.y - v) < b && c.z > z - 20 && z > base) { c.deck = g; return z; } return base; };
  function carry(c) { const g = c.deck, old = decks(g, now() - DT), list_ = decks(g, now()), n = old.findIndex(([u, v, , a, b]) => Math.abs(c.x - u) < a + 2 && Math.abs(c.y - v) < b + 2); if (n < 0 || !c.onFloor) return; const u = c.x + list_[n][0] - old[n][0], v = c.y + list_[n][1] - old[n][1]; if (!blocked(u, v, list_[n][2], 12)) { c.x = u; c.y = v; } if (Math.abs(c.z - old[n][2]) < 12) c.z = list_[n][2]; }

  // ---- 雪玉
  const homeOf = (g, n) => { const [u, v] = Stage.snowballs(g)[n]; return { no: g.no, n, x: u, y: v, z: ground(u, v), vx: 0, vy: 0, r: BALL.small, team: 0, by: null, gone: 0 }; }, ballOf = (g, n) => balls.get(g.no * 4 + n) || homeOf(g, n);
  function push(c, g) {
    for (let n = 0; n < 2; n++) {
      const o = ballOf(g, n), d = Math.hypot(o.x - c.x, o.y - c.y), sp = Math.hypot(c.vx, c.vy); if (o.gone > 0 || d > o.r + 17 || Math.abs(c.z - o.z) > 46 || sp < 40) continue; const a = (o.x - c.x) / (d || 1), b = (o.y - c.y) / (d || 1); if (a * c.vx + b * c.vy < sp * 0.3) continue;
      const v = Math.max(sp * 1.3, a * o.vx + b * o.vy); o.vx = a * v; o.vy = b * v; o.team = c.team; o.by = c; balls.set(g.no * 4 + n, o);
    }
  }
  function roll(o, key) {
    if (o.gone > 0) { if ((o.gone -= DT) <= 0) balls.delete(key); return; }
    const gx = (ground(o.x + 9, o.y) - ground(o.x - 9, o.y)) / 18, gy = (ground(o.x, o.y + 9) - ground(o.x, o.y - 9)) / 18, steep = Math.abs(gx) < 1.3 && Math.abs(gy) < 1.3; if (steep) { o.vx -= gx * 900 * DT; o.vy -= gy * 900 * DT; } o.vx *= 1 - 0.28 * DT; o.vy *= 1 - 0.28 * DT;
    let sp = Math.hypot(o.vx, o.vy); if (sp > BALL.top) { o.vx *= BALL.top / sp; o.vy *= BALL.top / sp; sp = BALL.top; } const u = o.x + o.vx * DT, v = o.y + o.vy * DT; o.r = Math.min(BALL.big, o.r + sp * DT * BALL.grow); o.old = (o.old || 0) + DT;
    const crash = Stage.outside(u, v, 20) || inPond(u, v) || Stage.inWall(u, v, o.r * 0.6) || ground(u, v) - o.z > 24; if (crash || (sp < 14 && o.old > 2 && Math.hypot(gx, gy) < 0.1) || o.old > 30) { if (crash && sp > 60) burst(o); else o.gone = BALL.back; return; }
    o.x = u; o.y = v; const g = ground(u, v); o.z = o.z - g > 14 ? Math.max(g, o.z - 420 * DT) : g;
    if (sp > BALL.fast) for (const c of slots) if (c.team !== o.team && c.dead <= 0 && !c.sky && !c.haul && !(c.ran > 0) && Math.abs(c.z - o.z) < o.r + 20 && Math.hypot(c.x - u, c.y - v) < o.r + 15 && damage(c, BALL.hurt + o.r * BALL.more, o.team, o.by)) { c.ran = 1; c.vx = o.vx * 1.4; c.vy = o.vy * 1.4; c.vz = 260; c.onFloor = false; c.hop = 0.35; fx(["splash", Math.round(c.x), Math.round(c.y), 36, o.team]); }
  }
  function burst(o) { o.gone = BALL.back; paint(Math.round(o.x), Math.round(o.y), Math.round(o.r * 1.5), o.team, o.by); fx(["snow", Math.round(o.x), Math.round(o.y), Math.round(o.z), Math.round(o.r)]); }

  // ---- 1こま
  x.tick = () => {
    const T = now(); t -= DT; hot = [];
    for (const [no, at] of busy) { const g = list[no], d = T - at; if (g.kind === "gate") { const on = d > Stage.GATE.fall * 0.6 && d < Stage.GATE.all - Stage.GATE.fall * 0.6; on ? Stage.dry.add(no) : Stage.dry.delete(no); if (d > Stage.GATE.all) busy.delete(no); } else if (g.kind === "crane") { if (d > R.crane.all) busy.delete(no); } else if (d > PLANT.time) { busy.delete(no); product(g); } }
    for (const [key, o] of [...balls]) roll(o, key); const spy = new Map();
    for (const c of slots) {
      if (c.dead > 0 || c.sky || c.ride || c.haul) { c.deck = null; continue; } if (c.deck) carry(c); const g = workOf(c); if (!g) continue; const k = g.kind, d = Math.hypot(c.x - g.cx, c.y - g.cy);
      if (k === "ball") push(c, g);
      else if (k === "bath") { if (d < Stage.BATH_R && Math.abs(c.z - ground(c.x, c.y)) < 20 && !c.knock) { hot.push(who(c)); if (c.hp < top(c)) c.hp = Math.min(top(c), c.hp + BATH.hp * DT); } }
      else if (k === "sink") { if (d < Stage.SINK_R && c.onFloor && up(c) && !(c.sinkT > T) && !(c.roll > 0) && (human(c) || c.wantWork === g)) ride(c, { g, n: 0, from: T }); }
      else if (k === "tower" && c.z > 280 && !c.knock) spy.set(c.team, c);
      if (!human(c) && c.wantWork === g && up(c)) { if (k !== "bath" && near(c, g)) { c.wantWork = null; c.workRest = T + 25; x.press(c); } }
    }
    if (t <= 0) { t = TOWER.every; for (const [team, c] of spy) if (slots.some((o) => o.team === team && human(o))) x.notes.push([team, { type: "spy", list: slots.filter((o) => o.team !== team && o.dead <= 0 && !o.sky && dist(o, c) < TOWER.far).map((o) => [who(o), Math.round(o.x), Math.round(o.y)]) }]); }
  };
  x.notes = [];
  // 工場でできた武器：持ち物よりひとつ上の強さの部品が、2つついて出てくる
  function product(g) { const { lv, c } = g.make || { lv: 1, c: slots[0] }, [w, kit] = loot(c), at = []; for (const k of [0, 1, 2, 3, 4, 5].sort(() => Math.random() - 0.5)) if (at.length < 2 && Stage.fits(k * 4 + lv, w, c.team)) at.push(k * 4 + lv); const [u, v] = Stage.stations(g)[0]; toss({ x: u, y: v, z: ground(u, v) }, { w, kit, at }); fx(["made", Math.round(u), Math.round(v), w]); g.make = null; }

  // ---- CPU：近くに使える物があれば、ときどき使う。[x, y] か null
  const spot = (g) => { const s = Stage.stations(g)[0] || [g.cx, g.cy]; return [s[0], s[1]]; };
  x.errand = (c) => {
    const T = now(); if (c.wantWork) { if (c.wantT > T && (c.wantWork.kind !== "bath" || c.hp < top(c) * 0.95)) { return spot(c.wantWork); } c.wantWork = null; c.workRest = T + 20; }
    if (c.workRest > T || c.bare || Math.random() > 0.35) return null; const weak = c.hp < top(c) * 0.6, mats = c.pouch.filter((q) => q.k < 50).length >= PLANT.need;
    const use = { bath: weak, plant: mats, cannon: !weak, mill: !weak, lift: !weak, gate: true, crane: true, cart: !weak, sink: !inZone({ cx: c.x, cy: c.y }, 0.8) };
    const g = list.filter((o) => use[o.kind] && Math.hypot(o.cx - c.x, o.cy - c.y) < (o.kind === "bath" ? 3000 : 2600) && inZone(o) && from(o) === null).sort((a, b) => Math.hypot(a.cx - c.x, a.cy - c.y) - Math.hypot(b.cx - c.x, b.cy - c.y))[0]; if (!g) { c.workRest = T + 6; return null; }
    c.wantWork = g; c.wantT = T + 22; if (["cannon", "mill"].includes(g.kind)) { const z = zone(), b = boxesNear(g.cx, g.cy, 2600).filter((o) => !o.house && Math.hypot(o.x - g.cx, o.y - g.cy) > 900 && Math.hypot(o.x - z.x, o.y - z.y) < z.r * 0.9)[0]; c.wantUp = b ? { x: b.x, y: b.y + 30, k: 0 } : null; if (!b) { c.wantWork = null; c.workRest = T + 15; return null; } }
    return spot(g);
  };
  x.view = () => { const haul = slots.map((c, i) => c.haul ? [i, c.haul.g.no, c.haul.n, +Math.max(0, c.haul.from - now()).toFixed(1)] : 0).filter(Boolean); return { k: +now().toFixed(3), ...(busy.size ? { busy: [...busy].map(([no, at]) => [no, +(now() - at).toFixed(2)]) } : {}), ...(balls.size ? { balls: [...balls.values()].map((o) => [o.no, o.n, Math.round(o.x), Math.round(o.y), Math.round(o.z), Math.round(o.r), o.gone > 0 ? 1 : 0, o.team]) } : {}), ...(haul.length ? { haul } : {}), ...(hot.length ? { hot } : {}) }; };
  return x;
};
