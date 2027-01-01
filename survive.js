// サバイバル：広い島にバラバラにおりて、武器をさがし、最後の1人をめざす。game.js が使う
// 宝箱（Stage.current.chests）にさわると、武器とサブ武器が出る。たおされた人は、持っていた武器を落とす
// もやもや（安全な円の外）にいると、HPがへっていく。円は少しずつ小さくなる
// [待つ秒, ちぢむ秒, ちぢんだあとの半径（はじめを1とする）, 円の外で1秒にへるHP]。秒は、島のはしから真ん中まで走る時間を1とする（広い島ほど、ゆっくり）
const PACE = [[0.45, 0.5, 0.62, 1], [0.3, 0.35, 0.36, 2], [0.2, 0.25, 0.18, 5], [0.12, 0.2, 0.07, 10], [0.1, 0.15, 0, 25]];
const BAG = 5;                                                 // 持てる武器の数
const REACH = 38, OPEN = 40, CURE = 40;                          // 武器を拾える・宝箱があく・宝箱でもどるHP

module.exports = ({ W, H, DT, Stage, slots, rand, clamp, ground, blocked, inPond, support, fx, loot, kill, human }) => {
  const s = { on: false }; let T = null, id = 1;
  const alive = () => slots.filter((c) => c.dead <= 0), dist = (c, o) => Math.hypot(c.x - o.x, c.y - o.y), R0 = Math.hypot(W, H) / 2, RINGS = PACE.map(([a, b, ...more]) => [Math.round(a * R0 / 185), Math.round(b * R0 / 185), ...more]);
  const lots = []; let lotsOf = null;                          // 区画ごとの宝箱の番号（広い島で、全部の宝箱を毎回調べないため）
  const boxesAt = (c) => { if (lotsOf !== Stage.current) { lotsOf = Stage.current; lots.length = 0; for (const p of Stage.current.plots) lots.push(p[4].chests.map((_, i) => p[4].chests.from + i)); } return lots[clamp(Math.floor(c.y / Stage.PLOT), 0, H / Stage.PLOT - 1) * (W / Stage.PLOT) + clamp(Math.floor(c.x / Stage.PLOT), 0, W / Stage.PLOT - 1)]; };
  const clear = (x, y, r = 30) => !Stage.outside(x, y, r) && !blocked(x, y, ground(x, y), r) && !inPond(x, y);
  s.begin = () => {
    const spots = [...Stage.current.spawns]; for (let i = spots.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [spots[i], spots[j]] = [spots[j], spots[i]]; }
    Object.assign(s, { on: true }); T = { x: W / 2, y: H / 2, r: R0, step: 0, t: RINGS[0][0], moving: false, from: null, to: null, items: [], open: [], boxes: Stage.current.chests.map(([x, y]) => ({ x, y, z: null })), out: 0, people: slots.some(human), got: new Set() };
    next();
    slots.forEach((c, i) => { const [x, y] = spots[i % spots.length]; Object.assign(c, { x: x + (i >= spots.length ? 40 : 0), y, aim: Math.atan2(H / 2 - y, W / 2 - x), bare: true, bag: [], hand: 0, weapon: 0, kit: 0, safe: 4, fresh: false, back: 0, place: 0, out: false, run: 0 }); c.z = ground(c.x, c.y); });
  };
  s.stop = () => { s.on = false; T = null; for (const c of slots) { c.bare = c.out = false; c.bag = []; } };
  // つぎの円は、今の円の中のどこかになる
  function next(n = 0) { const k = R0 * RINGS[T.step][2], a = rand(0, 7), q = Math.sqrt(Math.random()) * Math.max(0, T.r - k) * (T.step ? 1 : 0.35); T.to = { x: clamp(T.x + Math.cos(a) * q, 200, W - 200), y: clamp(T.y + Math.sin(a) * q, 200, H - 200), r: k }; if (n < 40 && Stage.shore(T.to.x, T.to.y) < 700) next(n + 1); }   // 円の真ん中が、海にならないように
  function ring() {
    T.t -= DT * (T.people && !alive().some(human) ? 5 : 1);      // 人がみんなやられたら、早送りにして、見ている人を待たせない
    if (T.moving) { const k = clamp(1 - T.t / RINGS[T.step][1], 0, 1); for (const n of ["x", "y", "r"]) T[n] = T.from[n] + (T.to[n] - T.from[n]) * k; }
    if (T.t > 0) return;
    if (!T.moving) { T.moving = true; T.t = RINGS[T.step][1]; T.from = { x: T.x, y: T.y, r: T.r }; fx(["ring", 1]); }
    else { T.moving = false; if (T.step < RINGS.length - 1) { T.step++; T.t = RINGS[T.step][0]; next(); fx(["ring", 0]); } else T.t = 1e9; }
  }
  const put = (x, y, w, kit) => { T.items.push({ id: id++, x, y, z: support(x, y, 999), w, kit }); if (T.items.length > 110) T.items.shift(); };
  function toss(c, w, kit) {                                    // 足もとの近くへ落とす
    for (let k = 0; k < 14; k++) { const a = rand(0, 7), r = rand(30, 60), x = c.x + Math.cos(a) * r, y = c.y + Math.sin(a) * r; if (clear(x, y, 16) && Math.abs(ground(x, y) - ground(c.x, c.y)) < 30) return put(x, y, w, kit); }
    put(clamp(c.x, 40, W - 40), clamp(c.y, 40, H - 40), w, kit);
  }
  const hold = (c, n) => { c.hand = n; Object.assign(c, { bare: false, weapon: c.bag[n].w, kit: c.bag[n].kit, held: false, charge: 0, cool: 0.25 }); };   // もちものの n 番目を、手に持つ
  const has = (c, w, kit) => c.bag.some((q) => q.w === w && q.kit === kit);
  // ひろう。あきがあれば、もちものに入る。いっぱいなら、今持っている武器と取りかえる
  function gain(c, w, kit) { if (c.bag.length < BAG) { c.bag.push({ w, kit }); if (c.bare) { hold(c, 0); c.tea = Math.max(c.tea, 60); } } else { const q = c.bag[c.hand]; put(c.x, c.y, q.w, q.kit); c.bag[c.hand] = { w, kit }; hold(c, c.hand); } fx(["arm", slots.indexOf(c), w, kit]); }
  function take(c, o) { T.items = T.items.filter((q) => q !== o); gain(c, o.w, o.kit); }
  s.pick = (c, n) => { if (s.on && c.dead <= 0 && c.bag[n] && n !== c.hand && !(c.roll > 0)) { hold(c, n); fx(["hand", slots.indexOf(c)]); } };
  // CPU は、相手との距離に合った武器に持ちかえる
  const choose = (c) => { const foe = c.mind?.foe; if (!foe || c.bag.length < 2) return; const d = dist(c, foe), fit = (q) => Math.abs((Stage.arm(q.w, c.team).range || 150) - d); let best = c.hand; c.bag.forEach((q, n) => { if (fit(q) < fit(c.bag[best]) - 60) best = n; }); s.pick(c, best); };
  const nearest = (c) => { let best = null, top = REACH; for (const o of T.items) if (Math.abs(o.z - c.z) < 50) { const d = dist(c, o); if (d < top) { top = d; best = o; } } return best; };
  s.swap = (c) => { if (!s.on || c.dead > 0) return; const o = nearest(c); if (o) take(c, o); };
  s.tick = () => {
    ring();
    for (const c of slots) {
      if (c.dead > 0) continue;
      boxesAt(c).forEach((i) => { const b = T.boxes[i]; if (T.got.has(i) || dist(c, b) > OPEN) return; b.z ??= support(b.x, b.y, 999); if ( Math.abs(b.z - c.z) > 45 || dist(c, b) > OPEN) return; T.open.push(i); T.got.add(i); c.hp = Math.min(100 * c.b.hp, c.hp + CURE); let [w, kit] = loot(c); for (let k = 0; k < 8 && c.bag.some((q) => q.w === w); k++) [w, kit] = loot(c); fx(["chest", Math.round(b.x), Math.round(b.y), slots.indexOf(c)]); if (c.bag.length < BAG) gain(c, w, kit); else toss(c, w, kit); });
      if (c.bag.length < BAG) { const o = nearest(c); if (o && !has(c, o.w, o.kit)) take(c, o); } if (!human(c) && (c.swapT = (c.swapT || 0) - DT) < 0) { c.swapT = 1.5; choose(c); }
      c.out = Math.hypot(c.x - T.x, c.y - T.y) > T.r;
      if (c.out && c.safe <= 0) { c.hp -= RINGS[T.step][3] * DT; if (c.hp <= 0) kill(c); }
    }
    const left = alive(); if (left.length <= 1) return true;
    if (T.people && !slots.some(human)) { if ((T.out += DT) > 6) return true; } else T.out = 0;   // 見ている人もいなくなったら、終わる
    return false;
  };
  s.down = (c) => { if (!s.on) return; c.place = alive().length + 1; for (const q of c.bag) toss(c, q.w, q.kit); c.bag = []; c.bare = true; };
  // 順位。生きている人は1位（人がいなくなって終わった時は、たおした数の多い順）。[枠, 順位, たおした数, 名前]
  s.result = (nameOf) => {
    const left = alive().sort((a, b) => b.did.ko - a.did.ko || b.hp - a.hp); left.forEach((c, i) => { c.place = i + 1; });
    return [...slots].sort((a, b) => a.place - b.place || b.did.ko - a.did.ko).map((c) => [slots.indexOf(c), c.place, c.did.ko, nameOf(c)]);
  };
  // CPU の行き先。[x, y]
  s.errand = (c) => {
    const to = T.moving || T.t < 12 + (Math.hypot(c.x - T.to.x, c.y - T.to.y) - T.to.r) / 130 ? T.to : T, safe = (o, k = 0.92) => Math.hypot(o.x - to.x, o.y - to.y) < Math.max(40, to.r * k);
    if (c.bare) {                                               // まず武器。安全な所の、近い宝箱か落ちている武器
      let best = null, top = Infinity;
      T.boxes.forEach((b, i) => { if (T.got.has(i) || !safe(b, 1)) return; const d = dist(c, b) * (1 + (slots.indexOf(c) * 7 + i * 13) % 10 * 0.06); if (d < top) { top = d; best = b; } });
      for (const o of T.items) if (safe(o, 1) && dist(c, o) < top) { top = dist(c, o); best = o; }
      if (best) return [best.x, best.y];
    }
    if (!safe(c)) { for (let k = 0; k < 20; k++) { const a = Math.atan2(c.y - to.y, c.x - to.x) + rand(-0.7, 0.7), r = to.r * rand(0.2, 0.8), x = to.x + Math.cos(a) * r, y = to.y + Math.sin(a) * r; if (clear(x, y)) return [x, y]; } }
    const left = alive();
    if (T.step < 2 && Math.random() < 0.6) {                    // はじめのうちは、近くの建物をまわって、宝箱をさがす
      const b = T.boxes.filter((b, i) => dist(c, b) < 1300 && !T.got.has(i) && safe(b)).sort((a, b) => dist(c, a) - dist(c, b))[Math.random() * 3 | 0]; if (b) return [b.x, b.y];
    }
    const near_ = Math.random() < [0.05, 0.12, 0.35, 0.8, 1][T.step] ? left.filter((o) => o !== c && safe(o, 1)).sort((a, b) => dist(c, a) - dist(c, b))[0] : null;
    if (near_ && !c.bare) return [near_.x, near_.y];              // 相手をさがしに行く
    for (let k = 0; k < 30; k++) { const x = clamp(c.x + rand(-550, 550), 60, W - 60), y = clamp(c.y + rand(-550, 550), 60, H - 60); if (safe({ x, y }) && clear(x, y)) return [x, y]; }
    return [to.x, to.y];
  };
  s.risky = (c) => Math.hypot(c.x - T.x, c.y - T.y) > T.r - 30;
  s.view = () => T && s.on ? { z: [T.x, T.y, T.r, T.to.x, T.to.y, T.to.r].map(Math.round), t: Math.ceil(Math.min(T.t, 999)), m: T.moving ? 1 : 0, last: T.step === RINGS.length - 1 ? 1 : 0, n: alive().length, bags: Object.fromEntries(slots.map((c, i) => [i, c]).filter(([, c]) => human(c) && c.bag.length).map(([i, c]) => [i, [c.hand, ...c.bag.map((q) => [q.w, q.kit])]])), open: T.open, items: T.items.map((o) => [o.id, Math.round(o.x), Math.round(o.y), Math.round(o.z), o.w, o.kit]) } : null;
  return s;
};
