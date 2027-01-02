// サバイバル：空からとびおりて、武器とアイテムをさがし、最後の1人をめざす。game.js が使う
// 全員が飛行船で島を横切り、好きなところで飛びおりる。宝箱にさわると、武器とアイテムが出る。たおされた人は、持ち物を全部落とす
// たおれたら、1回だけ「おばけ」になり、時間内に だいふくを集めると空からもどれる（はじめのうちだけ）。2人組では、なかまが助け起こせる
// もやもや（安全な円の外）にいると、HPがへっていく。円は少しずつ小さくなる
// [待つ秒, ちぢむ秒, ちぢんだあとの半径（1＝島ぜんぶ）, 円の外で1秒にへるHP]。秒は、島のはしから真ん中まで走る時間を1とする（広い島ほど、ゆっくり）
const PACE = [[0.42, 0.45, 0.351, 1], [0.24, 0.3, 0.15, 2], [0.18, 0.2, 0.065, 5], [0.12, 0.15, 0.022, 10], [0.08, 0.1, 0, 25]];   // 1つ目の円の中の陸が、島ぜんぶの陸の1/3の広さ
const BAG = 5, POUCH = 12;                                     // 持てる武器の数・「いろいろ入れ」のわくの数（武器は入らない）
const REACH = 38, GRAB = 80, OPEN = 40, CURE = 25;                          // CPUが物を拾う・人がキーで拾える・宝箱があく・宝箱でもどるHP
const KNOCK = { time: 40, help: 4, reach: 58, hp: 0.4 };           // ダウン：たえられる秒・助けるのにかかる秒・とどく距離・起きたときのHP（1＝満タン）
const GHOST = { time: 30, need: 3, speed: 340, cpu: 0.3, until: 2 };  // おばけ：秒・集める数・速さ・CPUがもどる割合・円が何回ちぢむまでか
const GRAVE = { time: 150, seen: 20 };                          // たおれた所の印：消えるまでの秒・なかまが行ったあと消えるまでの秒
const GIFT = { high: 2600, fall: 20 };                          // 空からの箱：出てくる高さ・落ちるまでの秒
const TOPBOX = { wait: 40, until: 2 };                          // 最強の宝箱：地図に出てから、あくまでの秒・円が何回ちぢむまで出るか
const SPOIL = { hp: 60, armor: 0.5, best: 0.3 };                // 敵をたおしたとき：もどるHP・もどるアーマー（1＝満タン）・落ちる物が最強クラスになる割合（ほかは Lv3）
const SKY = 5200;                                              // 飛行船の高さ
const LEVELS = [0.5, 0.8, 0.95, 1];                            // アイテムが Lv1・2・3・最強になる割合（足していった数）

module.exports = ({ turf, W, H, DT, Stage, slots, rand, clamp, ground, blocked, inPond, support, fx, loot, kill, human, free, paint, damage }) => {
  const { EXTRAS, USES } = Stage, s = { on: false, duo: 0 }; let T = null, id = 1;
  const alive = () => slots.filter((c) => c.dead <= 0), dist = (c, o) => Math.hypot(c.x - o.x, c.y - o.y), R0 = Math.hypot(W, H) / 2, RINGS = PACE.map(([a, b, ...more]) => [Math.round(a * R0 / 185), Math.round(b * R0 / 185), ...more]), who = (c) => slots.indexOf(c);
  const matesOf = (c) => { if (!(s.duo > 1)) return []; const n = who(c), g = n - n % s.duo; return slots.slice(g, g + s.duo).filter((o) => o !== c); }, up_ = (c) => c.dead <= 0 && !c.knock, near1 = (c, list) => list.reduce((a, o) => !a || dist(c, o) < dist(c, a) ? o : a, null), teams = () => new Set(alive().map((c) => c.team)).size;   // 組（2人か3人）は、となりあった枠。あまった枠は、小さい組になる
  s.mates = matesOf; s.up = up_;
  // 宝箱：番号は、区画の番号 × 8 ＋ 何こ目か。近くの区画の分だけ調べる
  const P = Stage.PLOT || 832, NX = Math.round(W / P), NY = Math.round(H / P), plotAt = (i, j) => i < 0 || j < 0 || i >= NX || j >= NY ? null : Stage.plotNo(j * NX + i);
  const boxesNear = (x, y, far) => { const out = []; for (let j = Math.floor((y - far) / P); j <= Math.floor((y + far) / P); j++) for (let i = Math.floor((x - far) / P); i <= Math.floor((x + far) / P); i++) { const b = plotAt(i, j)?.[4]; if (b) b.chests.forEach((q, n) => { const no = b.chests.from + n; if (!T.got.has(no) && !(q[3] !== undefined && !Stage.dry?.has(q[3])) && Math.hypot(q[0] - x, q[1] - y) <= far) out.push({ x: q[0], y: q[1], z: q[2] ?? ground(q[0], q[1]), no, n, house: b.house && n <= b.house.floors ? b.house : null }); }); } return out; };
  const clear = (x, y, r = 30) => !Stage.outside(x, y, r) && !blocked(x, y, ground(x, y), r) && !inPond(x, y);

  s.begin = () => {
    // はじめは島ぜんぶを使える。1つ目の円は島の1/3の広さで、目立つ場所のどれかが、かならず中に入る。場所は毎回ちがい、はじめから地図に出る
    const R = Math.max(W, H) / 2 * 1.02, r1 = R0 * RINGS[0][2], marks = Stage.current.areas.filter((q) => q.mark).map((q) => q.mark); let to = { x: W / 2, y: H / 2, r: r1 };
    for (let k = 0; k < 200 && marks.length; k++) { const q = marks[Math.random() * marks.length | 0], t = rand(0, 7), d = rand(0, 0.45) * r1, x = q.x + Math.cos(t) * d, y = q.y + Math.sin(t) * d; if (Stage.shore(x, y) > r1 * (k < 120 ? 0.8 : 0.4)) { to = { x, y, r: r1 }; break; } }
    // 飛行船の道：島の真ん中あたりを通って、海岸から海岸まで
    const a = rand(0, Math.PI * 2), off = rand(-0.22, 0.22) * Math.min(W, H) / 2, mx = W / 2 - Math.sin(a) * off, my = H / 2 + Math.cos(a) * off, reach = (d) => { let k = 0; while (k < W && Stage.shore(mx + Math.cos(a) * d * (k + 200), my + Math.sin(a) * d * (k + 200)) > 900) k += 200; return k; }, back = reach(-1), fore = reach(1);
    const ship = { x0: mx - Math.cos(a) * back, y0: my - Math.sin(a) * back, x1: mx + Math.cos(a) * fore, y1: my + Math.sin(a) * fore, k: 0, time: 24 + slots.length * 0.3, a };
    Object.assign(s, { on: true }); T = { x: W / 2, y: H / 2, r: R, graves: [], topped: -1, step: 0, t: RINGS[0][0], moving: false, from: null, to, items: [], fresh: new Map(), spots: new Map(), gone: [], opened: [], out: 0, people: slots.some(human), boss: new Map(), got: new Set(), ship, drops: [], fell: 0 };
    for (const c of slots) Object.assign(c, { x: ship.x0, y: ship.y0, z: SKY, vx: 0, vy: 0, vz: 0, sky: 1, ready: false, plan: null, path: null, upTo: null, onFloor: false, aim: a, b0: { ...c.b }, bare: true, bag: [], hand: 0, weapon: 0, kit: 0, pouch: [], body: [null, null, null, null, null], using: null, safe: 9, fresh: false, back: 0, place: 0, out: false, run: 0, knock: null, ghost: null, gotBack: false, backT: 0, fell: 0, lift: 0, glide: false, liftT: 0, wantUp: null, alone: false, tail: null, side: 0 });
    for (const c of slots) tune(c); clock = 0; fun.begin(T); kit_.begin();
  };
  s.stop = () => { s.on = false; T = null; fun.stop(); kit_.stop(); for (const c of slots) { c.bare = c.out = false; c.bag = []; c.pouch = []; c.body = []; c.using = c.path = c.knock = c.ghost = null; c.sky = c.lift = 0; c.glide = false; } };

  // ---- 空
  const shipAt = (k = T.ship.k) => [T.ship.x0 + (T.ship.x1 - T.ship.x0) * k, T.ship.y0 + (T.ship.y1 - T.ship.y0) * k];
  // ---- おたのしみ（合図・呼びもどし・賞金首・ぬし・車）は surprise.js
  let clock = 0; const fun = require("./surprise.js")({ lure: () => lure(), W, H, DT, Stage, slots, rand, clamp, ground, blocked, inPond, support, kill, human, paint, damage, EXTRAS, s, fx, who, dist, mates: matesOf, up: up_, clear, toss: (c, o) => toss(c, o), prize: (up) => prize(up), legend: (...a) => legend(...a), comeBack: (c) => comeBack(c), now: () => clock });
  // ---- 使える構造物（works.js）
  const kit_ = require("./works.js")({ Stage, W, H, DT, slots, rand, ground, blocked, inPond, support, paint, damage, EXTRAS, fx, who, dist, mates: matesOf, up: up_, human, toss: (c, o) => toss(c, o), loot, boxesNear, top: (c) => top(c), zone: () => T.to, now: () => clock });
  s.haul = kit_.sit; s.deck = (c, base) => s.on ? kit_.deck(c, base) : base;
  // 巨大ゲレンデでは、坂をくだるとぐんと速い
  s.rush = (c, slope) => s.on && slope < -0.2 && Stage.workAt(c.x, c.y)?.kind === "lift" ? 1.75 : 1;
  s.crowd = () => fun.crowd; s.strike = fun.strike; s.sit = fun.sit; s.seatNo = fun.seatNo; s.marks = () => fun.marks; s.notes = () => { const q = fun.notes; if (q?.length) fun.notes = []; const w = kit_.notes.splice(0); return [...(q || []), ...w]; }; const bump = (c, k) => { if (c?.did) c.did[k] = (c.did[k] || 0) + 1; };   // お題と記録のために数える
 
  // ---- ジャンプマスター：組の1人が飛びおりる所を決めて、まだ船にいるなかまは、いっしょに飛ぶ
  const aboard = (c) => matesOf(c).filter((o) => o.sky === 1 && o.dead <= 0 && !o.alone);
  const bossOf = (c) => {
    let b = T.boss.get(c.team); if (b && b.sky === 1 && !b.alone && b.dead <= 0) return b;
    const list = [c, ...aboard(c)].filter((o) => !o.alone), men = list.filter(human), pick = men.length ? men : list; b = pick[Math.random() * pick.length | 0] || null; if (b) T.boss.set(c.team, b); return b;   // 人がいれば、人の中からくじ引き
  };
  function leap(c) {
    const party = !c.alone && T.ship && bossOf(c) === c ? aboard(c) : [], a = T.ship?.a ?? c.aim;
    [c, ...party].forEach((o, n) => { Object.assign(o, { x: c.x, y: c.y, z: c.z, sky: 2, vx: Math.cos(a) * 700, vy: Math.sin(a) * 700, vz: -300, tail: n ? c : null, side: n === 1 ? -1 : n ? 1 : 0 }); if (!T.ship) o.safe = 3; fx(["leap", who(o)]); });
  }
  // なかまからの合図：give＝ゆずる（to＝枠の番号。なければ次の人）、take＝CPUから代わる、alone＝ひとりで飛ぶ（落ちている間なら、はなれる）
  function squad(c, m) {
    if (!T || !(s.duo > 1) || c.dead > 0) return;
    if (m.op === "alone") { if (c.sky === 2 && c.tail) { c.tail = null; fx(["part", who(c)]); } else if (c.sky === 1 && !c.alone && aboard(c).length) { c.alone = true; fx(["solo", who(c)]); } return; }
    if (c.sky !== 1 || c.alone || !T.ship) return; const b = bossOf(c), list = aboard(c);
    if (m.op === "take") { if (b !== c && !human(b)) { T.boss.set(c.team, c); c.ready = false; fx(["boss", who(c), who(b)]); } return; }
    if (b !== c || !list.length) return; const men = list.filter(human), after = (l) => l.find((o) => who(o) > who(c)) || l[0], to = Number.isInteger(m.to) ? list.find((o) => who(o) === m.to) : after(men.length ? men : list); if (!to) return;
    T.boss.set(c.team, to); to.ready = false; if (!human(to)) { to.plan = choosePlan(to); to.plan.k = Math.max(to.plan.k, Math.min(0.97, T.ship.k + 4 / T.ship.time)); }   // すぐには飛ばない（まちがえてゆずっても、代われる）
    fx(["boss", who(to), who(c)]);
  }
  // CPU がおりる所をえらぶ：道から届く所の、宝箱のそば
  function choosePlan(c) {
    const { x0, y0, x1, y1, a } = T.ship, long = Math.hypot(x1 - x0, y1 - y0); let best = null, top = -Infinity;
    for (let n = 0; n < 14; n++) {
      const k = rand(clamp(T.ship.k + 0.03, 0.04, 0.95), 0.96), side = rand(-1, 1) * 7000, x = x0 + (x1 - x0) * k - Math.sin(a) * side, y = y0 + (y1 - y0) * k + Math.cos(a) * side; if (Stage.shore(x, y) < 900) continue;
      const list = boxesNear(x, y, 1100); if (!list.length) continue; const b = list[Math.random() * list.length | 0], crowd = slots.filter((o) => o !== c && o.plan && Math.hypot(o.plan.x - b.x, o.plan.y - b.y) < 1500).length, v = Math.min(5, list.length) - crowd * 1.6 + rand(0, 3) - Math.max(0, Math.hypot(b.x - T.to.x, b.y - T.to.y) - T.to.r) / R0 * 12;   // 遠いほど、えらばれにくい
      if (v > top) { top = v; best = { x: b.house ? b.house.x + 150 + rand(-60, 60) : b.x + rand(-30, 30), y: b.house ? b.house.y + 345 : b.y + 24, k: clamp(k - (Math.abs(side) * 0.6 + 2500) / long, 0.03, 0.97) }; }
    }
    return best || { x: null, k: rand(clamp(T.ship.k, 0.05, 0.94), 0.95) };
  }
  s.fly = (c, input) => {
    if (!T) return; if (!c.glide) c.safe = Math.max(c.safe, 1.5); let dx = 0, dy = 0, dive = 0, go = false;
    if (input) { c.aim = input.aim; c.pitch = input.pitch; const l = Math.max(1, Math.hypot(input.dx, input.dy)); dx = input.dx / l; dy = input.dy / l; dive = clamp((-(input.tilt || 0) - 0.45) / 0.75, 0, 1); if (!input.jump) c.ready = true; go = input.jump && c.ready; }
    else {
      if (c.sky === 1 && T.ship && !c.alone && bossOf(c) !== c) return ride(c, false);   // なかまのジャンプマスターを待つ
      const q = c.tail ? { x: null, k: 0 } : c.plan ||= T.ship ? choosePlan(c) : { x: null, k: 0 }; go = T.ship ? T.ship.k >= q.k : true;
      if (q.x !== null) { const d = Math.hypot(q.x - c.x, q.y - c.y); if (d > 20) { dx = (q.x - c.x) / d; dy = (q.y - c.y) / d; c.aim = Math.atan2(dy, dx); } if (d < 400) { dx *= d / 400; dy *= d / 400; } dive = clamp(1.25 - d / Math.max(200, c.z - ground(c.x, c.y)), 0, 1); }
    }
    if (c.sky === 1) return ride(c, go);
    if (c.tail) {                                                // ジャンプマスターのとなりを、いっしょに落ちる。地面が近づいたら、じゆうに動ける
      const t = c.tail; if (t.sky !== 2 || t.dead > 0 || c.z - support(c.x, c.y, c.z) < 240) { c.tail = null; c.plan = { x: c.x, y: c.y, k: 0 }; }
      else {
        const sp = Math.hypot(t.vx, t.vy), a = sp > 60 ? Math.atan2(t.vy, t.vx) : t.aim, tx = t.x - Math.cos(a) * 60 - Math.sin(a) * 85 * c.side, ty = t.y - Math.sin(a) * 60 + Math.cos(a) * 85 * c.side; if (!input) c.aim = a;
        c.vx = t.vx + clamp((tx - c.x) * 2.5, -500, 500); c.vy = t.vy + clamp((ty - c.y) * 2.5, -500, 500); c.vz = t.vz + clamp((t.z - c.z) * 2.5, -400, 400); return glideOn(c);
      }
    }
    if (c.shot) {                                                // 大砲でとんでいるところ。上がりきったら、じゆうに飛べる
      const q = c.shot; q.vz -= 1000 * DT; c.vx = q.vx; c.vy = q.vy; c.vz = q.vz; glideOn(c); if (q.vz < 0 || !c.sky || (!c.vx && !c.vy)) { c.shot = null; c.lift = 0; } return;
    }
    if (c.lift) {                                                // 風にのって、上がっているところ
      c.vz += (900 - c.vz) * 0.25; c.z += c.vz * DT; c.safe = Math.max(c.safe, 0); if (c.z >= c.lift) { c.lift = 0; c.vx = Math.cos(c.aim) * 260; c.vy = Math.sin(c.aim) * 260; } return;
    }
    const low = c.z - support(c.x, c.y, c.z), far = Math.min(1500 - 950 * dive, 200 + low * 1.9), down = -Math.min(560 + 900 * dive, 250 + low * 1.3);   // 地面が近づくと、ふわっとブレーキ
    c.vx += (dx * far - c.vx) * 0.1; c.vy += (dy * far - c.vy) * 0.1; c.vz += (down - c.vz) * 0.14;
    glideOn(c);
  };
  function ride(c, go) {                                         // 飛行船に乗っている
    if (T.ship) [c.x, c.y] = shipAt(); c.z = SKY; const end = !T.ship || T.ship.k >= 1, b = T.ship && !c.alone && bossOf(c);
    if (end && b && b !== c) { [b.x, b.y, b.z] = [c.x, c.y, c.z]; return leap(b); }   // 船がぬけるときも、いっしょに
    if (end || (T.ship.k > 0.015 && (c.alone || (go && b === c)))) leap(c);
  }
  function glideOn(c) {
    const hit = (x, y) => Stage.outside(x, y, 60) || blocked(x, y, c.z, 13);
    if (blocked(c.x, c.y, c.z, 13)) free(c);
    if (!hit(c.x + c.vx * DT, c.y)) c.x += c.vx * DT; else c.vx = 0; if (!hit(c.x, c.y + c.vy * DT)) c.y += c.vy * DT; else c.vy = 0;
    const base = support(c.x, c.y, c.z); c.z += c.vz * DT;
    if (c.z <= base) { Object.assign(c, { z: base, vx: 0, vy: 0, vz: 0, sky: 0, tail: null, onFloor: true, safe: c.glide ? 0 : 2, glide: false, liftT: 1.2, wantUp: null, jump: false, goal: null, think: 0 }); if (Math.abs(base - ground(c.x, c.y)) < 6) paint(c.x, c.y, 48, c.team, c); fx(["land", Math.round(c.x), Math.round(c.y), Math.round(base), who(c)]); }
  }

  // ---- 円。つぎの円は、今の円の中のどこかになる
  function next(n = 0) { const k = R0 * RINGS[T.step][2], a = rand(0, 7), q = Math.sqrt(Math.random()) * Math.max(0, T.r - k); T.to = { x: clamp(T.x + Math.cos(a) * q, 200, W - 200), y: clamp(T.y + Math.sin(a) * q, 200, H - 200), r: k }; if (n < 40 && Stage.shore(T.to.x, T.to.y) < 700) next(n + 1); }   // 円の真ん中が、海にならないように
  function ring() {
    if (!T.moving && T.step <= TOPBOX.until && T.topped < T.step && T.t < RINGS[T.step][0] * 0.6) { T.topped = T.step; topbox(); }
    T.t -= DT * (T.people && !alive().some(human) && !slots.some((c) => c.ghost) ? 5 : 1);      // 人がみんなやられたら、早送りにして、見ている人を待たせない
    if (T.moving) { const k = clamp(1 - T.t / RINGS[T.step][1], 0, 1); for (const n of ["x", "y", "r"]) T[n] = T.from[n] + (T.to[n] - T.from[n]) * k; }
    if (T.t > 0) return;
    if (!T.moving) { T.moving = true; T.t = RINGS[T.step][1]; T.from = { x: T.x, y: T.y, r: T.r }; fx(["ring", 1]); gift(); fun.arrive(); }
    else { T.moving = false; if (T.step < RINGS.length - 1) { T.step++; T.t = RINGS[T.step][0]; next(); fx(["ring", 0]); } else T.t = 1e9; }
  }

  // ---- なわばりの力：Lvの高い組ほど、島のイベント（空からの箱・最強の宝箱・ぬし）を近くへ呼びやすい。場所は、かならず次の円の中
  function lure() {
    const on = [...new Set(alive().filter((c) => !c.sky && !c.knock).map((c) => c.team))].map((t) => [t, turf(t) * Stage.TURF.call]).filter((q) => q[1] > 0), sum = on.reduce((a, q) => a + q[1], 0); let q = Math.random() * Math.max(1, sum / Stage.TURF.most);
    const won = on.find((o) => (q -= o[1]) < 0); if (!won) return null; const men = alive().filter((c) => c.team === won[0] && !c.sky && !c.knock), m = men[Math.random() * men.length | 0];
    return { team: won[0], at() { const a = rand(0, 7), d = rand(...Stage.TURF.near), x = m.x + Math.cos(a) * d, y = m.y + Math.sin(a) * d, far = Math.hypot(x - T.to.x, y - T.to.y), k = Math.min(1, T.to.r * 0.85 / far); return [Math.round(T.to.x + (x - T.to.x) * k), Math.round(T.to.y + (y - T.to.y) * k)]; } };
  }
  // ---- 空からの箱：円がちぢみはじめるたびに、次の円の中へ落ちてくる（人が多い島では2つ）。中身は、とてもいい物
  function gift() {
    if (T.step > 2) return; for (let n = slots.length >= 30 ? 2 : 1; n > 0; n--) for (let k = 0, host = lure(); k < 90; k++) {
      if (k === 30) host = null; const a = rand(0, 7), r = T.to.r * 0.75 * Math.sqrt(Math.random()), [x, y] = host ? host.at() : [Math.round(T.to.x + Math.cos(a) * r), Math.round(T.to.y + Math.sin(a) * r)]; if (Stage.shore(x, y) < 300 || !clear(x, y, 70) || Stage.indoors(x, y)) continue;
      T.drops.push({ id: id++, x, y, z: ground(x, y) + GIFT.high, to: ground(x, y), open: 0 }); fx(["gift", x, y]); if (host) fx(["lured", host.team, 0]); break;
    }
  }
  // 最強の宝箱：大きな場所（円の中になければ、円の中のどこか）に出て、みんなの地図にうつる。少したつと、だれでもあけられる
  function topbox() {
    const marks = Stage.current.areas.filter((q) => q.mark && Math.hypot(q.mark.x - T.to.x, q.mark.y - T.to.y) < T.to.r * 0.85).map((q) => q.mark), m = marks[Math.random() * marks.length | 0];
    let host = lure(); for (let k = host ? -30 : 0; k < 120; k++) {
      if (k >= 0) host = null; const near = m && k < 70, a = rand(0, 7), r = near ? k * 7 : T.to.r * 0.5 * Math.sqrt(Math.random()), [x, y] = host ? host.at() : [Math.round((near ? m.x : T.to.x) + Math.cos(a) * r), Math.round((near ? m.y : T.to.y) + Math.sin(a) * r)];
      if (Stage.shore(x, y) < 300 || !clear(x, y, 50) || Stage.indoors(x, y)) continue; const z = ground(x, y); T.drops.push({ id: id++, x, y, z, to: z, open: 0, top: true, wait: TOPBOX.wait }); fx(["topbox", x, y, Math.round(z), TOPBOX.wait]); if (host) fx(["lured", host.team, 1]); return;
    }
  }
  // 伝説の武器：chance の割合で、足もとに1つ出る。みんなに知らせる
  function legend(at, chance, kit = 0) {
    if (Math.random() >= chance) return; const w = Stage.LEGENDS[Math.random() * Stage.LEGENDS.length | 0]; toss(at, { w, kit: Stage.ARMS[w].nosub ? 0 : kit, at: [] }); fx(["legend", Math.round(at.x), Math.round(at.y), w, Math.round(at.z)]);
  }
  // 敵をたおしたごほうび：HPとアーマーがもどり、たおした所に強いアイテムが落ちる
  function spoils(c, by) {
    toss(c, { w: 100 + (Math.random() * 10 | 0) * 4 + (Math.random() < SPOIL.best ? 3 : 2), n: 1 }); if (!(by.hp > 0) || by.dead > 0 || by.knock) return;
    by.hp = Math.min(Math.max(by.hp, top(by)), by.hp + SPOIL.hp); const a = armor(by); if (a) { const full = EXTRAS[10].armor[a.k % 4]; a.hp = Math.min(full, a.hp + full * SPOIL.armor); } fx(["spoil", who(by), a ? 1 : 0]);
  }
  function gifts() {
    for (const o of T.drops) {
      if (o.top && o.wait > 0) { if ((o.wait -= DT) <= 0) fx(["topready", o.x, o.y, Math.round(o.z)]); continue; }
      if (o.open) { o.open += DT; continue; } if (o.z > o.to) { o.z = Math.max(o.to, o.z - GIFT.high / GIFT.fall * DT); if (o.z === o.to) fx(["giftland", o.x, o.y, Math.round(o.z)]); continue; }
      const c = slots.find((q) => up_(q) && !q.sky && Math.abs(q.z - o.z) < 50 && dist(q, o) < 52); if (!c) continue;
      o.open = DT; bump(c, "gift"); fx([o.top ? "topopen" : "giftopen", o.x, o.y, who(c), Math.round(o.z)]); const at = { x: o.x, y: o.y, z: o.z }, any = [Math.random() * 6 | 0, 6 + (Math.random() * 4 | 0)]; legend(at, Stage.LEGEND.prize, loot(c)[1]);
      if (o.top) { const n = Math.random() * 6 | 0, [w, kit] = loot(c); for (const q of [{ w, kit, at: [] }, { w: 100 + n * 4 + 3, n: 1 }, { w: 100 + (n + 1 + (Math.random() * 5 | 0)) % 6 * 4 + 3, n: 1 }, { w: 100 + any[1] * 4 + 3, n: 1 }, { w: 143, n: 1, hp: EXTRAS[10].armor[3] }, { w: 151, n: 2 }]) toss(at, q); continue; }   // 武器・最強3つ・最強アーマー・医療キット2こ
      const [w, kit] = loot(c); for (const q of [{ w, kit, at: [] }, { w: 100 + any[Math.random() * 2 | 0] * 4 + 3, n: 1 }, { w: 100 + any[0] * 4 + 2, n: 1 }, { w: 100 + any[1] * 4 + 2, n: 1 }, { w: 142, n: 1, hp: EXTRAS[10].armor[2] }, { w: 151, n: 1 }]) toss(at, q);   // 武器・最強1つ・Lv3 2つ・Lv3アーマー・医療キット
    }
    T.drops = T.drops.filter((o) => o.open < 4);
  }

  // ---- 落ちている物。w が 100 からは、武器ではないアイテム（100＋番号）。n＝こ数、at＝武器についている物、hp＝アーマーののこり
  // 画面には、変わった分だけを送る（news）。とちゅうから入った人には、全部を送る（all）
  const spotOf = (x, y) => Math.floor(y / 128) * 4096 + Math.floor(x / 128);   // 落ちている物を、128四方のますに分けておく（拾うとき、近くだけ見ればよい）
  function put(x, y, z, o) { const q = { id: id++, x, y, z: support(x, y, z + 6), ...o }; T.items.push(q); if (o.w < 100 && Stage.ARMS[o.w].legend) (T.rare ||= []).push(q); T.fresh.set(q.id, q); const k = spotOf(x, y); T.spots.has(k) ? T.spots.get(k).push(q) : T.spots.set(k, [q]); }
  function gone(o) { const i = T.items.indexOf(o); if (i < 0) return; T.items.splice(i, 1); if (T.rare?.includes(o)) T.rare.splice(T.rare.indexOf(o), 1); const k = spotOf(o.x, o.y), l = T.spots.get(k); l.splice(l.indexOf(o), 1); if (!l.length) T.spots.delete(k); T.fresh.delete(o.id); T.gone.push(o.id); }
  const row = (o) => [o.id, Math.round(o.x), Math.round(o.y), Math.round(o.z), o.w, o.w < 100 ? o.kit : o.n || 1];
  s.news = () => { if (!s.on || !(T.fresh.size || T.gone.length || T.opened.length)) return null; const m = { items: [...T.fresh.values()].map(row), gone: T.gone, open: T.opened }; T.fresh = new Map(); T.gone = []; T.opened = []; return m; };
  s.all = () => s.on ? { all: 1, items: T.items.map(row), gone: [], open: [...T.got] } : null;
  function toss(c, o) {                                         // 足もとの近くへ落とす
    for (let k = 0; k < 16; k++) { const a = rand(0, 7), r = rand(44, 74), x = c.x + Math.cos(a) * r, y = c.y + Math.sin(a) * r, z = support(x, y, c.z + 6); if (!Stage.outside(x, y, 16) && !inPond(x, y) && !blocked(x, y, z, 14) && Math.abs(z - support(c.x, c.y, c.z + 6)) < 30) return put(x, y, c.z, o); }
    put(clamp(c.x, 40, W - 40), clamp(c.y, 40, H - 40), c.z, o);
  }
  // アイテムのくじ：武器につける物・体につける物・アーマー・使うアイテム
  const level = (up) => { const r = Math.min(0.999, Math.random() + up); return LEVELS.findIndex((q) => r < q); };
  function prize(up = 0) {
    const r = Math.random(); if (r < 0.36) return { w: 100 + (Math.random() * 6 | 0) * 4 + level(up), n: 1 }; if (r < 0.56) return { w: 100 + (6 + (Math.random() * 4 | 0)) * 4 + level(up), n: 1 };
    if (r < 0.68) { const v = level(up); return { w: 140 + v, n: 1, hp: EXTRAS[10].armor[v] }; }
    let q = Math.random() * USES.reduce((a, u) => a + u.odds, 0), k = 0; while ((q -= USES[k].odds) > 0) k++; return { w: 150 + k, n: k ? 1 : 2 };
  }

  // ---- 武器スロット
  const gun = (c) => c.bag[c.hand], armor = (c) => c.body?.[4];
  // 武器と体についている物の効き目を合わせる
  function tune(c) {
    const was = c.b.hp, b = { ...(c.b0 || c.b) }; for (const q of [...(c.bare ? [] : gun(c)?.at || []), ...(c.body || []).filter(Boolean).map((o) => o.k)]) { const up = EXTRAS[q >> 2].lv[q % 4]; for (const k in up) b[k] = (b[k] ?? 1) * up[k]; }
    c.b = b; if (b.hp !== was) c.hp = Math.min(c.hp * b.hp / was, 400);
  }
  const hold = (c, n) => { c.hand = n; Object.assign(c, { bare: false, weapon: c.bag[n].w, kit: c.bag[n].kit, held: false, charge: 0, cool: 0.25 }); tune(c); };   // n 番目を、手に持つ
  const has = (c, w, kit) => c.bag.some((q) => q.w === w && q.kit === kit);
  function gain(c, w, kit, at = []) {                            // あきがあれば入る。いっぱいなら、今持っている武器と取りかえる
    if (c.bag.length < BAG) { c.bag.push({ w, kit, at }); if (c.bare) { hold(c, 0); c.tea = Math.max(c.tea, 60); } } else { const q = gun(c); toss(c, { ...q }); c.bag[c.hand] = { w, kit, at }; hold(c, c.hand); }
    fx(["arm", who(c), w, kit]); if (!human(c)) dress(c);
  }
  // ---- いろいろ入れ。中身は { k: 番号, n: こ数, hp }。武器は入らない
  function stow(c, o) {
    const k = o.w - 100, most = k >= 50 ? USES[k - 50].stack : 1; let n = o.n || 1;
    for (const q of c.pouch) if (most > 1 && q.k === k && q.n < most) { const m = Math.min(n, most - q.n); q.n += m; n -= m; }
    while (n > 0 && c.pouch.length < POUCH) { const m = Math.min(n, most); c.pouch.push({ k, n: m, ...(o.hp !== undefined ? { hp: o.hp } : {}) }); n -= m; }
    const got = (o.n || 1) - n; if (got) { fx(["item", who(c), k]); if (!human(c)) dress(c); } return n;
  }
  const room = (c, o) => c.pouch.length < POUCH || (o.w >= 150 && c.pouch.some((q) => q.k === o.w - 100 && q.n < USES[q.k - 50].stack));
  const same = (list, k) => list.findIndex((q) => q >> 2 === k >> 2);
  // バッグの操作（画面から）。on＝いろいろ入れの i 番目を、武器 n か体につける / off＝はずす / toss＝すてる / use＝使う / swap＝武器のならびかえ
  s.gear = (c, m) => {
    if (m.op === "give" || m.op === "take" || m.op === "alone") return squad(c, m);
    if (s.on && m.op === "ride" && !c.ride && (c.haul || !fun.carNear(c)) && c.dead <= 0 && kit_.press(c)) return;
    if (m.op === "watch") { if (s.on && c.dead > 0 && slots[m.to]) c.eye = m.to; return; }   // やられたあと、だれを見ているか
    const note = s.on && fun.gear(c, m); if (note) return note === true ? undefined : note; if (c.ride || c.haul) return;
    if (!s.on || c.dead > 0 || c.sky || c.knock) return; const whole = (v, top) => Number.isInteger(v) && v >= 0 && v < top, q = whole(m.i, c.pouch.length) ? c.pouch[m.i] : null; if (q && m.k !== undefined && q.k !== m.k) return;   // 見ている間に中身が変わっていたら、何もしない
    if (m.op === "on" && q) {
      if (q.k >= 50) return; if (q.k >= 24) { const n = (q.k >> 2) - 6, old = c.body[n]; c.body[n] = { k: q.k, hp: q.hp }; old ? c.pouch[m.i] = { k: old.k, n: 1, hp: old.hp } : c.pouch.splice(m.i, 1); }
      else { const g = whole(m.n, c.bag.length) ? c.bag[m.n] : null; if (!g || !Stage.fits(q.k, g.w, c.team)) return; const at = same(g.at, q.k); if (at >= 0) { const old = g.at[at]; g.at[at] = q.k; c.pouch[m.i] = { k: old, n: 1 }; } else { g.at.push(q.k); c.pouch.splice(m.i, 1); } }
      tune(c); fx(["wear", who(c), q.k]);
    } else if (m.op === "off") {
      const g = whole(m.n, c.bag.length) ? c.bag[m.n] : null, at = g ? g.at.indexOf(m.k) : -1, n = whole(m.b, 5) ? c.body[m.b] : null; if (at < 0 && !n) return;
      const o = n ? { k: n.k, n: 1, hp: n.hp } : { k: m.k, n: 1 }; if (c.pouch.length < POUCH) c.pouch.push(o); else toss(c, { w: 100 + o.k, n: 1, hp: o.hp }); n ? c.body[m.b] = null : g.at.splice(at, 1); tune(c);
    } else if (m.op === "toss") {
      if (q) { c.pouch.splice(m.i, 1); toss(c, { w: 100 + q.k, n: q.n, hp: q.hp, by: c, t: 3 }); }
      else if (whole(m.n, c.bag.length)) { const [g] = c.bag.splice(m.n, 1); toss(c, { ...g, by: c, t: 3 }); if (!c.bag.length) { c.bare = true; c.hand = 0; c.charge = 0; c.held = false; tune(c); } else hold(c, m.n < c.hand ? c.hand - 1 : Math.min(c.hand, c.bag.length - 1)); }
    } else if (m.op === "swap" && whole(m.n, c.bag.length) && whole(m.to, c.bag.length)) { const mine = gun(c);[c.bag[m.n], c.bag[m.to]] = [c.bag[m.to], c.bag[m.n]]; c.hand = c.bag.indexOf(mine); }
    else if (m.op === "use" && q) use(c, q.k);
    else if (m.op === "heal") { const k = bestCure(c); if (k) use(c, k); }
    else if (m.op === "stop") c.using = null;
  };
  // ---- 使うアイテム。使い終わったときに1つへる
  const top = (c) => 100 * c.b.hp, worth = (c, u) => (u.hp && c.hp < top(c) - 1) || (u.armor && armor(c) && armor(c).hp < EXTRAS[10].armor[armor(c).k % 4]) || (u.tea && (c.tea < 99 || !(c.fizz > 0)));
  function bestCure(c) { const lost = top(c) - c.hp, got = (k) => c.pouch.some((q) => q.k === k), list = lost > 60 ? [51, 50] : lost > 8 ? [50, 51] : []; return [...list, 53].find((k) => got(k) && worth(c, USES[k - 50])); }
  function use(c, k) { if (k < 50 || c.using || c.roll > 0 || !c.pouch.some((q) => q.k === k)) return; if (!worth(c, USES[k - 50])) { fx(["full", who(c), k]); return; } c.using = { k, t: 0 }; c.charge = 0; }
  function working(c) {
    const u = USES[c.using.k - 50], i = c.pouch.findIndex((q) => q.k === c.using.k); if (i < 0) { c.using = null; return; } if ((c.using.t += DT) < u.time) return;
    if (--c.pouch[i].n <= 0) c.pouch.splice(i, 1); if (u.hp) c.hp = Math.max(c.hp, Math.min(top(c), c.hp + u.hp)); if (u.tea) { c.tea = 100; c.fizz = u.fizz; } if (u.armor && armor(c)) armor(c).hp = Math.min(EXTRAS[10].armor[armor(c).k % 4], armor(c).hp + u.armor);
    fx(["used", who(c), c.using.k]); c.using = null;
  }
  // アーマー：先にへって、のこりのダメージを返す
  s.shield = (c, n) => { const a = s.on && !c.knock && armor(c); if (!a || !(a.hp > 0)) return n; const m = Math.min(a.hp, n); a.hp -= m; if (a.hp <= 0) fx(["crack", who(c)]); return n - m; };
  s.armor = (c) => s.on && armor(c) ? armor(c).hp : 0;
  // CPU：よい物を自分でつける
  function dress(c) {
    for (let i = c.pouch.length - 1; i >= 0; i--) { const q = c.pouch[i]; if (!q || q.k >= 50) continue;
      if (q.k >= 24) { const old = c.body[(q.k >> 2) - 6]; if (!old || old.k < q.k || (q.k >= 40 && old.hp < q.hp)) s.gear(c, { op: "on", i }); else c.pouch.splice(i, 1); }
      else { const n = c.bag.findIndex((g) => Stage.fits(q.k, g.w, c.team) && !(g.at[same(g.at, q.k)] >= q.k)); if (n >= 0) s.gear(c, { op: "on", i, n }); else c.pouch.splice(i, 1); } }
  }

  const take = (c, o) => { gone(o); gain(c, o.w, o.kit, o.at); };
  s.pick = (c, n) => { if (s.on && !c.sky && !c.knock && c.dead <= 0 && c.bag[n] && n !== c.hand && !(c.roll > 0)) { c.using = null; hold(c, n); fx(["hand", who(c)]); } };
  // CPU は、相手との距離に合った武器に持ちかえる
  const choose = (c) => { const foe = c.mind?.foe; if (!foe || c.bag.length < 2) return; const d = dist(c, foe), fit = (q) => Math.abs((Stage.arm(q.w, c.team).range || 150) - d); let best = c.hand; c.bag.forEach((q, n) => { if (fit(q) < fit(c.bag[best]) - 60) best = n; }); s.pick(c, best); };
  const nearby = (c, r = REACH) => [-r, 0, r].flatMap((b) => [-r, 0, r].map((a) => spotOf(c.x + a, c.y + b))).filter((k, i, all) => all.indexOf(k) === i).flatMap((k) => T.spots.get(k) || []).filter((o) => Math.abs(o.z - c.z) < 50 && Math.abs(o.x - c.x) < r && dist(c, o) < r && !(o.by === c && o.t > 0)).sort((a, b) => dist(c, a) - dist(c, b));
  const store = (c, o) => { const left = stow(c, o); if (left <= 0) gone(o); else if (left !== o.n) { o.n = left; T.fresh.set(o.id, o); } };
  // 人は、キーを押したときだけ拾う。no＝画面に名前が出ている物の番号＋1（true なら、いちばん近い物）
  s.swap = (c, no) => { if (!s.on || c.dead > 0 || c.sky || c.knock || c.ride || c.haul) return; const o = nearby(c, GRAB).find((q) => (no === true || q.id === no - 1) && (q.w < 100 || room(c, q))); if (!o) return; if (o.w < 100) take(c, o); else store(c, o); };
  // ---- ダウン（2人組・3人組）。元気ななかまがいる間は、すぐにはやられない。true＝ダウンになった
  s.knock = (c, by) => {
    const pals = matesOf(c).filter(up_); if (!s.on || c.knock || !pals.length) return false;
    Object.assign(c, { knock: { t: KNOCK.time, help: 0, by: by && by !== c ? by : null }, ride: fun.getOff(c, false) || null, haul: null, hp: top(c) * 0.6, safe: 1, using: null, dive: false, roll: 0, charge: 0, held: false, climb: null, wall: null, path: null, awake: false, streak: 0 }); for (const m of pals) { m.think = 0; if (m.mind) m.path = null; } fx(["knock", who(c), by ? by.foe ? -12 : who(by) : -1]); return true;
  };
  function lying(c) {
    const k = c.knock, m = near1(c, matesOf(c).filter((m) => up_(m) && !m.sky && !(m.roll > 0) && Math.abs(m.z - c.z) < 50 && dist(m, c) < KNOCK.reach)), near = !!m;
    k.help = Math.max(0, k.help + DT / KNOCK.help * (near ? 1 : -1)); if (!near) k.t -= DT;
    if (k.help >= 1) { c.knock = null; c.hp = top(c) * KNOCK.hp; c.safe = 1.5; c.think = 0; bump(m, "help"); fx(["helped", who(c), who(m)]); } else if (k.t <= 0) kill(c, k.by);
  }
  // ---- おばけ：やられた人の、1回だけのチャンス。だいふくは、自分の場所から円の真ん中の方へならぶ
  function haunt(c) {
    if (c.gotBack || T.step >= GHOST.until || T.ship) return; c.gotBack = true; if (!human(c)) { c.backT = Math.random() < GHOST.cpu ? 15 : 0; return; }
    const list = []; let { x, y } = c; for (let n = 0; n < GHOST.need; n++) { const to = Math.atan2(T.to.y - y, T.to.x - x); for (let k = 0; k < 40; k++) { const a = to + rand(-1.1, 1.1) * (1 + k * 0.08), r = rand(900, 1300), u = x + Math.cos(a) * r, v = y + Math.sin(a) * r; if (Stage.shore(u, v) < 250 || Stage.indoors(u, v)) continue; x = u; y = v; break; } list.push([Math.round(x), Math.round(y), 0]); }
    c.ghost = { t: GHOST.time, wait: 2.2, list }; fx(["ghost", who(c)]);
  }
  s.ghost = (c, input) => {
    if (c.backT > 0 && (c.backT -= DT) <= 0) return comeBack(c); const g = c.ghost; if (!g) return; if (g.wait > 0) { g.wait -= DT; return; }
    if (input) { c.aim = input.aim; c.pitch = input.pitch; const l = Math.max(1, Math.hypot(input.dx, input.dy)), x = c.x + input.dx / l * GHOST.speed * DT, y = c.y + input.dy / l * GHOST.speed * DT; if (!Stage.outside(x, y, 30)) { c.x = x; c.y = y; } }
    c.z += (ground(c.x, c.y) + 26 - c.z) * 0.2; for (const q of g.list) if (!q[2] && Math.hypot(q[0] - c.x, q[1] - c.y) < 62) { q[2] = 1; fx(["sweet", who(c), q[0], q[1]]); }
    if (g.list.every((q) => q[2])) return comeBack(c); if ((g.t -= DT) <= 0) { c.ghost = null; fx(["fade", who(c)]); }
  };
  function comeBack(c) {
    fun.back(c);
    let { x, y } = c; for (let k = 0; k < 40; k++) { const a = rand(0, 7), r = Math.min(T.to.r * 0.8, 200 + k * 60), u = (k < 20 ? c.x : T.to.x) + Math.cos(a) * r, v = (k < 20 ? c.y : T.to.y) + Math.sin(a) * r; if (Stage.shore(u, v) > 300 && Math.hypot(u - T.x, v - T.y) < T.r * 0.9) { x = u; y = v; break; } }
    Object.assign(c, { ghost: null, backT: 0, tail: null, dead: 0, place: 0, x, y, z: ground(x, y) + 2400, vx: 0, vy: 0, vz: -300, sky: 2, lift: 0, glide: false, bare: true, bag: [], hand: 0, weapon: 0, kit: 0, pouch: [], body: [null, null, null, null, null], using: null, path: null, upTo: null, knock: null, tea: 100, roll: 0, climb: null, wall: null, charge: 0, held: false, onFloor: false, out: false, think: 0, plan: { x: null, k: 0 } });
    tune(c); c.hp = top(c); const b = boxesNear(x, y, 1500).filter((q) => !q.house || !q.n).sort((a, b) => dist(c, a) - dist(c, b))[0]; if (b) c.plan = { x: b.house ? b.house.x + 150 : b.x, y: b.house ? b.house.y + 345 : b.y + 24, k: 0 }; fx(["return", who(c)]);
  }
  // たおれた所の印：本人（もどってきたとき）と、なかまに見せる。落とした物がなくなるか、時間がすぎたら消える
  function graves() {
    if (!T.graves.length) return; const now = new Set(T.items);
    T.graves = T.graves.filter((g) => { g.left = g.left.filter((o) => now.has(o)); if ([g.who, ...matesOf(g.who)].some((o) => human(o) && up_(o) && !o.sky && dist(o, g) < 90)) g.t = Math.min(g.t, GRAVE.seen); return (g.t -= DT) > 0 && g.left.length > 0; });
  }
  s.pending = () => slots.some((c) => c.ghost);
  s.tick = () => {
    clock += DT; gifts(); graves(); fun.tick(); kit_.tick();
    if (T.ship) { const q = T.ship; q.k += DT / q.time; if (q.k > 1.12 && !slots.some((c) => c.sky === 1)) T.ship = null; } else ring();
    for (const o of T.items) if (o.t > 0) o.t -= DT;
    for (const c of slots) {
      if (c.dead > 0 || c.sky) continue;
      c.out = Math.hypot(c.x - T.x, c.y - T.y) > T.r;
      if (c.out && c.safe <= 0) { c.hp -= RINGS[T.step][3] * DT; if (c.hp <= 0 && !s.knock(c, null)) kill(c, c.knock?.by); if (c.dead > 0) continue; }
      if (c.knock) { lying(c); continue; }
      if (c.ride || c.haul) { if (c.using) c.using = null; continue; }
      c.liftT -= DT; const gust = c.onFloor && !(c.liftT > 0) && !(c.roll > 0) && (human(c) || c.wantUp) ? Stage.gustAt(c.x, c.y) : null;
      if (gust && c.z - ground(c.x, c.y) < 20) { Object.assign(c, { sky: 2, lift: c.z + gust[2], glide: true, vx: 0, vy: 0, vz: 500, using: null, dive: false, climb: null, wall: null, path: null, charge: 0, held: false, onFloor: false, plan: c.wantUp || null }); c.wantUp = null; fx(["gust", who(c)]); continue; }
      for (const b of boxesNear(c.x, c.y, OPEN)) {
        if (Math.abs(b.z - c.z) > 45) continue; T.opened.push(b.no); T.got.add(b.no); c.hp = Math.max(c.hp, Math.min(top(c), c.hp + CURE)); bump(c, "box"); fx(["chest", Math.round(b.x), Math.round(b.y), who(c), Math.round(b.z)]);
        let [w, kit] = loot(c); for (let k = 0; k < 8 && c.bag.some((q) => q.w === w); k++) [w, kit] = loot(c);
        if (!human(c) && c.bag.length < BAG) gain(c, w, kit); else toss(c, { w, kit, at: [] });
        legend(c, Stage.LEGEND.box, loot(c)[1]); const star = Stage.areaOf(b.x, b.y).star, up = (b.house && b.n ? 0.05 + b.n * 0.05 : 0) + Stage.UPS_[star]; for (let n = (b.house && b.n === b.house.floors ? 3 : Math.random() < 0.6 ? 2 : 1) + (star === 3 ? 1 : 0); n > 0; n--) toss(c, prize(up));   // 建物の上の階ほど、いい物が出やすい。屋上は3つ
      }
      if (!human(c)) for (const o of nearby(c)) { if (o.w < 100) { if (c.bag.length < BAG && !has(c, o.w, o.kit)) take(c, o); } else if (room(c, o)) store(c, o); }
      if (c.using) working(c);
      if (!human(c) && (c.swapT = (c.swapT || 0) - DT) < 0) { c.swapT = 1.5; choose(c); if (!c.using && (!c.mind?.foe || (c.mind.plan?.rest && !c.mind.plan.seen))) { const k = top(c) - c.hp > 30 || (armor(c) && armor(c).hp < 30) ? bestCure(c) : 0; if (k) use(c, k); } else if (c.mind?.foe && dist(c, c.mind.foe) < 260) c.using = null; }
    }
    if (teams() <= 1 && !s.pending()) return true;
    if (T.people && !slots.some(human)) { if ((T.out += DT) > 6) return true; } else T.out = 0;   // 見ている人もいなくなったら、終わる
    return false;
  };
  s.down = (c) => {
    if (!s.on) return; const by = c.knock?.by || c.hurtBy, first = id; kit_.drop(c); fun.down(c, by); c.place = teams() + 1; c.fell = ++T.fell; c.knock = null; for (const q of c.bag) toss(c, q); for (const q of c.pouch) toss(c, { w: 100 + q.k, n: q.n, hp: q.hp }); for (const q of c.body) if (q && !(q.k >= 40 && !(q.hp > 0))) toss(c, { w: 100 + q.k, n: 1, hp: q.hp });
    if (by && by !== c && slots.includes(by) && by.team !== c.team) spoils(c, by);
    T.graves = T.graves.filter((g) => g.who !== c); const left = T.items.filter((o) => o.id >= first); if (left.length && [c, ...matesOf(c)].some(human)) T.graves.push({ who: c, x: c.x, y: c.y, z: c.z, left, t: GRAVE.time });
    c.bag = []; c.pouch = []; c.body = [null, null, null, null, null]; c.using = c.path = null; c.bare = true; c.sky = c.lift = 0; c.glide = false; c.tail = null; haunt(c);
    if (!matesOf(c).some(up_)) for (const m of matesOf(c)) if (m.dead <= 0 && m.knock) kill(m, m.knock.by);   // 起こしてくれる人が、いなくなった
  };
  // 順位。生きている人は1位（人がいなくなって終わった時は、たおした数の多い順）。[枠, 順位, たおした数, 名前]
  s.result = (nameOf) => {
    const groups = new Map(); for (const c of slots) groups.set(c.team, [...(groups.get(c.team) || []), c]);   // 同じ組は、みんな同じ順位
    const last = (g) => Math.max(...g.map((c) => c.dead <= 0 ? 1e6 : c.fell)), kos = (g) => g.reduce((n, c) => n + c.did.ko, 0), hp = (g) => g.reduce((n, c) => n + Math.max(0, c.hp), 0);
    [...groups.values()].sort((a, b) => last(b) - last(a) || kos(b) - kos(a) || hp(b) - hp(a)).forEach((g, i) => { for (const c of g) c.place = i + 1; });
    return [...slots].sort((a, b) => a.place - b.place || b.did.ko - a.did.ko).map((c) => [who(c), c.place, c.did.ko, nameOf(c)]);
  };

  // ---- CPU の行き先。[x, y]
  s.errand = (c) => {
    c.upTo = null;
    const to = T.moving || T.t < 12 + (Math.hypot(c.x - T.to.x, c.y - T.to.y) - T.to.r) / 130 ? T.to : T, safe = (o, k = 0.92) => Math.hypot(o.x - to.x, o.y - to.y) < Math.max(40, to.r * k);
    const seek = (b) => { if (!b.house || b.w !== undefined) return [b.x, b.y]; c.upTo = b; return Stage.houseWay(b.house, b.n)[0]; };   // 建物の中の宝箱は、まず入り口へ
    const pals = matesOf(c).filter((o) => o.dead <= 0), hurt = near1(c, pals.filter((o) => o.knock && dist(c, o) < 3500)); if (hurt) return [hurt.x, hurt.y]; const side = !c.bare && (fun.errand(c) || kit_.errand(c)); if (side) return side;   // なかまを助けに行く
    if (c.bare) {                                               // まず武器。安全な所の、近い宝箱か落ちている武器
      for (const far of [900, 2000, 3600]) {
        const list = [...boxesNear(c.x, c.y, far), ...T.items.filter((o) => o.w < 100 && dist(c, o) < far)].filter((o) => safe(o, 1)); if (!list.length) continue;
        const cost = (b) => dist(c, b) * (1 + (who(c) * 7 + (b.no || 0) * 13) % 10 * 0.06) + (b.house ? b.n * 350 : 0); return seek(list.reduce((a, b) => cost(b) < cost(a) ? b : a));
      }
    }
    if (!safe(c)) { for (let k = 0; k < 20; k++) { const a = Math.atan2(c.y - to.y, c.x - to.x) + rand(-0.7, 0.7), r = to.r * rand(0.2, 0.8), x = to.x + Math.cos(a) * r, y = to.y + Math.sin(a) * r; if (clear(x, y)) return [x, y]; } }
    const rare = c.hp > 45 && c.bag.length < BAG && T.rare?.find((o) => safe(o) && dist(c, o) < 3500 && ((who(c) + o.id) % 3 || dist(c, o) < 900)); if (rare) return [rare.x, rare.y];   // 伝説の武器が落ちていたら、3人に2人は取りに行く
    const big = c.hp > 45 && T.drops.find((o) => o.top && !o.open && safe(o) && dist(c, o) < 5000); if (big && ((who(c) + big.id) % 4 || dist(c, big) < 900)) { if (big.wait > 5 && dist(c, big) < 500) { const a = who(c) * 2.4; for (let k = 0; k < 6; k++) { const x = big.x + Math.cos(a + k) * 260, y = big.y + Math.sin(a + k) * 260; if (clear(x, y)) return [x, y]; } } return [big.x, big.y]; }   // 最強の宝箱：あくまで、まわりで待つ
    const box = T.drops.find((o) => !o.top && !o.open && safe(o) && dist(c, o) < 3200 && o.z - o.to < 1500 && (who(c) + o.id) % 2); if (box) return [box.x, box.y];   // 空からの箱をねらう人は、半分
    const m = pals.find((o) => human(o) && !o.sky) || pals.find((o) => who(o) < who(c) && !o.sky); if (m && dist(c, m) > 260 && Math.random() < 0.85) return [m.x + rand(-90, 90), m.y + rand(-90, 90)];   // なかまについて行く
    if (T.step < 2 && Math.random() < 0.7) {                    // はじめのうちは、近くの建物をまわって、宝箱をさがす
      const list = boxesNear(c.x, c.y, 1600).filter((b) => safe(b)).sort((a, b) => dist(c, a) + (a.house ? a.n * 250 : 0) - dist(c, b) - (b.house ? b.n * 250 : 0)), b = list[Math.random() * 3 | 0];
      if (b?.house && b.n === b.house.floors) { const g = Stage.plotOf(b.x, b.y)[4].gusts[0]; if (g) { c.wantUp = { x: b.x, y: b.y + 60, k: 0 }; return [g[0], g[1]]; } }   // 屋上へは、風にのって行く
      c.wantUp = null; if (b) return seek(b);
    }
    const left = alive(), near_ = Math.random() < [0.3, 0.45, 0.65, 0.9, 1][T.step] ? left.filter((o) => o !== c && !o.sky && safe(o, 1)).sort((a, b) => dist(c, a) - dist(c, b))[0] : null;
    if (near_ && !c.bare) return [near_.x, near_.y];              // 相手をさがしに行く
    for (let k = 0; k < 30; k++) { const x = clamp(c.x + rand(-700, 700), 60, W - 60), y = clamp(c.y + rand(-700, 700), 60, H - 60); if (safe({ x, y }) && clear(x, y)) return [x, y]; }
    return [to.x, to.y];
  };
  // 建物の中では、決まった道を歩く。[横, 縦, とぶか] を返す
  s.walk = (c) => {
    if (c.sky || c.air || c.roll > 0) return null; const b = Stage.indoors(c.x, c.y);
    if (!c.path) {
      const door = c.upTo && Stage.houseWay(c.upTo.house, c.upTo.n); if (door && !T.got.has(c.upTo.no) && Math.hypot(door[0][0] - c.x, door[0][1] - c.y) < 60 && c.z < 30) { c.path = door; c.pathT = 6 + c.upTo.n * 9; c.upTo = null; }
      else if (b && c.z > 60 && c.onFloor && b.slabs.some((q) => Math.abs(q[4] - c.z) < 12)) { c.path = Stage.houseExit(b.house, c.z); c.pathT = 7; }   // 上の階にいる：窓から外へ
      else return null;
    }
    if ((c.pathT -= DT) < 0) { c.path = null; c.think = 0; return null; }
    while (c.path.length && Math.hypot(c.path[0][0] - c.x, c.path[0][1] - c.y) < (c.path[0][2] ? 20 : 11)) c.path.shift();
    if (!c.path.length) { c.path = null; c.think = 0; return null; }
    const [x, y, hop] = c.path[0], d = Math.hypot(x - c.x, y - c.y) || 1; return [(x - c.x) / d, (y - c.y) / d, hop && c.onFloor && c.z > 20];
  };
  s.zoneOff = () => { if (T) { T.r = T.to.r = 1e9; T.t = 1e9; T.ship = null; } };   // テスト用
  s.risky = (c) => Math.hypot(c.x - T.x, c.y - T.y) > T.r - 30;
  // 画面に送る分。me＝人のバッグ { h: 手に持つ番号, w: [[武器, サブ, [つけた物]]], p: [[番号, こ数, のこり]], b: 体 [番号, のこり], u: 使っている物 }
  const sack = (c) => ({ h: c.hand, w: c.bag.map((q) => [q.w, q.kit, q.at]), p: c.pouch.map((q) => q.hp !== undefined ? [q.k, q.n, Math.round(q.hp)] : [q.k, q.n]), b: c.body.map((q) => q ? [q.k, ...(q.hp !== undefined ? [Math.round(q.hp)] : [])] : 0), ...(c.using ? { u: [c.using.k, +(c.using.t / USES[c.using.k - 50].time).toFixed(2)] } : {}), ...(s.duo > 1 && T.ship && c.sky === 1 ? { j: c.alone ? -1 : who(bossOf(c)) } : {}), ...(c.sky === 2 && c.tail ? { f: who(c.tail) } : {}), ...(c.ghost ? { g: [Math.ceil(c.ghost.t), c.ghost.list] } : {}) });
  // 見られている人の、目線の上下。CPUは、見つけた敵の方を向く
  const gaze = (c) => { if (human(c)) return clamp(c.tilt ?? -0.35, -1.1, 0.7); const o = c.mind?.foe; return o && o.hp > 0 && !(o.dead > 0) ? clamp(Math.atan2(o.z + 20 - c.z - 58, Math.max(60, dist(c, o))), -1.1, 0.7) : -0.3; };
  let seen = new Set();
  s.view = () => { seen = new Set(T && s.on ? slots.filter((c) => c.dead > 0 && human(c) && c.eye >= 0).map((c) => c.eye) : []); return T && s.on ? { ...fun.view(), ...kit_.view(), z: [T.x, T.y, T.r, T.to.x, T.to.y, T.to.r].map(Math.round), t: Math.ceil(Math.min(T.t, 999)), m: T.moving ? 1 : 0, last: T.step === RINGS.length - 1 ? 1 : 0, n: alive().length, ...(s.duo ? { g: teams() } : {}), ...(T.graves.length ? { graves: T.graves.map((g) => [who(g.who), Math.round(g.x), Math.round(g.y), Math.round(g.z), g.left.length, g.left.reduce((n, o) => n + (o.w >= 150 ? o.n || 1 : 0), 0)]) } : {}), ...(T.drops.length ? { gifts: T.drops.map((o) => [o.id, o.x, o.y, Math.round(o.z), o.open ? 1 : 0, Math.round(o.to), ...(o.top ? [Math.max(0, Math.ceil(o.wait))] : [])]) } : {}), bags: Object.fromEntries(slots.map((c, i) => [i, c]).filter(([i, c]) => human(c) || seen.has(i)).map(([i, c]) => [i, seen.has(i) ? { ...sack(c), l: +gaze(c).toFixed(2) } : sack(c)])), ...(T.ship ? { ship: [T.ship.x0, T.ship.y0, T.ship.x1, T.ship.y1, SKY].map(Math.round).concat(+T.ship.k.toFixed(4), T.ship.time) } : {}) } : null; };
  return s;
};
