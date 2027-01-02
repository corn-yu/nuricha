// サバイバルのおたのしみ5つ：合図ピン・仲間の呼びもどし・賞金首・島のぬし・ころがり大福カー。survive.js が使う
const CAR = { hp: 260, speed: 470, crush: 45, every: 5, near: 95, hurt: 25 };   // 大福カー：HP・速さ・ひいたときのダメージ・何人に1台か・乗れる距離・こわれたとき乗っていた人がうけるダメージ
const LORD = { hp: 1500, big: 70, sight: 700, roam: 260, rest: 2.4, stomp: [210, 40, 1.1], throw: [85, 35, 1.3] };   // 島のぬし：HP・大きさ・気づく距離・動く広さ・休む秒・ふみつけと投げもちの[広さ, ダメージ, 当たるまでの秒]
const BELL = { time: 3, reach: 75 };                            // 鐘：鳴らすのにかかる秒・とどく距離。試合が終わるまで、何回でも呼べる
const CROWN = { ko: 2, every: 3 };                              // 賞金首：何人たおしたらなれるか・調べる間かくの秒
const PING = { wait: 0.4, time: 14 };                           // 合図：つぎに出せるまでの秒・CPUのなかまがおぼえている秒
const PILOT = { rest: 40, far: 2600, time: 60, ram: 450, weak: 80 };   // CPUの運転：おりてから次に乗るまでの秒・さがす距離・乗っている長さ・敵にぶつかりに行く距離・HPがこれより減ったらおりる
const CALL = 14;                                                // CPUが、なかまに合図を出す間かくの秒
const SEATS = [[20, 0], [-16, -20], [-16, 20]];                 // 大福カーの席（前へ, 横へ）。はじめが運転席

module.exports = ({ lure, W, H, DT, Stage, slots, rand, clamp, ground, blocked, inPond, support, kill, human, paint, damage, EXTRAS, s, fx, who, dist, mates, up, clear, toss, prize, legend, comeBack, now }) => {
  let T = null, id = 1, crownT = 0, callT = 0, told = new Map(); const bump = (c, k, n = 1) => { if (c.did) c.did[k] = (c.did[k] || 0) + n; };   // お題と記録のために数える
  const x = { cars: [], lord: null, marks: [], charms: [], top: -1, crowd: slots };
  const alive = (c) => c.dead <= 0, safeAt = (o, k = 0.95) => Math.hypot(o.x - T.to.x, o.y - T.to.y) < T.to.r * k;

  x.begin = (t) => {
    T = t; bellFor = null; Object.assign(x, { cars: [], lord: null, marks: [], charms: [], top: -1, bell: null }); crownT = 0; x.notes = []; told = new Map(); for (const c of slots) Object.assign(c, { ride: null, order: null, pingT: 0, bellT: 0, wantCar: null, carRest: 0 });
    for (let n = Math.round(slots.length / CAR.every) + 1; n > 0; n--) for (let k = 0; k < 60; k++) {
      const a = rand(0, 7), r = Math.sqrt(Math.random()) * T.r * 0.9, u = Math.round(T.x + Math.cos(a) * r), v = Math.round(T.y + Math.sin(a) * r); if (Stage.shore(u, v) < 500 || !clear(u, v, 90) || Stage.indoors(u, v) || Stage.gustAt(u, v) || x.cars.some((o) => Math.hypot(o.x - u, o.y - v) < Math.min(2500, T.r * 0.25))) continue;
      x.cars.push({ thing: "car", id: id++, x: u, y: v, z: ground(u, v), vx: 0, vy: 0, vz: 0, aim: rand(-3, 3), hp: CAR.hp, team: 0, big: 34, crew: [null, null, null], want: [0, 0], paintT: 0, dead: 0, safe: 0, ran: 0, lit: 0, roll: 0, dive: false }); break;
    }
    crowd();
  };
  x.stop = () => { T = null; Object.assign(x, { cars: [], lord: null, marks: [], charms: [], top: -1, crowd: slots, bell: null }); for (const c of slots) c.ride = null; };
  // 弾や攻撃が当たる相手。乗っている人のかわりに、車が当たる
  function crowd() { const list = slots.filter((c) => !c.ride).concat(x.cars); if (x.lord) list.push(x.lord); x.crowd = list; }

  // ---- ころがり大福カー
  const seatAt = (o, n) => { const [f, side] = SEATS[n], a = Math.cos(o.aim), b = Math.sin(o.aim); return [o.x + a * f - b * side, o.y + b * f + a * side]; };
  const crewOf = (o) => o.crew.filter(Boolean);
  x.carNear = (c) => !c.ride && x.cars.filter((o) => dist(c, o) < (human(c) ? CAR.near : CAR.near * 1.8) &&   // CPUは、少し遠くからでも飛び乗る
    Math.abs(c.z - o.z) < 50 && o.crew.includes(null) && (!crewOf(o).length || crewOf(o)[0].team === c.team)).sort((a, b) => dist(c, a) - dist(c, b))[0] || null;
  function board(c) {
    const o = x.carNear(c); if (!o || !up(c) || c.sky || c.roll > 0 || c.air) return; const n = human(c) || c.wantCar === o ? o.crew.indexOf(null) : o.crew.indexOf(null, 1); if (n < 0) return; if (!crewOf(o).length) o.auto = null; c.wantCar = null;
    o.crew[n] = c; o.team = c.team; Object.assign(c, { ride: o, seat: n, using: null, dive: false, climb: null, wall: null, path: null, charge: 0, held: false, jump: false, vx: 0, vy: 0 }); fx(["ride", who(c), 1]); crowd();
    if (human(c)) for (const m of mates(c)) if (!human(m) && !m.ride && dist(m, c) < 900) Object.assign(m, { order: null, path: null, goal: null, think: 0 });   // CPUのなかまは、やめて乗りに来る
  }
  function getOff(c, hop = true) {
    const o = c.ride; if (!o) return; o.crew[c.seat] = null; c.ride = null; c.carRest = now() + PILOT.rest; if (!crewOf(o).length) { o.team = 0; o.want = [0, 0]; }
    for (let k = 0; k < 16; k++) { const a = o.aim + Math.PI / 2 * (c.seat === 1 ? -1 : 1) + k * 0.7, u = o.x + Math.cos(a) * 62, v = o.y + Math.sin(a) * 62; if (!Stage.outside(u, v, 20) && !blocked(u, v, o.z + 6, 14)) { c.x = u; c.y = v; break; } }
    Object.assign(c, { z: support(c.x, c.y, o.z + 20), vz: 0, vx: 0, vy: 0, onFloor: true, think: 0, goal: null, held: false, charge: 0 }); if (hop) fx(["ride", who(c), 0]);
    if (!o.crew[0]) { const n = o.crew.findIndex((q) => q && human(q)); if (n > 0) { o.crew[0] = o.crew[n]; o.crew[n] = null; o.crew[0].seat = 0; } }   // 運転する人がおりたら、次の人が代わる
    crowd();
  }
  x.getOff = getOff;
  // 乗っている人：場所は席に合わせる。運転する人は走る向き、ほかの人はねらって撃つ（撃つのは game.js）
  x.sit = (c, input) => {
    const o = c.ride; if (input) { c.aim = input.aim; c.pitch = input.pitch; if (c.seat === 0) { const l = Math.max(1, Math.hypot(input.dx, input.dy)); o.want = [input.dx / l, input.dy / l]; } }
    [c.x, c.y] = seatAt(o, c.seat); c.z = o.z + 30; c.onFloor = false; c.vz = 0; c.tea = Math.min(100, c.tea + DT * 8 * (c.b.refill || 1)); return c.seat > 0;
  };
  // CPUの運転：行き先をきめて、じゃまな物をよけながら走る。人が乗っていれば、その人の合図の所へ行く
  function pilot(o, c) {
    const a = o.auto ||= { t: 0, to: null, n: 0, slow: 0, back: 0, jam: 0 }, guest = crewOf(o).some(human), leave = () => { for (const q of crewOf(o)) getOff(q); }; a.t += DT; c.aim = o.aim;
    if (a.t < 4 && o.crew.includes(null) && mates(c).some((m) => up(m) && !m.ride && !m.sky && dist(m, o) < 700)) { o.want = [0, 0]; return; }   // なかまが乗るのを待つ
    if (!guest && (o.hp < PILOT.weak || a.t > PILOT.time || a.jam > 3)) return leave();
    if (c.order) { if (dist(c.order, o) < 140 || c.order.t < now()) c.order = null; else a.to = c.order; }
    const prey = !c.order && o.hp > PILOT.weak * 1.5 && slots.filter((q) => q.team !== c.team && q.dead <= 0 && !q.sky && !q.ride && Math.abs(q.z - o.z) < 30 && dist(q, o) < PILOT.ram).sort((p, q) => dist(p, o) - dist(q, o))[0];
    if (!a.to || dist(a.to, o) < 150) {
      if (!guest && a.to && ++a.n > 2) return leave(); const inside = safeAt(o, 0.8); a.to = null;
      for (let k = 0; k < 30 && !a.to; k++) { const g = rand(0, 7), d = inside ? rand(700, 1900) : T.to.r * 0.6 * Math.sqrt(Math.random()), m = inside ? o : T.to, q = { x: m.x + Math.cos(g) * d, y: m.y + Math.sin(g) * d }; if (safeAt(q, 0.9) && Stage.shore(q.x, q.y) > 300 && clear(q.x, q.y, 60)) a.to = q; } if (!a.to) a.to = { x: T.to.x, y: T.to.y };
    }
    const to = prey || a.to, g = Math.atan2(to.y - o.y, to.x - o.x), free = (q) => [70, 150, 240].every((d) => { const u = o.x + Math.cos(q) * d, v = o.y + Math.sin(q) * d; return !Stage.outside(u, v, 60) && !blocked(u, v, o.z + 8, 40) && !Stage.indoors(u, v) && ground(u, v) - ground(o.x, o.y) < 50; });
    const turn = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2].find((q) => free(g + q)) ?? Math.PI; let w = [Math.cos(g + turn), Math.sin(g + turn)];
    a.slow = Math.hypot(o.vx, o.vy) < 45 ? a.slow + DT : 0; if (a.slow > 1.6) { a.slow = 0; a.back = 0.9; a.jam++; a.to = null; a.w = [Math.cos(o.aim + 2.6), Math.sin(o.aim + 2.6)]; } if ((a.back -= DT) > 0) w = a.w; o.want = w;
  }
  // 運転を代わる
  function wheel(c) {
    const o = c.ride; if (!o) return; const n = c.seat ? 0 : o.crew.findIndex((q, k) => k && q && !human(q)), q = o.crew[n]; if (n < 0 || !q || human(q)) return;
    o.crew[c.seat] = q; o.crew[n] = c; [c.seat, q.seat] = [n, c.seat]; o.auto = { t: 9, to: null, n: 0, slow: 0, back: 0, jam: 0 }; o.want = [0, 0]; c.held = false; c.charge = 0;
  }
  function drive(o) {
    for (const c of crewOf(o)) if (c.dead > 0 || c.knock || c.ride !== o) { if (c.ride === o) getOff(c, false); else o.crew[o.crew.indexOf(c)] = null; }
    const men = crewOf(o), boss = o.crew[0]; if (!boss) { o.want = [0, 0]; if (!men.some(human)) for (const c of men) getOff(c); } else if (!human(boss)) pilot(o, boss);
    const go = Math.hypot(...o.want) > 0.05, top = CAR.speed * (inPond(o.x, o.y) ? 0.45 : 1), grip = go ? 0.055 : 0.085, was = Math.hypot(o.vx, o.vy); o.vx += (o.want[0] * top - o.vx) * grip; o.vy += (o.want[1] * top - o.vy) * grip; if (!go && was < 12) o.vx = o.vy = 0;
    const bad = (u, v) => Stage.outside(u, v, 60) || blocked(u, v, o.z + 8, 32) || Stage.indoors(u, v) || ground(u, v) - o.z > 24, step = (k) => { const u = o.x + (k ? 0 : o.vx * DT), v = o.y + (k ? o.vy * DT : 0); if (bad(u, v) && !bad(o.x, o.y)) { if (was > 220) { fx(["bump", Math.round(o.x), Math.round(o.y), Math.round(o.z)]); } k ? o.vy *= -0.3 : o.vx *= -0.3; } else { o.x = clamp(u, 60, W - 60); o.y = clamp(v, 60, H - 60); } };
    if (was > 0) { step(0); step(1); }
    const speed = Math.hypot(o.vx, o.vy); if (speed > 40) { const off = Math.atan2(o.vy, o.vx) - o.aim; o.aim += Math.atan2(Math.sin(off), Math.cos(off)) * 0.16; o.aim = Math.atan2(Math.sin(o.aim), Math.cos(o.aim)); }
    const base = support(o.x, o.y, o.z + 8); if (o.z - base < 14) { o.z = base; o.vz = 0; } else { o.vz -= 800 * DT; o.z = Math.max(base, o.z + o.vz * DT); if (o.z === base) o.vz = 0; }
    o.ran -= DT; o.lit -= DT; if (!boss || speed < 60) return; for (const c of crewOf(o)) bump(c, "drive", speed * DT / 10);
    if ((o.paintT -= DT) <= 0 && Math.abs(o.z - ground(o.x, o.y)) < 10) { o.paintT = 0.09; paint(Math.round(o.x), Math.round(o.y), 32, o.team, boss); }   // 通った道が、自分の色になる
    if (speed > 230) for (const c of slots) if (!c.ride && c.team !== o.team && c.dead <= 0 && !c.sky && !(c.ran > 0) && Math.abs(c.z - o.z) < 36 && dist(c, o) < 50 && damage(c, CAR.crush, o.team, boss)) { c.ran = 0.9; fx(["splash", Math.round(c.x), Math.round(c.y), 34, o.team]); }
  }
  function wreck(o) { const men = crewOf(o); for (const c of men) { getOff(c, false); c.hp = Math.max(1, c.hp - CAR.hurt); c.safe = Math.max(c.safe, 0.6); } x.cars.splice(x.cars.indexOf(o), 1); fx(["wreck", Math.round(o.x), Math.round(o.y), Math.round(o.z)]); crowd(); }
  // 車やぬしに当たった
  x.strike = (o, amount, team, by) => {
    amount *= by?.b?.attack || 1; if (o.thing === "lord" && by && !by.foe) bump(by, "lord", Math.min(o.hp, amount)); o.hp -= amount; if (o.hp > 0) return true; o.hp = 0;
    if (o.thing === "car") wreck(o);
    else {
      o.dead = 1; x.lord = null; x.marks = []; const at = { x: o.x, y: o.y, z: o.z }, a = Math.random() * 6 | 0, b = 6 + (Math.random() * 4 | 0);   // ごほうび：最強3つと回復
      for (const q of [{ w: 100 + a * 4 + 3, n: 1 }, { w: 100 + b * 4 + 3, n: 1 }, { w: 143, n: 1, hp: EXTRAS[10].armor[3] }, { w: 151, n: 1 }, { w: 151, n: 1 }]) toss(at, q); legend(at, Stage.LEGEND.prize, Math.random() * Stage.SUBS.length | 0); fx(["lorddown", Math.round(o.x), Math.round(o.y), by ? who(by) : -1]); crowd();
    }
    return true;
  };

  // ---- 島のぬし：円が2回目にちぢみはじめるとき、次の円の中に出る。近くの人へ、ふみつけともち投げ。印が出てから当たるので、よけられる
  x.arrive = () => {
    if (x.lord || T.step !== 1) return; for (let k = 0, host = lure(); k < 110; k++) {
      if (k === 30) host = null; const a = rand(0, 7), r = T.to.r * 0.6 * Math.sqrt(Math.random()), [u, v] = host ? host.at() : [Math.round(T.to.x + Math.cos(a) * r), Math.round(T.to.y + Math.sin(a) * r)]; if (Stage.shore(u, v) < 400 || !clear(u, v, 110) || Stage.indoors(u, v)) continue;
      x.lord = { thing: "lord", foe: true, kind: 10, team: 0, x: u, y: v, z: ground(u, v), home: [u, v], hp: LORD.hp, big: LORD.big, aim: 0, rest: 3, turn: 0, dead: 0, safe: 0, ran: 0, lit: 0, roll: 0, back: 0, streak: 0, awake: false, dive: false, b: { attack: 1 } }; fx(["lord", u, v]); if (host) fx(["lured", host.team, 2]); crowd(); return;
    }
  };
  function rule(o) {
    o.lit -= DT; o.ran -= DT; if (Math.hypot(o.x - T.x, o.y - T.y) > T.r + 60) { x.lord = null; x.marks = []; fx(["lordgone", Math.round(o.x), Math.round(o.y)]); return crowd(); }   // もやもやにのまれたら、帰っていく
    const foe = slots.filter((c) => c.dead <= 0 && !c.sky && !c.knock && dist(c, o) < LORD.sight).sort((a, b) => dist(a, o) - dist(b, o))[0];
    if (foe) {
      const a = Math.atan2(foe.y - o.y, foe.x - o.x), off = a - o.aim; o.aim += clamp(Math.atan2(Math.sin(off), Math.cos(off)), -2 * DT, 2 * DT); const u = o.x + Math.cos(a) * 75 * DT, v = o.y + Math.sin(a) * 75 * DT;
      if (!x.marks.length && dist(foe, o) > 120 && Math.hypot(u - o.home[0], v - o.home[1]) < LORD.roam && !blocked(u, v, o.z + 8, 55) && !Stage.outside(u, v, 90)) { o.x = u; o.y = v; o.z = ground(u, v); }
      if (!x.marks.length && (o.rest -= DT) <= 0) {
        o.rest = LORD.rest; const [r, hurt, t] = dist(foe, o) < 240 ? LORD.stomp : LORD.throw;
        if (r === LORD.stomp[0]) x.marks.push({ x: o.x, y: o.y, r, hurt, t, all: t }); else for (let n = 0; n < 3; n++) x.marks.push({ x: foe.x + (foe.vx || 0) * 0.5 * n + rand(-70, 70) * (n ? 1 : 0.2), y: foe.y + (foe.vy || 0) * 0.5 * n + rand(-70, 70) * (n ? 1 : 0.2), r, hurt, t: t + n * 0.18, all: t });
        fx(["lordact", r === LORD.stomp[0] ? 1 : 2, Math.round(o.x), Math.round(o.y)]);
      }
    } else if (o.hp < LORD.hp) o.hp = Math.min(LORD.hp, o.hp + 20 * DT);
    for (const m of x.marks) if ((m.t -= DT) <= 0) {
      fx(["slam", Math.round(m.x), Math.round(m.y), m.r]); const z = ground(m.x, m.y); for (const c of [...x.crowd]) if (c !== o && c.dead <= 0 && !c.sky && Math.hypot(c.x - m.x, c.y - m.y) < m.r + (c.big || 0) * 0.5 && Math.abs(c.z - z) < 60 && !Stage.parted(c.x, c.y, z + 8, c.z + 8)) damage(c, m.hurt, 0, o);
    }
    x.marks = x.marks.filter((m) => m.t > 0);
  }

  // ---- 賞金首：いちばん多くたおしている人。全員の地図にうつる
  function crown() {
    if ((crownT -= DT) > 0 && (x.top < 0 || alive(slots[x.top]))) return; crownT = CROWN.every; if (T.ship) return; const was = x.top >= 0 && alive(slots[x.top]) ? slots[x.top] : null, list = slots.filter((c) => alive(c) && c.did.ko >= CROWN.ko); let best = was;
    for (const c of list) if (!best || c.did.ko > best.did.ko) best = c; const n = best ? who(best) : -1; if (n !== x.top) { x.top = n; if (n >= 0) fx(["crown", n, best.did.ko]); }
  }

  // ---- 呼びもどし：やられた人は「お守り」を落とす。なかまが拾って、鐘のそばに立つと、空からもどれる
  const teamUp = (c) => mates(c).some(alive), bells = () => x.bell ? [...Stage.bells(), x.bell] : Stage.bells();
  // つぎの円の中に鐘がないときは、円の真ん中の近くに予備の鐘を出す
  let bellFor = null;
  function spareBell() {
    if (T.to === bellFor) return; bellFor = T.to; x.bell = null; const { x: u, y: v, r } = T.to; if (!(s.duo > 1) || Stage.bells().some(([a, b]) => Math.hypot(a - u, b - v) < r * 0.8)) return;
    for (let k = 0; k < 400; k++) { const a = k * 2.4, d = Math.sqrt(k) * 40, p = Math.round(u + Math.cos(a) * d), w = Math.round(v + Math.sin(a) * d); if (Stage.shore(p, w) < 200 || Stage.indoors(p, w) || !clear(p, w, 70)) continue; x.bell = [p, w]; return; }
  }
  x.down = (c, by) => {
    if (c.ride) getOff(c, false); c.order = null; if (x.top === who(c)) {
      x.top = -1; crownT = CROWN.every; fx(["crowndown", who(c), by && !by.foe ? who(by) : -1]); toss(c, { w: 100 + (Math.random() * 10 | 0) * 4 + 3, n: 1 }); toss(c, { w: 151, n: 1 }); legend(c, Stage.LEGEND.prize, c.kit);   // ごほうび：最強1つと医療キット。60%で伝説の武器
    }
    for (const q of x.charms) if (q.by === c) Object.assign(q, { by: null, x: c.x, y: c.y, z: c.z });
    x.charms = x.charms.filter((q) => q.who !== c); if (teamUp(c)) { x.charms.push({ id: id++, who: c, x: c.x, y: c.y, z: c.z, by: null }); fx(["charm", who(c)]); }
  };
  x.back = (c) => { x.charms = x.charms.filter((q) => q.who !== c); };
  function charms() {
    if (!x.charms.length) return; x.charms = x.charms.filter((q) => q.who.dead > 0 && teamUp(q.who));
    for (const q of x.charms) if (!q.by) { const c = mates(q.who).find((o) => up(o) && !o.sky && dist(o, q) < 55 && Math.abs(o.z - q.z) < 60); if (c) { q.by = c; fx(["carry", who(q.who), who(c)]); } }
    for (const c of slots) {
      const mine = alive(c) && !c.knock && !c.sky && x.charms.filter((q) => q.by === c); if (!mine || !mine.length) { c.bellT = 0; continue; }
      const bell = bells().find(([u, v]) => Math.hypot(u - c.x, v - c.y) < BELL.reach); if (!bell || c.ride || Math.abs(c.z - ground(...bell)) > 60) { c.bellT = 0; continue; }
      if ((c.bellT = (c.bellT || 0) + DT) < BELL.time) continue; c.bellT = 0; fx(["bell", bell[0], bell[1], who(c)]); bump(c, "bell", mine.length); for (const q of mine) { const o = q.who; o.x = bell[0]; o.y = bell[1]; comeBack(o); } x.charms = x.charms.filter((q) => q.by !== c);
    }
  }
  // CPU の寄り道。[x, y] か null
  x.errand = (c) => {
    if (c.order && (c.order.t < now() || dist(c, c.order) < 110)) c.order = null;     const ride = mates(c).find((o) => alive(o) && o.ride && human(o) && o.ride.crew.slice(1).includes(null) && dist(c, o) < 900); if (ride) return [ride.ride.x, ride.ride.y]; if (c.order) return [c.order.x, c.order.y];
    const bus = mates(c).find((o) => alive(o) && o.ride && o.ride.crew.slice(1).includes(null) && dist(c, o) < 700); if (bus) return [bus.ride.x, bus.ride.y];
    if (c.wantCar && (!x.cars.includes(c.wantCar) || crewOf(c.wantCar).length || c.wantT < now())) c.wantCar = null; if (c.wantCar) return [c.wantCar.x, c.wantCar.y];
    if (c.carRest < now() && !T.ship && !mates(c).some((o) => alive(o) && (human(o) || o.wantCar)) && Math.random() < 0.4) { const o = x.cars.filter((q) => !crewOf(q).length && q.hp > PILOT.weak * 1.5 && safeAt(q) && dist(c, q) < PILOT.far && Math.abs(q.z - c.z) < 60).sort((a, b) => dist(c, a) - dist(c, b))[0]; if (o) { c.wantCar = o; c.wantT = now() + 26; return [o.x, o.y]; } }
    const mine = x.charms.find((q) => q.by === c); if (mine) { const b = bells().map(([u, v]) => ({ x: u, y: v })).filter((o) => safeAt(o) && dist(c, o) < 9000).sort((a, b) => dist(c, a) - dist(c, b))[0]; if (b) return dist(c, b) < 50 ? [c.x, c.y] : [b.x, b.y]; }
    const lost = x.charms.find((q) => !q.by && mates(c).includes(q.who) && safeAt(q) && dist(c, q) < 4000); return lost ? [lost.x, lost.y] : null;
  };

  // ---- 合図ピンと、乗りおり（画面から）
  x.gear = (c, m) => {
    if (m.op === "ride") { if (c.ride) getOff(c); else if (!c.sky && up(c)) board(c); return true; }
    if (m.op === "wheel") { wheel(c); return true; }
    if (m.op !== "ping") return false; if (!alive(c) || c.pingT > now() || ![m.x, m.y].every(Number.isFinite) || !T) return true; c.pingT = now() + PING.wait;
    const u = Math.round(clamp(m.x, 0, W)), v = Math.round(clamp(m.y, 0, H)), kind = Number.isInteger(m.k) && m.k >= 0 && m.k <= 4 ? m.k : 0, w = Number.isInteger(m.w) && m.w >= 0 && m.w < 160 ? m.w : -1, z = Number.isFinite(m.z) ? Math.round(clamp(m.z, -50, 900)) : Math.round(ground(u, v));
    for (const o of mates(c)) if (!human(o) && alive(o) && Stage.shore(u, v) > 0) { o.order = { x: u, y: v, t: now() + PING.time }; o.think = 0; }   // CPUのなかまは、そこへ来てくれる
    return { type: "ping", who: who(c), x: u, y: v, z, k: kind, w };
  };

  // CPUのなかまから、人への合図：敵を見つけた・空からの箱が見える
  function call() {
    if ((callT -= DT) > 0) return; callT = 0.5;
    for (const c of slots) {
      if (human(c) || !up(c) || c.sky || !mates(c).some((o) => human(o) && alive(o) && !o.sky)) continue; const mine = told.get(c.team) || { t: 0, box: new Set() }; told.set(c.team, mine); if (mine.t > now()) continue;
      const foe = c.mind?.foe, box = T.drops.find((o) => !o.open && !mine.box.has(o.id) && safeAt(o) && dist(c, o) < 2600), aim = c.mind?.aim, k = aim && !aim.said ? { high: 5, flank: 6, ambush: 7, join: 8 }[aim.k] : 0, q = k ? { o: { x: aim.x, y: aim.y, z: ground(aim.x, aim.y) }, k } : foe && foe.hp > 0 && !(foe.dead > 0) ? { o: foe, k: 1 } : box ? { o: box, k: 3 } : null; if (!q) continue;
      if (k) aim.said = true; if (q.k === 3) mine.box.add(q.o.id); mine.t = now() + CALL; x.notes.push([c.team, { type: "ping", who: who(c), x: Math.round(q.o.x), y: Math.round(q.o.y), z: Math.round(q.k === 3 ? q.o.to ?? q.o.z : q.o.z), k: q.k, w: -1 }]);
    }
  }
  x.tick = () => {
    for (const o of [...x.cars]) drive(o); for (const c of slots) if (!human(c) && !c.ride && up(c) && !c.sky) { const o = x.carNear(c); if (o && (crewOf(o).length ? crewOf(o).some(human) || c.carRest < now() : c.wantCar === o) && Math.hypot(o.vx, o.vy) < 140) board(c); }
    call();
    if (x.lord) rule(x.lord); crown(); spareBell(); charms(); crowd();
  };
  x.seatNo = (c) => c.ride ? c.ride.id * 4 + c.seat + 1 : 0;
  x.view = () => {
    const ringing = slots.filter((c) => c.bellT > 0).map((c) => [who(c), +(c.bellT / BELL.time).toFixed(2)]), L = x.lord;
    return { ...(x.cars.length ? { cars: x.cars.map((o) => [o.id, Math.round(o.x), Math.round(o.y), Math.round(o.z), +o.aim.toFixed(2), Math.ceil(o.hp / CAR.hp * 100), o.team]) } : {}), ...(L ? { lord: [Math.round(L.x), Math.round(L.y), Math.round(L.z), +L.aim.toFixed(2), Math.ceil(L.hp / LORD.hp * 100)] } : {}), ...(x.marks.length ? { marks: x.marks.map((m) => [Math.round(m.x), Math.round(m.y), m.r, +clamp(1 - m.t / m.all, 0, 1).toFixed(2)]) } : {}),
      ...(x.top >= 0 ? { top: x.top } : {}), ...(x.charms.length ? { charms: x.charms.map((q) => [q.id, Math.round(q.x), Math.round(q.y), Math.round(q.z), who(q.who), q.by ? who(q.by) : -1]) } : {}), ...(ringing.length ? { ringing } : {}), ...(x.bell ? { bell: x.bell } : {}) };
  };
  return x;
};
