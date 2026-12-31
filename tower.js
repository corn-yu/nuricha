// 協力モード「ぬりぬりタワー」：すすのおばけと戦いながら、10階までのぼる
// game.js が試合の道具（撃つ・塗る・動かすなど）を g で渡す。敵は g.foes に入り、キャラと同じ形なので武器がそのまま当たる
const FLOORS = 10, PICK = 20, STRAW = 2.1;
// 敵の種類：hp 体力 / speed 足 / bite さわったときのダメージ / big 体の大きさ
const KIND = [
  { hp: 35, speed: 0.72, bite: 16, big: 0 },                   // 0 すすっこ：追いかけてくる
  { hp: 55, speed: 0.5, bite: 0, big: 0 },                     // 1 すすでっぽう：はなれて撃つ
  { hp: 220, speed: 0.42, bite: 26, big: 14 },                 // 2 でかすす：近づくと地面をたたく
  { hp: 24, speed: 0.95, bite: 0, big: 0 },                    // 3 ばくだんすす：そばで爆発する
  { hp: 480, speed: 0, bite: 0, big: 16 },                     // 4 すすの巣：すすっこを生む
  { hp: 3000, speed: 0.36, bite: 30, big: 36 },                // 5 大すす（5階のボス）
  { hp: 3300, speed: 0.36, bite: 34, big: 42 },                // 6 すすの王さま（10階のボス）
  { hp: 2500, speed: 0.3, bite: 26, big: 28 },                 // 7 はねすす（5階のボス）：高くとんで、上から落ちてくる
  { hp: 1500, speed: 0.5, bite: 24, big: 24 },                 // 8 ふたごすす（5階のボス）：とっしんする方と、撃つ方の2体
  { hp: 70, speed: 0.92, bite: 0, big: 0 },                    // 9 金のすす：にげる
];
const HARD = [{ hp: 0.7, dmg: 0.6, pay: 0.7 }, { hp: 1, dmg: 1, pay: 1 }, { hp: 1.4, dmg: 1.4, pay: 1.4 }];   // よわい / ふつう / つよい
const BOSS = { boss: 5, hopper: 7, twins: 8 };                  // 5階のボスは、部屋で選べる
const TILE = 130, TX = Math.ceil;                              // くずれる床・すすの波の、1枚の大きさ
// 部屋をクリアするともらえる強化。塔の中だけで効き、何枚でも重なる。数字は1枚の効き目
const BOOST = { attack: 0.2, hp: 0.25, heal: 0.4, speed: 0.1, rate: 0.15, tea: 0.3, paint: 0.15, sp: 0.4 };
const PLAIN = [...Object.keys(BOOST), "guard", "life"];
// 遊び方が変わる、ハデな強化。どの階でも、3つの部屋のうち2つにはこれが出る。中身は powers() など
const HADE = ["split", "homing", "giant", "bounce", "orb", "stomp", "leap", "meteor", "thorn", "drain", "boom", "awake"];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

module.exports = (g) => {
  const { slots, foes, DT, rand } = g;
  let T = null, nextFoe = 1, maps = new Map();
  const climbers = () => slots.filter((c) => c.team === T.side && c.player);
  const alive = () => [...climbers(), ...pals()].filter((c) => c.dead <= 0);
  const pals = () => slots.filter((c) => c.pal && !c.player);     // 1人でのぼるときに付いてくるCPU。強化は、のぼっている人と同じ
  const chips = (c, k) => (T && !c.foe && T.chips.get(c.player || (c.pal ? climbers()[0]?.player : 0))?.[k]) || 0;

  function begin(side, level, guard) {
    T = { guard: !!guard, core: null, side, dark: 3 - side, level, hard: HARD[level], floor: 0, phase: "fight", lives: 0, chips: new Map(), waiting: new Set(), votes: new Map(), earned: 0, chip: null, rooms: plan() };
    T.lives = 2 + climbers().length;
    for (const c of slots) c.gauge = 0;
    hall(guard ? g.HALL + 5 : g.HALL + 1); if (guard) { build(); T.rooms = waves(); } choice();
  }
  // ---- もちまもり ----
  // 巨大な鏡もち。敵の弾や体当たりが、キャラと同じように当たる
  function build() {
    const hp = 1900 * (0.86 + 0.14 * Math.max(1, climbers().length)) / (0.6 + 0.4 * T.hard.dmg), x = g.W / 2, y = g.H / 2;
    T.core = { core: true, team: T.side, x, y, z: g.ground(x, y), hp, max: hp, big: 42, dead: 0, safe: 0, i: 0, roll: 0, dive: false, soft: 0, b: { hp: hp / 100 } };
  }
  // 波ごとの、選べる強化。はじめと5の倍数の前は、3つともハデなもの
  const waves = () => Array.from({ length: FLOORS }, (_, i) => shuffle([...shuffle([...HADE]).slice(0, i % 5 ? 2 : 3), ...(i % 5 ? shuffle(PLAIN.filter((k) => k !== "life")).slice(0, 1) : [])]).map((k) => ["guard", k]));
  function wave() {
    T.phase = "fight"; T.goal = "guard"; T.chip = null; T.waiting.clear(); T.got = 0; T.sent = 0; T.spawn = 2; T.zone = T.tiles = null; T.bonus = 0; g.time = 120;
    T.boss = T.floor === FLOORS ? 6 : T.floor === 5 ? [5, 7, 8][Math.random() * 3 | 0] : 0;
    T.need = Math.round((9 + T.floor * 3) * (0.9 + 0.1 * climbers().length)) + (T.boss === 8 ? 2 : T.boss ? 1 : 0);
    if (T.boss) for (let i = 0; i < (T.boss === 8 ? 2 : 1); i++) { add(T.boss, 0, gate()); foes.at(-1).i = i; foes.at(-1).hp = foes.at(-1).max *= 0.7; T.sent++; }
  }
  // 敵が出てくる、道のはし
  function gate() {
    for (let i = 0; i < 30; i++) { const a = (Math.random() * 4 | 0) * Math.PI / 2, x = g.W / 2 + Math.cos(a) * 520 + rand(-50, 50), y = g.H / 2 + Math.sin(a) * 490 + rand(-50, 50); if (!g.Stage.outside(x, y, 34)) return [x, y]; }
    return [g.W / 2 + 500, g.H / 2];
  }
  // 鏡もちがダメージを受けた
  function hurt(amount, who) {
    if (T.phase !== "fight") return false;
    T.core.hp -= amount * (who ? who.b.attack * (who.kind > 4 ? 0.55 : 1) : 1);
    return true;
  }
  // どの階にどんな部屋（お題と報酬）があるかは、のぼる前に全部決まっている。てっぺんは1部屋だけ
  function plan() {
    const gold = [2 + (Math.random() * 2 | 0), 5 + (Math.random() * 4 | 0)];
    return Array.from({ length: FLOORS }, (_, i) => {
      if (i === FLOORS - 1) return [["boss", "top"]];
      const goals = shuffle(["hunt", "paint", "nest", "hold", "quake", "run"]), gifts = shuffle([...shuffle([...HADE]).slice(0, 2), PLAIN[Math.random() * PLAIN.length | 0]]);
      const rooms = [0, 1, 2].map((n) => [(i + 1) % 5 ? goals[n] : ["boss", "hopper", "twins"][n], gifts[n]]);
      if (i === gold[0] || i === gold[1]) { const k = rooms.findIndex((r) => PLAIN.includes(r[1])); rooms[k][0] = "gold"; }   // 宝の部屋。強化はひかえめなかわりに、たくさんかせげる
      return rooms;
    });
  }
  function hall(stage) {
    foes.length = 0; maps.clear();
    g.prepare(stage, { tower: T.side, floor: T.floor || 1 });
    for (const c of slots) c.pal = false;
    if (T.guard) for (const c of slots) c.pal = c.team === T.side && !c.player;   // もちまもりは、いつも4人
    else if (climbers().length === 1) slots.find((c) => c.team === T.side && !c.player).pal = true;
    for (const c of slots) {
      g.respawn(c); c.wet = c.leapt = 0;
      if (c.team !== T.side || (!c.player && !c.pal)) c.dead = 1e9;
    }
  }
  // 次の階の部屋を、みんなで選ぶ（多数決）
  function choice() {
    T.floor++; T.phase = "pick"; T.zone = null; T.votes.clear(); T.waiting.clear(); g.time = T.guard ? 14 : PICK;
    if (T.guard) { T.core.hp = Math.min(T.core.max, T.core.hp + (T.floor > 1 ? T.core.max * 0.2 : 0)); for (const c of slots) if (c.pal && c.dead > 0) g.respawn(c); }
    for (const c of climbers()) {
      if (c.dead > 0) g.respawn(c);
      T.waiting.add(c.player); g.send(c.player, { type: "pick", floor: T.floor, rooms: T.rooms[T.floor - 1], got: T.chip, also: T.also || undefined });
    }
  }
  function next() {
    const n = climbers().length;
    const rooms = T.rooms[T.floor - 1], count = rooms.map((_, i) => [...T.votes.values()].filter((v) => v === i).length);
    [T.goal, T.chip] = shuffle(rooms.filter((_, i) => count[i] === Math.max(...count)))[0];   // 同じ票数ならくじびき
    T.phase = "fight"; T.waiting.clear(); T.got = 0; T.spawn = 1; T.zone = null; T.check = 0; T.tiles = null; T.bonus = 0;
    T.boss = T.floor === FLOORS ? 6 : BOSS[T.goal] || 0; if (T.boss) T.goal = "boss";
    hall(T.goal === "boss" ? g.HALL + 2 : T.goal === "run" ? g.HALL + 3 : T.goal === "quake" ? g.HALL : g.HALL + [0, 1, 4][T.floor % 3]);
    g.time = { boss: 180, gold: 40, run: 75, quake: 60 }[T.goal] || 100;
    if (T.goal === "quake" || T.goal === "run" || T.boss === 6) lay();
    if (T.goal === "quake") T.need = 35;
    if (T.goal === "gold") { T.need = 5 + n; for (let i = 0; i < T.need; i++) add(9, 150); }
    if (T.goal === "run") {                                    // 波は、通り道にそって追いかけてくる
      const s = T.side === 1 ? -1 : 1, off = g.Stage.current.tower, y = g.H / 2;
      T.need = 100; T.wave = -8; T.zone = [g.W / 2 - s * off, y, 90]; T.from = g.route(g.W / 2 + s * off, y); T.long = T.from[g.navAt(T.zone[0], y)]; T.to = g.route(T.zone[0], y);
      for (const t of T.tiles) t.far = T.from[g.navAt(t.x, t.y)];
    }
    if (T.goal === "hunt") T.need = Math.round((10 + T.floor * 2) * (0.6 + 0.4 * n));
    if (T.goal === "paint") T.need = Math.min(70, 40 + n * 5 + T.floor);
    if (T.goal === "hold") { T.need = 25; const [x, y] = place(150); T.zone = [Math.round(x), Math.round(y), 105]; }
    if (T.goal === "nest") { T.need = 3 + (T.floor > 5 ? 1 : 0) + (n > 2 ? 1 : 0); for (let i = 0; i < T.need; i++) add(4, 200); }
    if (T.goal === "boss") { T.need = T.boss === 8 ? 2 : 1; for (let i = 0; i < T.need; i++) { add(T.boss, T.boss === 8 ? 300 : 380); foes.at(-1).i = i; } }
  }

  // ---- くずれる床と、すすの波 ----
  // 床を四角に分けて、s＝0 ふつう / 1 もうすぐ / 2 すすの沼（落ちるとダメージ）を覚えておく
  function lay() {
    T.tiles = []; T.wide = TX(g.W / TILE);
    for (let i = 0; i < T.wide * TX(g.H / TILE); i++) {
      const x = (i % T.wide + 0.5) * TILE, y = ((i / T.wide | 0) + 0.5) * TILE;
      if ([0, 1, 2, 3, 4].some((k) => !g.Stage.outside(x + [0, 1, -1, 1, -1][k] * TILE * 0.3, y + [0, 1, 1, -1, -1][k] * TILE * 0.3))) T.tiles.push({ i, x, y, s: 0, t: 0, far: 0 });
    }
    T.shake = 2.5;
  }
  const tileAt = (x, y) => { const i = (y / TILE | 0) * T.wide + (x / TILE | 0); return T.tiles?.find((t) => t.i === i); };
  // いちばん近い、立てる床。波の階では、波より先の道にする
  function safeSpot(c) {
    let best = null, far = Infinity;
    for (const t of T.tiles) if (!t.s && !g.inWall(t.x, t.y, 20) && !g.Stage.outside(t.x, t.y, 20) && (T.goal !== "run" || t.far > T.wave + 9)) {
      const d = T.goal === "run" ? t.far : Math.hypot(t.x - c.x, t.y - c.y); if (d < far) { far = d; best = t; }
    }
    return best;
  }
  function crumble() {
    if (T.goal === "run") {
      T.wave += DT * (3.4 + 0.2 * Math.min(T.floor, 9) + T.level * 0.4);   // 1秒に何升進むか（1升は26）
      for (const t of T.tiles) if (t.far >= 0) t.s = t.far < T.wave ? 2 : t.far < T.wave + 6 ? 1 : 0;
      let best = 0; for (const c of alive()) if (c.player || c.pal) best = Math.max(best, T.from[g.navAt(c.x, c.y)] || 0);
      T.lead = best; T.got = Math.max(T.got, Math.min(99, best / T.long * 100));
      if (climbers().some((c) => c.dead <= 0 && Math.hypot(c.x - T.zone[0], c.y - T.zone[1]) < T.zone[2])) T.got = 100;
    } else {
      for (const t of T.tiles) if (t.s && (t.t -= DT) <= 0) { t.s = t.s === 1 ? 2 : 0; t.t = 3.4; }
      const king = T.boss === 6, on = !king || foes.some((f) => f.kind === 6 && f.hp < f.max * 0.6);
      if (on && (T.shake -= DT) <= 0) {
        T.shake = king ? 5.5 : Math.max(4.2, 5.2 - T.floor * 0.1);
        const ok = shuffle(T.tiles.filter((t) => !t.s)), n = Math.round(T.tiles.length * (king ? 0.24 : Math.min(0.5, 0.34 + T.floor * 0.015)));
        const under_ = alive().map((c) => tileAt(c.x, c.y)).filter((t) => t && !t.s);   // 立っている所は、かならずくずれる
        for (const t of [...new Set([...under_, ...ok])].slice(0, n)) { t.s = 1; t.t = 1.5; }
      }
      if (T.goal === "quake") T.got += DT;
    }
    for (const c of alive()) {
      if (!c.onFloor || c.air || c.safe > 0 && T.goal !== "run" || c.z > g.ground(c.x, c.y) + 8 || tileAt(c.x, c.y)?.s !== 2) continue;
      const to = safeSpot(c); g.fx.push(["puff", c.x | 0, c.y | 0, 6]);
      c.safe = 0; c.roll = 0; g.damage(c, 34, T.dark, null);
      if (c.dead <= 0 && to) Object.assign(c, { x: to.x, y: to.y, z: g.ground(to.x, to.y) + 40, vx: 0, vy: 0, vz: 0, onFloor: false, goal: null, route: null, safe: 1.2 });
    }
  }
  // だれからも far 以上はなれた、床のある場所
  function place(far) {
    let x = g.W / 2, y = g.H / 2;
    if (T.goal === "run") {                                    // にげる階：先頭の人の、少し先
      const ok = T.tiles.filter((t) => t.far > (T.lead || 0) + 9 && t.far < (T.lead || 0) + 36 && !g.inWall(t.x, t.y, 30));
      if (ok.length) { const t = ok[Math.random() * ok.length | 0]; return [t.x, t.y]; }
      return [T.zone[0], T.zone[1]];
    }
    for (let i = 0; i < 80; i++) {
      x = g.W / 2 + rand(-500, 500); y = g.H / 2 + rand(-500, 500);   // 広間は真ん中にある
      if (!g.Stage.outside(x, y, 45) && !g.inWall(x, y, 30) && climbers().every((c) => Math.hypot(c.x - x, c.y - y) > far) &&
        foes.every((f) => f.kind !== 4 || Math.hypot(f.x - x, f.y - y) > 170)) break;
    }
    return [x, y];
  }
  function add(kind, far, at) {
    const k = KIND[kind], n = climbers().length, up = T.floor - 1, [x, y] = at || place(far);
    const hp = k.hp * T.hard.hp * (1 + 0.16 * up + 0.035 * up * up) * (kind > 4 && n === 1 ? 0.75 : kind > 3 ? 0.55 + 0.45 * n : 1);
    foes.push({ foe: true, id: nextFoe++, kind, team: T.dark, i: 0, x, y, z: g.ground(x, y), hp, max: hp, big: k.big, weapon: 0, cool: rand(1, 2), step: 0, wind: 0, bite: 0, soot: 0, turn: 0,
      dead: 0, safe: kind > 3 ? 0 : 0.6, dive: false, roll: 0, ran: 0, lit: 0, soft: 0, charge: 0, held: false, aim: 0, pitch: 0, vx: 0, vy: 0, vz: 0, air: null, jump: false, onFloor: true,
      gauge: 0, streak: 0, awake: false, did: { paint: 0, ko: 0 },
      b: { attack: T.hard.dmg * (1 + 0.1 * up), hp: 1, heal: 1, sp: 0, speed: k.speed, rate: 1, tea: 1, paint: 1 } });
  }
  function pickKind() {
    const r = Math.random(), f = T.floor;
    return f >= 4 && r < 0.12 ? 2 : f >= 3 && r < 0.28 ? 3 : f >= 2 && r < 0.52 ? 1 : 0;
  }

  // ---- 敵の動き ----
  // かべのうしろにいる相手へは、game.js の道さがしで近づく
  function steer(f, t) {
    if ((f.turn -= DT) > 0) return f.way;
    f.turn = 0.25;
    const dx = t.x - f.x, dy = t.y - f.y, d = Math.hypot(dx, dy) || 1;
    let clear = true;
    for (let s = 20; s < Math.min(d, 260) && clear; s += 20) clear = !g.blocked(f.x + dx * s / d, f.y + dy * s / d, f.z, 13);
    if (clear) return f.way = [dx / d, dy / d];
    let m = maps.get(t);
    if (!m || m.at - g.time > 0.6 || m.at < g.time) maps.set(t, m = { at: g.time, dist: g.route(t.x, t.y) });
    const w = g.follow(f, m.dist) || [dx, dy], l = Math.hypot(...w) || 1;
    return f.way = [w[0] / l, w[1] / l];
  }
  const shot = (f, aim, pitch, o) => g.shoot({ ...f, aim, pitch }, { spread: 0.05, ...o }, f);
  const slam = (f, blast, power) => { g.explode({ blast, power, team: f.team, who: f }, f.x, f.y); };
  function act(f) {
    if (f.leap) return fly(f);
    f.cool -= DT; f.bite -= DT; f.lit -= DT; f.soft -= DT; f.ran -= DT; f.safe -= DT; f.soot -= DT;
    if (f.kind === 4) {
      if (f.cool <= 0) { f.cool = 5.5; if (foes.length < cap() + 3) for (let i = 0; i < 2; i++) add(0, 0, [f.x + rand(-20, 20), f.y + rand(-20, 20)]); }
      return;
    }
    let t = null, d = Infinity;
    for (const c of alive()) {
      const far = Math.hypot(c.x - f.x, c.y - f.y) + (c.dive && g.under(c) === c.team ? 200 : 0);   // 溶けている人には気づきにくい
      if (far < d) { t = c; d = far; }
    }
    if (T.guard && (d > (f.kind === 1 ? 210 : 95) || f.kind === 3)) { t = T.core; d = Math.max(0, Math.hypot(t.x - f.x, t.y - f.y) - t.big); }   // ふだんは鏡もちへ向かい、そばの人にはかみつく
    if (!t) return;
    if (f.kind === 9) return flee(f, t, d);
    if (f.dash > 0) {                                          // とっしん
      f.dash -= DT; const s = f.b.speed; f.b.speed = 3.1; g.move(f, Math.cos(f.aim), Math.sin(f.aim)); f.b.speed = s; g.paint(f.x, f.y, 30, f.team);
      for (const c of alive()) if (f.bite <= 0 && Math.hypot(c.x - f.x, c.y - f.y) < 26 + f.big && Math.abs(c.z - f.z) < 30 + f.big) { f.bite = 0.8; g.damage(c, 34, f.team, f); }
      f.bite -= 0; return;
    }
    if (f.wind > 0) {                                          // ためてから攻撃（この間によけられる）
      f.wind -= DT;
      if (f.wind > 0) return;
      if (f.kind === 7) { const n = Math.min(1, 420 / (d || 1)); let x = f.x + (t.x - f.x) * n, y = f.y + (t.y - f.y) * n; for (let i = 0; i < 9 && (g.inWall(x, y, 34) || g.Stage.outside(x, y, 34)); i++) { x += (g.W / 2 - x) * 0.15; y += (g.H / 2 - y) * 0.15; } f.leap = { x: f.x, y: f.y, tx: x, ty: y, t: 0 }; return; }
      if (f.kind === 8 && !f.i) { f.dash = 0.75; return; }
      if (f.kind === 3) { f.hp = 0; slam(f, 58, 0.45); return; }
      slam(f, f.kind === 2 ? 62 : 115, f.kind === 2 ? 0.35 : 0.42); return;
    }
    f.aim = Math.atan2(t.y - f.y, t.x - f.x);
    let [dx, dy] = steer(f, t);
    if (f.kind === 1) {
      if (d < 130) { dx = -dx; dy = -dy; } else if (d < 210) { [dx, dy] = [-dy * 0.6, dx * 0.6]; }
      if (f.cool <= 0 && d < 270) { f.cool = 1.5; const b = { v: 330, g: 480 }; shot(f, f.aim, g.solve(d, t.z - f.z - 4, b), { ...b, dmg: 13, paint: 20, trail: 8, size: 7 }); }
    }
    if (f.kind === 3 && d < 42) f.wind = 0.6;
    if (f.kind === 2 && f.cool <= 0 && d < 75) { f.cool = 3; f.wind = 0.8; }
    if (f.kind > 4) boss(f, t, d);
    for (const o of foes) {                                    // 重なりすぎないように、はなれる
      const gap = 22 + f.big + o.big, ox = f.x - o.x, oy = f.y - o.y, od = Math.hypot(ox, oy);
      if (o !== f && od < gap && od > 0.1) { dx += ox / od * 0.7; dy += oy / od * 0.7; }
    }
    if (d > 16 + f.big + (t.core ? -4 : 0)) g.move(f, dx, dy);
    if (f.soot <= 0) { f.soot = 0.3; g.paint(f.x, f.y, 11 + f.big * 0.6, f.team); }
    if (KIND[f.kind].bite && f.bite <= 0 && Math.hypot(t.x - f.x, t.y - f.y) < 24 + f.big + (t.big || 0) && Math.abs(t.z - f.z) < 30 + f.big) { f.bite = 0.9; g.damage(t, KIND[f.kind].bite, f.team, f); }
  }
  // はねすす：空へとんで、ねらった所へ落ちる
  function fly(f) {
    const l = f.leap; l.t = Math.min(1, l.t + DT / 0.95); f.x = l.x + (l.tx - l.x) * l.t; f.y = l.y + (l.ty - l.y) * l.t; f.z = g.ground(f.x, f.y) + Math.sin(l.t * Math.PI) * 230;
    if (l.t < 1) return;
    f.leap = null; f.z = g.ground(f.x, f.y); f.vz = 0; slam(f, 120, 0.42); f.cool = f.hp < f.max / 2 && f.step % 3 ? 0.15 : 1.5;   // 怒ると、3回つづけてとぶ
    for (let i = 0; i < 8; i++) shot(f, i / 8 * Math.PI * 2, 0.2, { v: 230, g: 420, dmg: 12, paint: 22, trail: 10, size: 8 });
  }
  // 金のすす：近い人から遠い方へにげる
  function flee(f, t, d) {
    if ((f.turn -= DT) <= 0 || !f.way || g.inWall(f.x + f.way[0] * 30, f.y + f.way[1] * 30, 14)) {
      f.turn = rand(0.5, 0.9); let far = -Infinity;
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + f.id, x = f.x + Math.cos(a) * 90, y = f.y + Math.sin(a) * 90; if (g.inWall(x, y, 16) || g.inWall(f.x + Math.cos(a) * 45, f.y + Math.sin(a) * 45, 16)) continue; let v = rand(0, 25); for (const c of alive()) v += Math.min(260, Math.hypot(c.x - x, c.y - y)); if (v > far) { far = v; f.way = [Math.cos(a), Math.sin(a)]; } }
    }
    f.aim = Math.atan2((f.way || [1, 0])[1], (f.way || [1, 0])[0]);
    if (d < 300 && f.way) g.move(f, ...f.way);
  }
  function boss(f, t, d) {
    if (f.cool > 0) return;
    if (f.kind === 7) { f.step++; f.wind = f.hp < f.max / 2 ? 0.45 : 0.8; return; }
    if (f.kind === 8) {                                        // かたほうがたおれると、のこりが怒る
      const alone = foes.filter((o) => o.kind === 8).length < 2; f.cool = alone ? 1.5 : 2.6; f.step++;
      if (alone && f.step % 2) f.i = 1 - f.i;
      if (!f.i) { f.wind = 0.7; f.aim = Math.atan2(t.y - f.y, t.x - f.x); }
      else for (let i = -3; i <= 3; i++) shot(f, f.aim + i * 0.17, 0.1, { v: 330, g: 300, dmg: 13, paint: 22, trail: 10, size: 8 });
      return;
    }
    const king = f.kind === 6, angry = f.hp < f.max / 2;
    f.cool = (king ? 2.3 : 2.8) * (angry ? 0.75 : 1);
    const what = d < 130 && f.step % 2 ? 2 : f.step % (king ? 4 : 3); f.step++;
    if (what === 0) { const n = king ? 14 : 10; for (let i = 0; i < n; i++) shot(f, i / n * Math.PI * 2 + f.step, 0.12, { v: 250, g: 300, dmg: 15, paint: 24, trail: 10, size: 9 }); }
    else if (what === 1) { if (foes.length < 5 + climbers().length * 2) for (let i = 0; i < 1 + climbers().length; i++) add(king && i % 2 ? 1 + (Math.random() * 2 | 0) * 2 : 0, 160); }
    else if (what === 2) f.wind = 0.9;
    else for (const c of alive()) for (let i = 0; i < 2; i++) g.falls.push({ x: c.x + (i ? rand(-130, 130) : 0), y: c.y + (i ? rand(-130, 130) : 0), t: 1.5 + i * 0.4, team: f.team, power: 0.4, who: f });
  }
  const cap = () => Math.min(16, 4 + climbers().length * 2 + (T.floor >> 1));

  // ---- ハデな強化 ----
  const nearest = (x, y, far, but) => { let best = null; for (const f of foes) if (f !== but && f.hp > 0) { const d = Math.hypot(f.x - x, f.y - y) - f.big; if (d < far) { far = d; best = f; } } return best; };
  const orbit = (c, i, n) => { const a = -g.time * 3.2 + i / n * Math.PI * 2; return [c.x + Math.cos(a) * 58, c.y + Math.sin(a) * 58, c.z + 18]; };
  const balls = (c) => { const n = chips(c, "orb"); return n ? Math.min(6, n + 1) : 0; };
  function powers() {
    for (const c of alive()) {
      c.stompT -= DT; c.thornT -= DT; c.bounceT -= DT;
      const stomp = chips(c, "stomp"), leap = chips(c, "leap"), rain = chips(c, "meteor"), n = balls(c);
      if (!c.onFloor && !c.air) c.up = (c.up || 0) + DT;
      else { if (stomp && c.up > 0.3 && !(c.stompT > 0)) { c.stompT = 0.7; g.explode({ blast: 52 + 13 * stomp, power: 0.32 + 0.16 * stomp, team: c.team, who: c, by: c }, c.x, c.y); } c.up = 0; }
      if (c.dive && g.under(c) === c.team) c.wet = (c.wet || 0) + DT;
      else { if (leap && c.wet > 0.5) for (let i = 0, m = 8 + 2 * Math.min(leap, 4); i < m; i++) shot2(c, c.x, c.y, i / m * Math.PI * 2, 0.15, { v: 340, g: 620, dmg: 13 + 5 * leap, paint: 24, trail: 9, size: 8 }); c.wet = 0; }
      if (n) for (let i = 0; i < n; i++) { const [x, y, z] = orbit(c, i, n); for (const f of [...foes]) if (f.hp > 0 && !(f.orbT > g.time - 0.4 && f.orbT <= g.time + 0.4) && Math.hypot(f.x - x, f.y - y) < 20 + f.big && Math.abs(f.z + f.big + 15 - z) < 34 + f.big) { f.orbT = g.time; g.damage(f, 13 + 4 * chips(c, "orb"), c.team, c); } }
      if (rain && (c.rainT = (c.rainT || 0) + DT) > 6.5 / (0.6 + 0.4 * rain)) { const f = nearest(c.x, c.y, 460); if (f) { c.rainT = 0; g.falls.push({ x: f.x, y: f.y, t: 0.9, team: c.team, power: 0.55 + 0.1 * rain, who: c }); } }
    }
  }
  // だれかの場所からでなく、(x, y) から撃つ
  const shot2 = (c, x, y, aim, pitch, o) => g.shoot({ ...c, x, y, aim, pitch }, { spread: 0.03, ...o }, c);
  // こうげきしたとき：左右へも弾が出る。つぎを撃つまでが長い武器ほど、強い弾になる
  function fired(c, a) {
    const n = Math.min(3, chips(c, "split")); if (!n || c.foe) return;
    const o = { v: 700, g: 900, hold: 0.3, dmg: a.kind === 2 ? 20 : Math.max(4, Math.min(26, (a.cool || 0.3) * 40)), paint: 18, trail: 8, size: 6 };
    for (let i = 1; i <= n; i++) for (const k of [-1, 1]) shot2(c, c.x, c.y, c.aim + 0.2 * i * k, Math.max(-0.1, Math.min(0.12, c.pitch)), o);
  }
  // 撃つ弾そのものを変える
  function fit(o, c) {
    const big = chips(c, "giant"), home = chips(c, "homing"); if (!big && !home) return o;
    return { ...o, size: o.size * (1 + 0.35 * big), dmg: o.dmg * (1 + 0.18 * big), paint: o.paint * (1 + 0.2 * big), ...(o.blast ? { blast: o.blast * (1 + 0.15 * big) } : {}), home: (o.home || 0) + (o.blast ? 0 : 2.4 * home) };
  }
  // ダメージが入ったとき：敵からは弾がはね、自分からはトゲが飛ぶ
  function struck(c, who) {
    if (c.foe) {
      const n = who && !who.foe ? chips(who, "bounce") : 0; if (!n || who.bounceT > 0) return;
      const t = nearest(c.x, c.y, 230, c); if (!t) return;
      who.bounceT = 0.22; const a = Math.atan2(t.y - c.y, t.x - c.x), out = 30 + c.big;
      shot2(who, c.x + Math.cos(a) * out, c.y + Math.sin(a) * out, a, 0.03, { v: 560, g: 200, dmg: 11 + 6 * n, paint: 14, trail: 8, size: 7, home: 5 });
    } else { const n = chips(c, "thorn"); if (n && !(c.thornT > 0)) { c.thornT = 0.9; g.explode({ blast: 58 + 8 * n, power: 0.28 + 0.16 * n, team: c.team, who: c, by: c }, c.x, c.y); } }
  }
  // CPUのなかまの行き先
  function errand(c) {
    if (T.phase !== "fight") return null;
    if (T.goal === "run") return T.zone;
    if (T.goal === "quake") { const t = safeSpot(c); return t && [t.x + (c.i - 1.5) * 12, t.y]; }
    if (T.zone) return [T.zone[0] + Math.cos(c.i * 2) * 40, T.zone[1] + Math.sin(c.i * 2) * 40];
    if (T.goal === "paint") { let p; for (let i = 0; i < 25; i++) { p = place(0); if (g.colorAt(...p) !== T.side) break; } return p; }
    if (T.guard) c = { ...c, x: (c.x + T.core.x * 2) / 3, y: (c.y + T.core.y * 2) / 3 };   // 鏡もちに近い敵から
    if (T.guard && !foes.length) return [T.core.x + Math.cos(c.i * 1.6) * 140, T.core.y + Math.sin(c.i * 1.6) * 140];
    const n = T.goal === "nest" ? foes.filter((f) => f.kind === 4) : foes; let best = null, far = Infinity;
    for (const f of n) { const d = Math.hypot(f.x - c.x, f.y - c.y); if (d < far) { far = d; best = f; } }
    return best ? [best.x, best.y] : null;
  }

  // ---- 進みぐあい ----
  // 1コマ進める。false なら、この階の試合は止まっている
  function tick() {
    if (T.phase === "pick") {
      if (!T.waiting.size || g.time <= 0) { if (T.guard) { for (const id of [...T.waiting]) pick(id, Math.random() * 3 | 0); wave(); } else next(); }
      return true;
    }
    if (T.guard && T.core.hp <= 0) return over(false), false;
    if (T.guard) for (const c of alive()) { const dx = c.x - T.core.x, dy = c.y - T.core.y, d = Math.hypot(dx, dy) || 1; if (d < 62 && c.z < T.core.z + 100) { c.x = T.core.x + dx / d * 62; c.y = T.core.y + dy / d * 62; } }   // 鏡もちは通りぬけられない
    if (g.time <= 0) { if (T.goal === "gold" || T.guard) return clear(), !!T; return over(false), false; }   // 宝の部屋は、時間切れでもクリア
    if (climbers().every((c) => c.dead > 99)) return over(false), false;
    powers();
    for (const f of [...foes]) if (f.hp > 0) act(f);
    for (let i = foes.length - 1; i >= 0; i--) if (foes[i].hp <= 0) foes.splice(i, 1);
    if (T.tiles) crumble();
    if (T.guard) {
      T.got = Math.max(T.got, Math.min(T.need - 1, T.sent - foes.length)); if (T.sent >= T.need && !foes.length) T.got = T.need;   // 自爆した敵も数える
      if ((T.spawn -= DT) <= 0) {
        T.spawn = Math.max(0.7, 2.4 - T.floor * 0.13) / (0.85 + 0.15 * climbers().length);
        if (T.sent < T.need && foes.length < cap() + 4) { const at = gate(), n = Math.min(T.need - T.sent, 1 + (Math.random() < T.floor * 0.07 ? 1 : 0)); for (let i = 0; i < n; i++) { add(pickKind(), 0, [at[0] + i * 16, at[1]]); T.sent++; } }
      }
    } else if (T.goal !== "boss" && T.goal !== "gold" && (T.spawn -= DT) <= 0) {
      T.spawn = Math.max(1.1, (T.goal === "hunt" ? 1.8 : 3.4) - T.floor * 0.12) / (0.7 + 0.3 * climbers().length);
      if (foes.length < cap() * (T.goal === "quake" ? 0.5 : T.goal === "run" ? 0.6 : 1) && (T.goal !== "hunt" || T.got + foes.length < T.need)) {
        const near = T.zone && Math.random() < 0.6 ? 170 : 230;
        add(pickKind(), near);
      }
    }
    if (T.goal === "paint" && (T.check -= DT) <= 0) { T.check = 0.5; T.got = Math.floor(g.ratio()[T.side - 1]); }
    if (T.goal === "hold" && alive().some((c) => Math.hypot(c.x - T.zone[0], c.y - T.zone[1]) < T.zone[2])) T.got += DT;
    if (T.got >= T.need) clear();
    return true;
  }
  function clear() {
    for (const f of foes) g.fx.push(["puff", f.x | 0, f.y | 0, f.big]);
    foes.length = 0; g.wipe(); T.tiles = null; T.zone = null;
    if (T.guard) T.chip = null;
    const pay = T.bonus + Math.round((30 + T.floor * 6 + (T.floor === FLOORS ? 300 : 0)) * T.hard.pay);
    T.earned += pay; g.pay(climbers(), pay);
    if (T.floor === FLOORS) return over(true);
    if (T.guard) return choice();
    if (T.floor === 5) T.lives++;
    give(T.chip); if (T.goal === "gold" && T.got >= T.need) { const k = HADE[Math.random() * HADE.length | 0]; give(k); T.also = k; } else T.also = null;   // 全部つかまえたら、ハデな強化もおまけ
    choice();
  }
  // 部屋の報酬を、のぼっている全員にわたす
  function give(k) {
    if (k === "life") T.lives++;
    for (const { player } of climbers()) grant(player, k);
  }
  function grant(player, k) {
    const have = T.chips.get(player) || {}, c = slots.find((o) => o.player === player);
    have[k] = (have[k] || 0) + 1; T.chips.set(player, have);
    g.send(player, { type: "chips", have });
    if (T.guard) for (const o of [c, ...pals()]) if (o && o.dead <= 0) { const { x, y, z } = o; g.respawn(o); Object.assign(o, { x, y, z }); }   // その場で強くなる（HPも満タン）
  }
  function pick(id, n) {
    if (T?.phase !== "pick" || !T.waiting.has(id) || !T.rooms[T.floor - 1][n]) return;
    T.waiting.delete(id); T.votes.set(id, n);
    if (T.guard) grant(id, T.rooms[T.floor - 1][n][1]);           // もちまもりでは、選んだ強化がすぐ自分のものになる
  }
  function over(won) { T.phase = won ? "won" : "lost"; foes.length = 0; g.end(); }

  return {
    get body() { return T && T.core; }, hurt,
    begin, tick, pick, fired, fit, struck, errand,
    orbs: () => T && T.phase === "fight" ? alive().flatMap((c) => { const n = balls(c); return Array.from({ length: n }, (_, i) => { const [x, y, z] = orbit(c, i, n); return [9e6 + slots.indexOf(c) * 10 + i, Math.round(x), Math.round(y), Math.round(z), 6, c.team, 0, 1]; }); }) : [],
    get on() { return !!T; }, get hurry() { return !!T.tiles; }, get side() { return T.side; }, get floor() { return T.floor; },
    stop() { T = null; foes.length = 0; for (const c of slots) c.pal = false; },
    // 塔で選んだ強化を、キャラの力にかける
    bless(c) {
      if (!T || (!c.player && !c.pal)) return;
      for (const k in BOOST) c.b[k] *= 1 + BOOST[k] * chips(c, k);
      c.b.rate = Math.min(c.b.rate, 3); c.b.speed = Math.min(c.b.speed, 1.8);
      c.b.guard = 0.88 ** chips(c, "guard");
    },
    // 「ゆかをぬれ」の部屋では、線でしか塗れないストロー系だけ、太く塗れる
    wide: (c) => T && T.goal === "paint" && !c.foe && g.kind(c) === 2 ? STRAW : 1,
    // 目ざめ：1枚ごとに覚醒Lvが1上がった状態で出てくる
    rise(c) {
      if (T.goal === "run" && T.phase === "fight" && T.tiles && T.wave > -7) { const t = safeSpot(c); if (t) Object.assign(c, { x: t.x, y: t.y, z: g.ground(t.x, t.y) }); }   // 波にのまれていない所から出る
      const n = chips(c, "awake"); if (n) { c.awake = true; c.streak = 2 + n; } },
    felled(f, who) {                                           // 敵をたおした
      if (f.gone) return; f.gone = true; f.hp = 0;
      g.fx.push(["puff", f.x | 0, f.y | 0, f.big]);
      if (T.goal === "hunt" || (T.goal === "nest" && f.kind === 4) || (T.goal === "gold" && f.kind === 9) || (T.goal === "boss" && f.kind === T.boss)) T.got++;
      if (f.kind === 9) T.bonus += 8;
      if (!who || who.foe) return;
      who.did.ko++; who.gauge = Math.min(g.SP_NEED, who.gauge + 25 * who.b.sp);
      who.hp = Math.min(g.fullHp(who), who.hp + 12 * chips(who, "drain") + (!who.awake ? 0 : f.big ? 1e6 : 20));   // 覚醒中：大きな敵なら全回復、小さな敵なら少し
      if (who.awake) who.tea = Math.min(100, who.tea + (f.big ? 100 : 20));   // エネルギーも同じように
      g.paint(f.x, f.y, 30 + f.big, who.team, who);
      if (Math.random() < 0.35 * chips(who, "boom")) T.bang.push([f.x, f.y, who]);
    },
    bangs() { const b = T.bang ||= []; T.bang = []; for (const [x, y, who] of b) g.explode({ blast: 55, power: 0.45, team: T.side, who, by: who }, x, y); },
    down(c) { if (T.guard) c.dead = 5; if (!c.player || T.guard) return; if (T.lives > 0) T.lives--; else c.dead = 1e9; },
    enter(c) { c.pal = false; if (T.guard || T.lives > 0 || T.phase === "pick") g.respawn(c); else c.dead = 1e9; },
    left(c, id) { T.waiting.delete(id); T.votes.delete(id); if (T.guard) c.pal = true; else c.dead = 1e9; return climbers().length; },
    view() {
      return T && { f: T.floor, of: FLOORS, phase: T.phase, goal: T.goal, got: Math.min(T.need, Math.floor(T.got)), need: T.need, lives: T.lives, side: T.side, zone: T.zone, earned: T.earned, wait: T.waiting.size, chip: T.chip, boss: T.boss, core: T.core ? [Math.round(T.core.x), Math.round(T.core.y), Math.round(T.core.z), +Math.max(0, T.core.hp / T.core.max).toFixed(3)] : undefined, tiles: T.tiles && T.phase === "fight" ? [TILE, T.wide, T.tiles.map((t) => t.i), T.tiles.map((t) => t.s).join("")] : undefined,
        foes: foes.map((f) => [f.id, f.kind, Math.round(f.x), Math.round(f.y), Math.round(f.z), +f.aim.toFixed(2), +Math.max(0, f.hp / f.max).toFixed(2), f.wind > 0 || f.dash > 0 ? 1 : 0]) };
    },
  };
};
