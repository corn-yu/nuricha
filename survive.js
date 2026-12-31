// サバイバル：広い島にバラバラにおりて、武器をさがし、最後の1人をめざす。game.js が使う
// 宝箱（Stage.current.chests）にさわると、武器とサブ武器が出る。たおされた人は、持っていた武器を落とす
// もやもや（安全な円の外）にいると、HPがへっていく。円は少しずつ小さくなる
// [待つ秒, ちぢむ秒, ちぢんだあとの半径（はじめを1とする）, 円の外で1秒にへるHP]
const RINGS = [[50, 40, 0.62, 5], [35, 35, 0.36, 8], [28, 28, 0.18, 12], [22, 22, 0.07, 18], [15, 20, 0, 30]];
const REACH = 38, OPEN = 40, CURE = 40;                          // 武器を拾える・宝箱があく・宝箱でもどるHP

module.exports = ({ W, H, DT, Stage, slots, rand, clamp, ground, blocked, inPond, support, fx, loot, kill, human }) => {
  const s = { on: false }; let T = null, id = 1;
  const alive = () => slots.filter((c) => c.dead <= 0), dist = (c, o) => Math.hypot(c.x - o.x, c.y - o.y), R0 = Math.hypot(W, H) / 2;
  const clear = (x, y, r = 30) => !Stage.outside(x, y, r) && !blocked(x, y, ground(x, y), r) && !inPond(x, y);
  s.begin = () => {
    const spots = [...Stage.current.spawns]; for (let i = spots.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [spots[i], spots[j]] = [spots[j], spots[i]]; }
    Object.assign(s, { on: true }); T = { x: W / 2, y: H / 2, r: R0, step: 0, t: RINGS[0][0], moving: false, from: null, to: null, items: [], open: [], boxes: Stage.current.chests.map(([x, y]) => ({ x, y, z: support(x, y, 999) })), out: 0, people: slots.some(human) };
    next();
    slots.forEach((c, i) => { const [x, y] = spots[i % spots.length]; Object.assign(c, { x: x + (i >= spots.length ? 40 : 0), y, aim: Math.atan2(H / 2 - y, W / 2 - x), bare: true, weapon: 0, kit: 0, safe: 4, fresh: false, back: 0, place: 0, out: false, run: 0 }); c.z = ground(c.x, c.y); });
  };
  s.stop = () => { s.on = false; T = null; for (const c of slots) c.bare = c.out = false; };
  // つぎの円は、今の円の中のどこかになる
  function next() { const k = R0 * RINGS[T.step][2], a = rand(0, 7), q = Math.sqrt(Math.random()) * Math.max(0, T.r - k) * (T.step ? 1 : 0.35); T.to = { x: clamp(T.x + Math.cos(a) * q, 200, W - 200), y: clamp(T.y + Math.sin(a) * q, 200, H - 200), r: k }; }
  function ring() {
    T.t -= DT * (T.people && !alive().some(human) ? 3 : 1);      // 人がみんなやられたら、早送りにして、見ている人を待たせない
    if (T.moving) { const k = clamp(1 - T.t / RINGS[T.step][1], 0, 1); for (const n of ["x", "y", "r"]) T[n] = T.from[n] + (T.to[n] - T.from[n]) * k; }
    if (T.t > 0) return;
    if (!T.moving) { T.moving = true; T.t = RINGS[T.step][1]; T.from = { x: T.x, y: T.y, r: T.r }; fx(["ring", 1]); }
    else { T.moving = false; if (T.step < RINGS.length - 1) { T.step++; T.t = RINGS[T.step][0]; next(); fx(["ring", 0]); } else T.t = 1e9; }
  }
  const put = (x, y, w, kit) => { T.items.push({ id: id++, x, y, z: support(x, y, 999), w, kit }); if (T.items.length > 90) T.items.shift(); };
  function toss(c, w, kit) {                                    // 足もとの近くへ落とす
    for (let k = 0; k < 14; k++) { const a = rand(0, 7), r = rand(30, 60), x = c.x + Math.cos(a) * r, y = c.y + Math.sin(a) * r; if (clear(x, y, 16) && Math.abs(ground(x, y) - ground(c.x, c.y)) < 30) return put(x, y, w, kit); }
    put(clamp(c.x, 40, W - 40), clamp(c.y, 40, H - 40), w, kit);
  }
  function take(c, o) { T.items = T.items.filter((q) => q !== o); if (!c.bare) put(o.x, o.y, c.weapon, c.kit); Object.assign(c, { bare: false, weapon: o.w, kit: o.kit, held: false, charge: 0, cool: 0.25, tea: Math.max(c.tea, 60) }); fx(["arm", slots.indexOf(c), o.w, o.kit]); }
  const nearest = (c) => { let best = null, top = REACH; for (const o of T.items) if (Math.abs(o.z - c.z) < 50) { const d = dist(c, o); if (d < top) { top = d; best = o; } } return best; };
  s.swap = (c) => { if (!s.on || c.dead > 0) return; const o = nearest(c); if (o) take(c, o); };
  s.tick = () => {
    ring();
    for (const c of slots) {
      if (c.dead > 0) continue;
      T.boxes.forEach((b, i) => { if (T.open.includes(i) || Math.abs(b.z - c.z) > 45 || dist(c, b) > OPEN) return; T.open.push(i); c.hp = Math.min(100 * c.b.hp, c.hp + CURE); const [w, kit] = loot(c); fx(["chest", Math.round(b.x), Math.round(b.y), slots.indexOf(c)]); if (c.bare) { put(b.x, b.y, w, kit); take(c, T.items.at(-1)); } else toss(c, w, kit); });
      if (c.bare) { const o = nearest(c); if (o) take(c, o); }
      c.out = Math.hypot(c.x - T.x, c.y - T.y) > T.r;
      if (c.out && c.safe <= 0) { c.hp -= RINGS[T.step][3] * DT; if (c.hp <= 0) kill(c); }
    }
    const left = alive(); if (left.length <= 1) return true;
    if (T.people && !slots.some(human)) { if ((T.out += DT) > 6) return true; } else T.out = 0;   // 見ている人もいなくなったら、終わる
    return false;
  };
  s.down = (c) => { if (!s.on) return; c.place = alive().length + 1; if (!c.bare) toss(c, c.weapon, c.kit); c.bare = true; };
  // 順位。生きている人は1位（人がいなくなって終わった時は、たおした数の多い順）。[枠, 順位, たおした数, 名前]
  s.result = (nameOf) => {
    const left = alive().sort((a, b) => b.did.ko - a.did.ko || b.hp - a.hp); left.forEach((c, i) => { c.place = i + 1; });
    return [...slots].sort((a, b) => a.place - b.place || b.did.ko - a.did.ko).map((c) => [slots.indexOf(c), c.place, c.did.ko, nameOf(c)]);
  };
  // CPU の行き先。[x, y]
  s.errand = (c) => {
    const to = T.moving || T.t < 18 ? T.to : T, safe = (o, k = 0.92) => Math.hypot(o.x - to.x, o.y - to.y) < Math.max(40, to.r * k);
    if (c.bare) {                                               // まず武器。安全な所の、近い宝箱か落ちている武器
      let best = null, top = Infinity;
      T.boxes.forEach((b, i) => { if (T.open.includes(i) || !safe(b, 1)) return; const d = dist(c, b) * (1 + (slots.indexOf(c) * 7 + i * 13) % 10 * 0.06); if (d < top) { top = d; best = b; } });
      for (const o of T.items) if (safe(o, 1) && dist(c, o) < top) { top = dist(c, o); best = o; }
      if (best) return [best.x, best.y];
    }
    if (!safe(c)) { for (let k = 0; k < 20; k++) { const a = Math.atan2(c.y - to.y, c.x - to.x) + rand(-0.7, 0.7), r = to.r * rand(0.2, 0.8), x = to.x + Math.cos(a) * r, y = to.y + Math.sin(a) * r; if (clear(x, y)) return [x, y]; } }
    const left = alive();
    if (T.step < 2 && Math.random() < 0.6) {                    // はじめのうちは、近くの建物をまわって、宝箱をさがす
      const b = T.boxes.filter((b, i) => !T.open.includes(i) && safe(b) && dist(c, b) < 1000).sort((a, b) => dist(c, a) - dist(c, b))[Math.random() * 3 | 0]; if (b) return [b.x, b.y];
    }
    const near_ = Math.random() < [0.05, 0.12, 0.35, 0.8, 1][T.step] ? left.filter((o) => o !== c && safe(o, 1)).sort((a, b) => dist(c, a) - dist(c, b))[0] : null;
    if (near_ && !c.bare) return [near_.x, near_.y];              // 相手をさがしに行く
    for (let k = 0; k < 30; k++) { const x = clamp(c.x + rand(-550, 550), 60, W - 60), y = clamp(c.y + rand(-550, 550), 60, H - 60); if (safe({ x, y }) && clear(x, y)) return [x, y]; }
    return [to.x, to.y];
  };
  s.risky = (c) => Math.hypot(c.x - T.x, c.y - T.y) > T.r - 30;
  s.view = () => T && s.on ? { z: [T.x, T.y, T.r, T.to.x, T.to.y, T.to.r].map(Math.round), t: Math.ceil(Math.min(T.t, 999)), m: T.moving ? 1 : 0, last: T.step === RINGS.length - 1 ? 1 : 0, n: alive().length, open: T.open, items: T.items.map((o) => [o.id, Math.round(o.x), Math.round(o.y), Math.round(o.z), o.w, o.kit]) } : null;
  return s;
};
