// おだんごあつめ：落ちているおだんごを拾い、自分の陣地まで運ぶ。やられると、持っていた分を全部落とす
// 先に GOAL こ届けるか、時間切れのときに多い方の勝ち。同じ数なら、広く塗った方の勝ち
const GOAL = 90, CAP = 5, NEAR = 26, HOME = 95, GOLD = 3;   // CAP=これだけ持ったら、もう拾えない / GOLD=金のおだんごの数え方

module.exports = ({ W, H, Stage, BASE, slots, rand, fx, ratio, reach, ground }) => {
  const d = { on: false, score: [0, 0], list: [] };
  let id = 1, wait = 0, gold = 0;
  const good = (x, y) => !Stage.outside(x, y, 24) && !Stage.blocked(x, y, ground(x, y), 20) && reach(x, y);
  const put = (x, y, n) => d.list.push({ id: id++, x, y, z: ground(x, y), n });
  // 右と左で不公平にならないように、点対称の場所へ2こずつ出す
  function pair() {
    for (let i = 0; i < 60; i++) {
      const x = rand(W * 0.24, W * 0.5), y = rand(50, H - 50);
      if (!good(x, y) || !good(W - x, H - y)) continue;
      put(x, y, 1); put(W - x, H - y, 1); return;
    }
  }
  function shine() {                                           // 金のおだんごは、まん中のあたりに1つ
    for (let i = 0; i < 60; i++) {
      const x = W / 2 + rand(-40, 40), y = rand(H * 0.2, H * 0.8);
      if (good(x, y)) { put(x, y, GOLD); fx(["dgold", Math.round(x), Math.round(y)]); return; }
    }
  }
  d.begin = () => {
    Object.assign(d, { on: true, score: [0, 0], list: [] }); wait = 3; gold = 25;
    for (const c of slots) c.hold = 0;
    for (let i = 0; i < 5; i++) pair();
  };
  d.stop = () => { d.on = false; d.list = []; for (const c of slots) c.hold = 0; };
  d.slow = (c) => d.on ? 1 - 0.04 * (c.hold || 0) : 1;
  d.drop = (c) => {
    if (!d.on || !c.hold) return;
    fx(["ddrop", slots.indexOf(c), c.hold]);
    for (let i = 0; i < c.hold; i++) {
      let x = c.x, y = c.y;
      for (let k = 0; k < 12; k++) {
        const a = rand(0, 7), r = rand(12, 46), px = c.x + Math.cos(a) * r, py = c.y + Math.sin(a) * r;
        if (good(px, py)) { x = px; y = py; break; }
      }
      if (!good(x, y)) { x = W / 2; y = H / 2; for (let k = 0; k < 60 && !good(x, y); k++) { x = W / 2 + rand(-150, 150); y = rand(50, H - 50); } }   // 外へ落ちたら、まん中へもどす
      put(x, y, 1);
    }
    c.hold = 0;
  };
  // 1回分進める。GOAL に届いたら true
  d.tick = (dt) => {
    if ((wait -= dt) <= 0) { wait = 3; if (d.list.length < 9) pair(); }
    if ((gold -= dt) <= 0) { gold = 30; if (!d.list.some((o) => o.n > 1)) shine(); }
    for (const c of slots) {
      if (c.dead > 0) continue;
      d.list = d.list.filter((o) => {
        if (c.hold >= CAP || Math.abs(c.z - o.z) > 50 || Math.hypot(c.x - o.x, c.y - o.y) > NEAR) return true;
        c.hold += o.n; c.did.pick = (c.did.pick || 0) + o.n; fx(["dpick", slots.indexOf(c), o.n]); return false;
      });
      if (c.hold && Math.hypot(c.x - BASE[c.team].x, c.y - BASE[c.team].y) < HOME) {
        d.score[c.team - 1] += c.hold; c.did.dango = (c.did.dango || 0) + c.hold;
        fx(["dbank", slots.indexOf(c), c.hold]); c.hold = 0;
      }
    }
    return d.score.some((n) => n >= GOAL);
  };
  d.result = () => {
    const [a, b] = d.score, r = ratio();
    return [a, b, "dango", a !== b ? (a > b ? 1 : 2) : r[0] >= r[1] ? 1 : 2];
  };
  // CPU の行き先。"home"＝陣地へ、おだんご＝拾いに、null＝いつもどおり
  d.want = (c, time) => {
    const far = Math.hypot(c.x - BASE[c.team].x, c.y - BASE[c.team].y);
    if (c.hold >= 3 || (c.hold && far / 120 > time - 6)) return "home";
    const free = (o) => !slots.some((m) => m !== c && m.team === c.team && m.dead <= 0 && m.aimed === o.id && Math.hypot(m.x - o.x, m.y - o.y) < Math.hypot(c.x - o.x, c.y - o.y));
    let best = null, at = Infinity;
    for (const o of d.list) { const n = Math.hypot(c.x - o.x, c.y - o.y) / (o.n > 1 ? 1.8 : 1); if (n < at && free(o)) { best = o; at = n; } }
    if (c.hold && (!best || far < at)) return "home";
    c.aimed = best ? best.id : 0;
    return best;
  };
  d.view = () => d.on ? { score: d.score, goal: GOAL, list: d.list.map((o) => [o.id, Math.round(o.x), Math.round(o.y), Math.round(o.z), o.n]), hold: slots.map((c) => c.hold || 0) } : null;
  return d;
};
