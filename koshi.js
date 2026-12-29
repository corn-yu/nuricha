// コーンみこし：真ん中のみこしに自分のチームだけが乗ると、決まった道を相手の陣地へ進む
// 相手の陣地まで運べば勝ち。時間切れなら、いちばん遠くまで運べた方の勝ち（同じなら、広く塗った方）
const R = 52, UP = 22;             // 台の半径と高さ
const SPEED = 19, MORE = 5;        // 1人で押す速さと、1人ふえるごとに足す速さ
const HEAVY = 0.55, RETURN = 1.9;  // 相手の陣地に近いほど重くなる割合と、真ん中まで取り返すときの速さの倍率
const WAIT = 5, BACK = 16;         // だれも乗らないと、WAIT 秒後から真ん中へもどる

module.exports = ({ Stage, slots, fx, ratio, ground, shift }) => {
  const k = { on: false, x: 0, y: 0, z: 0, aim: 0 };
  let road = null, at = 0, idle = 0, who = 0, n = 0, best = [0, 0];
  const half = () => road.long / 2, far = () => (at - half()) / half();   // -1＝もちたぴの陣地、1＝こーんの陣地
  function place() {
    const p = Stage.along(road, at); k.x = p.x; k.y = p.y; k.aim = p.aim; k.z = ground(p.x, p.y) + UP;
  }
  k.begin = () => {
    road = Stage.road(); at = half(); idle = 0; who = n = 0; best = [0, 0]; k.on = true; place();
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
    who = now; n = Math.max(a, b);
    for (const c of riders) c.did.ride += dt;
    let v = 0;
    if (who === 1 || who === 2) { idle = 0; const go = who === 1 ? 1 : -1, deep = far() * go; v = (SPEED + MORE * (n - 1)) * road.long / 2600 * go * (deep < 0 ? RETURN : 1 - HEAVY * deep); }
    else if (who === 3) idle = 0;
    else if ((idle += dt) > WAIT) { const d = half() - at; v = Math.abs(d) < BACK * dt ? 0 : Math.sign(d) * BACK; }
    if (v) {
      const x = k.x, y = k.y, z = k.z; at = Math.max(0, Math.min(road.long, at + v * dt)); place();
      for (const c of riders) shift(c, k.x - x, k.y - y, k.z - z);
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
  k.view = () => k.on ? { x: +k.x.toFixed(1), y: +k.y.toFixed(1), z: +k.z.toFixed(1), aim: +k.aim.toFixed(2), far: +far().toFixed(3), score: score(), who, n } : null;
  return k;
};
