// コーンみこし：真ん中のみこしに自分のチームだけが乗ると、決まった道を相手の陣地へ進む
// とちゅうの関門では、乗ったまま壊すまで止まる。壊した関門は、そのあとずっと開いている
// 相手の陣地まで運べば勝ち。時間切れなら、いちばん遠くまで運べた方の勝ち（同じなら、広く塗った方）
const R = 52, UP = 22;             // 台の半径と高さ
const SPEED = 38, MORE = 9;        // 1人で押す速さと、1人ふえるごとに足す速さ
const PUSHERS = 4;                 // 押す速さに数える人数。メガバトルで、これより多く乗っても速くならない
const LONG = 2600 * 5408 / 3120;   // メガバトルの道は長い。みこしの速さは、ふつうの対戦と同じにする
const HOLD = 7, HELP = 0.2;       // 1人で関門を壊すのにかかる秒数と、1人ふえるごとに速くなる割合
const WAIT = 5, BACK = 16;         // だれも乗らないと、WAIT 秒後から真ん中へもどる

module.exports = ({ Stage, slots, fx, ratio, ground, shift }) => {
  const k = { on: false, x: 0, y: 0, z: 0, aim: 0 };
  let road = null, at = 0, idle = 0, who = 0, n = 0, stuck = false, best = [0, 0], gates = [[], []];   // gates＝チームごとの、関門を壊した割合（0〜1）
  const half = () => road.long / 2, far = () => (at - half()) / half();   // -1＝もちたぴの陣地、1＝こーんの陣地
  function place() {
    const p = Stage.along(road, at); k.x = p.x; k.y = p.y; k.aim = p.aim; k.z = ground(p.x, p.y) + UP;
  }
  k.begin = () => {
    road = Stage.road(); at = half(); idle = 0; who = n = 0; best = [0, 0]; gates = [0, 1].map(() => Stage.GATES.map(() => 0)); k.on = true; place();
    for (const c of slots) c.did.ride = 0;
  };
  k.stop = () => { k.on = false; };
  // 足をつける高さ。みこしの上なら台の高さ
  k.deck = (c, base) => k.on && c.z >= k.z - UP - 14 && Math.hypot(c.x - k.x, c.y - k.y) < R ? Math.max(base, k.z) : base;
  k.rides = (c) => k.on && c.dead <= 0 && !c.air && Math.abs(c.z - k.z) < 26 && Math.hypot(c.x - k.x, c.y - k.y) < R + 4;
  // 1回分進める。どちらかの陣地に着いたら true
  k.tick = (dt) => {
    const riders = slots.filter(k.rides), a = riders.filter((c) => c.team === 1).length, b = riders.length - a, now = a && b ? 3 : a ? 1 : b ? 2 : 0;
    if (now !== who && (now === 1 || now === 2)) fx(["kgo", now]);
    who = now; n = Math.min(PUSHERS, Math.max(a, b));
    for (const c of riders) c.did.ride += dt;
    let v = 0; stuck = false;
    if (who === 1 || who === 2) {
      idle = 0;
      const go = who === 1 ? 1 : -1, mine = gates[who - 1], i = mine.findIndex((v) => v < 1), wall = i < 0 ? 1 : Stage.GATES[i];
      stuck = i >= 0 && far() * go >= wall - 1e-6;
      if (!stuck) { v = (SPEED + MORE * (n - 1)) * road.long / (Stage.mega ? LONG : 2600) * go; if (i >= 0) v = go * Math.min(Math.abs(v), (wall - far() * go) * half() / dt); }   // 関門を通りこさない
      else if ((mine[i] += dt / HOLD * (1 + HELP * (n - 1))) >= 1) { mine[i] = 1; fx(["kgate", who, i]); for (const c of riders) c.did.gate = (c.did.gate || 0) + 1; }
    }
    else if (who === 3) idle = 0;
    else if ((idle += dt) > WAIT) { const d = half() - at; v = Math.abs(d) < BACK * dt ? 0 : Math.sign(d) * BACK; }
    if (v) {
      const x = k.x, y = k.y, z = k.z; at = Math.max(0, Math.min(road.long, at + v * dt)); place();
      for (const c of riders) { shift(c, k.x - x, k.y - y, k.z - z); if (c.team === who) c.did.haul = (c.did.haul || 0) + Math.hypot(k.x - x, k.y - y); }
    }
    if (who === 1) best[0] = Math.max(best[0], far()); if (who === 2) best[1] = Math.max(best[1], -far());
    return best.some((f) => f >= 1);
  };
  const score = () => best.map((f) => Math.floor(Math.max(0, Math.min(1, f)) * 1000) / 10);
  k.result = () => {
    const [a, b] = score(), r = ratio();
    return [a, b, "koshi", a !== b ? (a > b ? 1 : 2) : r[0] >= r[1] ? 1 : 2];
  };
  // team が押されている深さ（0〜1）
  k.danger = (team) => k.on ? Math.max(0, team === 1 ? -far() : far()) : 0;
  k.view = () => k.on ? { x: +k.x.toFixed(1), y: +k.y.toFixed(1), z: +k.z.toFixed(1), aim: +k.aim.toFixed(2), far: +far().toFixed(3), score: score(), who, n, stuck, gates: gates.map((l) => l.map((v) => +v.toFixed(2))) } : null;
  return k;
};
