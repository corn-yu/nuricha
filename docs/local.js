// bundle.js が作るファイル。直接なおさない
const defs = {
"./game.js": function (module, require) {
// もちたぴ vs こーん ぬりあい：試合の計算（通信のしかたには関係しない部分）
// server.js（自分のパソコン）と worker.js（Cloudflare）の両方がこのファイルを使う。1つの対戦が、このファイル1つ分（いくつも立てるのは lobby.js）
const base = require("./docs/stage.js"), Stage = base.want ? base.build(true) : base;   // want＝メガバトルとして作る（arena.js が決める）
const MEGA = !!Stage.mega, SIDE = MEGA ? 10 : 4;                // SIDE＝1チームの人数
const Up = require("./upgrades.js");
const makeTower = require("./tower.js"), makeDango = require("./dango.js"), makeKoshi = require("./koshi.js");
const { W, H, BALL, ARMS, SUBS, LOB, arm, solve, ground, inWall, inPond, blocked, support } = Stage;
const CELL = 8, COLS = W / CELL, ROWS = H / CELL;
const MATCH = MEGA ? 420 : 240, DT = 1 / 30;
const BASE = Stage.DOCK;           // 陣地の入口（台の下）。出てくるのは台の上
// 武器の表は docs/stage.js の ARMS。c.weapon はその番号で、armOf(c) が中身
const armOf = (c) => arm(c.weapon, c.team);
// CPU の持ちもの。出てくるたびに SHOP の割合で、ショップの武器やサブ武器から1つ選ぶ。ほかは初期武器
const SHOP = 0.2, sold = (list) => list.map((_, i) => i).filter((i) => list[i].price), SHOP_ARMS = sold(ARMS), SHOP_SUBS = sold(SUBS);
const cpuPick = (goods, usual) => Math.random() < SHOP ? goods[Math.random() * goods.length | 0] : usual;
// その人が使える武器。持っていない新武器を選んでいたら、初期武器のバシャバシャ
const chosenSub = (p) => Up.canSub(p.profile, p.input.kit) ? p.input.kit : 0;
const chosen = (p) => Up.canUse(p.profile, p.input.weapon) ? p.input.weapon : 0;
const ROLL = { time: 5, speed: 255, dmg: 40, gap: 0.6, guard: 1 / 3 };   // もちんもちんころころ：speed はふつうに歩く速さ（185）の1.38倍。3回ひくと倒せる強さ。同じ相手は gap 秒あけてから次の1回。guard=転がっている間に受けるダメージの割合
const SP_NEED = 800;              // SP がたまる量。塔では、1升目塗ると 1 たまる
const SP_PACE = [1, 1.2, 1];   // 対戦で、1升目塗るとたまる量（もちたぴ / こーん）。こーんは塗るのが速いので少なめ
const SP_WAIT = 38;               // 対戦では、どんなに塗っても、満タンまでこの秒数はかかる（1試合に多くて5〜6回）
// 覚醒モード：やられずに KOS 人たおすと入り、AWAKE_TIME 秒で切れる（塔では、やられるまで続く）。数字は何倍になるか
const AWAKE = { kos: 3, hp: 180, attack: 1.5, speed: 1.25, rate: 1.6, gauge: 2, tea: 1.5 };   // tea＝エネルギーの容量
// 覚醒してからも、1人たおすごとに Lv が上がって強くなる。足と連射は速くなりすぎないよう、上限(max)に近づいていく
const GROW = { hp: 25, attack: 0.2, gauge: 0.4, speed: { max: 1.6, k: 0.2 }, rate: { max: 2.6, k: 0.2 }, tea: { max: 2.5, k: 0.2 } };
function awake(c, key) {
  if (!c.awake) return key === "hp" ? 100 : 1;
  const up = c.streak - AWAKE.kos, g = GROW[key];
  return g.max ? g.max - (g.max - AWAKE[key]) * Math.exp(-g.k * up) : AWAKE[key] + g * up;
}
const tank = (c) => c.b.tea * awake(c, "tea");                // エネルギーの容量（1＝100）。c.tea は、そのうち何％残っているか
const AWAKE_TIME = 15;            // 覚醒が続く秒数。1人たおすたびに、残りがこの秒数にもどる
const DOWN = 7;                   // やられてから出てくるまでの秒数（塔では3秒）
// 復活パワー：出てきたあと（台をおりるか、こうげきしてから）time 秒だけ強くなる。safe はその最初の無敵の秒数。guard は受けるダメージの倍率
const BACK = { time: 10, safe: 2, speed: 1.25, attack: 1.2, guard: 0.7, heal: 2 };
const INTRO = 5.6;                // 試合の前の、登場とカウントダウンの長さ。この間はだれも動けない
const MACHINE = 110;              // 計算された機械の丈夫さ
const EVENTS = ["rain", "meteor", "fever", "wipe"];

const owner = new Uint8Array(COLS * ROWS), open = new Uint8Array(COLS * ROWS), field = new Uint8Array(COLS * ROWS);   // open=塗れる升目 field=そのうち、広さに数える所（壁の下は数えない）
const clients = new Map();        // id -> { send, name, slot, input }
const MAX_CLIENTS = 32;           // 観戦もふくめた接続の上限
let state = "lobby", time = 0, shots = [], ops = [], fx = [], turrets = [], falls = [], gear = [], result = null;   // gear＝置いたサブ武器
let intro = 0, best = null, stars = null, resultWait = 0, event = null, eventTimes = [], lastEvent = "", nextId = 1, shotId = 1, tick = 0;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, a, b) => Number.isFinite(v) ? clamp(v, a, b) : 0;
const ownerAt = (x, y) => owner[clamp(y / CELL | 0, 0, ROWS - 1) * COLS + clamp(x / CELL | 0, 0, COLS - 1)];
// 足もとの色。空中や壁の上では 0
const under = (c) => c.air || c.z - ground(c.x, c.y) > 6 ? 0 : ownerAt(c.x, c.y);
const eventIs = (k) => event && event.kind === k;

// 前半分がもちたぴ(1)、後ろ半分がこーん(2)。4人ずつ、メガバトルは10人ずつ。player が null なら CPU が動かす
// 塔の敵（tower.js）。対戦のときは空っぽ
const foes = [], all = () => foes.length ? slots.concat(foes) : slots;
const deeds = () => ({ paint: 0, ko: 0 });
const slots = Array.from({ length: SIDE * 2 }, (_, n) => ({ team: n < SIDE ? 1 : 2, i: n % SIDE, player: null, folk: n % SIDE, knack: 0, gauge: 0, b: Up.boosts(null), did: deeds() }));
const add = (c, key, n) => { if (c && c.did) c.did[key] = (c.did[key] || 0) + n; };   // 表彰のために数える
const fullHp = (c) => awake(c, "hp") * c.b.hp;
// キャラごとの能力：もちたぴは体力が多め、こーんは連射（とためる速さ）が速め
const NATURE = [null, { hp: 1.2 }, { rate: 1.12 }];
function respawn(c) {
  const p = c.player && clients.get(c.player);
  c.b = Up.boosts(p && p.profile); for (const k in NATURE[c.team]) c.b[k] *= NATURE[c.team][k];
  tower.bless(c);
  const home = tower.on ? { x: W / 2 + (c.team === 1 ? -1 : 1) * Stage.current.tower, y: H / 2 } : { x: c.team === 1 ? 105 : W - 105, y: H / 2 };
  const back = c.i > 4 ? (c.team === 1 ? 48 : -48) : 0;        // 10人のときは、5人ずつ2列
  Object.assign(c, { x: home.x + back, y: home.y + (MEGA ? (c.i % 5 - 2) * 42 : (c.i - 1.5) * 46), hp: 100 * c.b.hp, tea: 100,
    weapon: p ? chosen(p) : cpuPick(SHOP_ARMS, Stage.FOLKS[c.folk].arm), kit: p ? chosenSub(p) : cpuPick(SHOP_SUBS, 0), throwAt: 0, sticky: 0, fizz: 0,
    cool: 0, dead: 0, dive: false, safe: 1.5, aim: c.team === 1 ? 0 : Math.PI,
    held: false, charge: 0, roll: 0, ran: 0, lit: 0, soft: 0, think: 0, pitch: 0, z: support(home.x, H / 2, 999), fresh: !tower.on, vz: 0, vx: 0, vy: 0, air: null, jump: false, onFloor: true, goal: null, route: null, mind: null, hurtBy: null, hurtAt: 0, resting: false, streak: 0, awake: false, calm: 0, back: 0, fill: 0 });
  if (tower.on) { tower.rise(c); c.hp = fullHp(c); }
}

// 1升目塗った分の SP をためる。c.fill は今ためてよい残りで、時間がたつとふえる
function charge(c) {
  const add = awake(c, "gauge") * c.b.sp, give = tower.on ? add : Math.min(c.fill, add * SP_PACE[c.team]);
  c.fill -= give; c.gauge = Math.min(SP_NEED, c.gauge + give);
}
// by を渡すと、新しく自分の色にした分だけ SP がたまる
function paint(x, y, r, team, by, thin) {                       // thin＝軌道のしぶき。まわりのとびちりは付けない（通信をへらす）
  if (by) r *= by.b.paint * tower.wide(by);
  const blobs = [[x, y, r]];
  if (!thin) for (let i = 0; i < 3; i++) {
    const a = rand(0, 7), d = r * rand(0.8, 1.2);
    blobs.push([x + Math.cos(a) * d, y + Math.sin(a) * d, r * rand(0.2, 0.4)]);
  }
  for (const [bx, by_, br] of blobs) {
    ops.push([Math.round(bx), Math.round(by_), Math.round(br), team]);
    for (let cy = Math.max(0, (by_ - br) / CELL | 0); cy <= Math.min(ROWS - 1, (by_ + br) / CELL | 0); cy++)
      for (let cx = Math.max(0, (bx - br) / CELL | 0); cx <= Math.min(COLS - 1, (bx + br) / CELL | 0); cx++) {
        if (Math.hypot(cx * CELL + 4 - bx, cy * CELL + 4 - by_) > br ) continue;
        const k = cy * COLS + cx;
        if (!open[k]) continue;
        if (by && owner[k] !== team) { by.did.paint++; charge(by); }
        owner[k] = team;
      }
  }
}

// 軌道から落ちる小さなしぶき。z の高さから落ちて、床に着いたときに塗る
let drips = [];
// 弾が1コマで進んだ道に、すきまなくしぶきを落とす
function trail(s, px, py, pz) {
  const far = Math.hypot(s.x - px, s.y - py), n = Math.min(4, Math.max(1, Math.round(far / 13)));
  for (let i = 1; i <= n; i++) drip(px + (s.x - px) * i / n, py + (s.y - py) * i / n, pz + (s.z - pz) * i / n, s.trail * 0.85, s.team, s.by, true);
}
function drip(x, y, z, r, team, by, thin) { drips.push({ x: x + rand(-3, 3), y: y + rand(-3, 3), r: r * rand(0.85, 1.15), team, by, thin, t: Math.sqrt(2 * clamp(z - ground(x, y), 0, 300) / Stage.DRIP) }); }
const DROP = 4;                                                // しぶき1つぶのダメージ。真上に落ちてきたときだけ当たる
function dripping() {
  drips = drips.filter((d) => {
    if ((d.t -= DT) > 0) return true;
    paint(d.x, d.y, d.r, d.team, d.by, d.thin);
    if (state === "play" || state === "demo") for (const o of all()) if (o.team !== d.team && o.dead <= 0 && o.hp > 0 && !o.dive && Math.hypot(o.x - d.x, o.y - d.y) < 17 + (o.big || 0) && o.z < ground(d.x, d.y) + 60) damage(o, DROP, d.team, d.by);
    return false;
  });
}

function broadcast(msg) { const text = JSON.stringify(msg); for (const c of [...clients.values()]) c.send(text); }

// n はステージ番号。-1 なら、前と違うものをおまかせで選ぶ
// demo は、メニューの後ろで流れる CPU だけの試合。ルールは毎回くじびき
// goal＝"dango" なら、おだんごあつめ。"koshi" なら、コーンみこし
function start(n, demo = false, goal = "") {
  tower.stop(); dango.stop(); koshi.stop(); intro = 0;
  if (demo && !goal) goal = ["", "dango", "koshi"][Math.random() * 3 | 0];
  if (n < 0) n = (Stage.index + 1 + (Math.random() * (Stage.battle - 1) | 0)) % Stage.battle;
  prepare(n);
  if (!demo) result = null;                                    // デモの間は、前の試合の結果を残す
  time = MATCH; state = demo ? "demo" : "play";
  if (!demo) for (const p of clients.values()) p.ready = false;
  eventTimes = MEGA ? [370, 318, 266, 214, 162, 110, 48].map((t) => rand(t, t + 12)) : [rand(195, 207), rand(147, 159), rand(97, 109), rand(42, 54)];
  cast(); for (const c of slots) c.run = 0;
  slots.forEach((c) => { respawn(c); c.gauge = 0; c.did = deeds(); });
  for (let t = 1; t <= 2; t++) paint(BASE[t].x, BASE[t].y, 80, t);
  if (goal === "dango") dango.begin();
  if (goal === "koshi") koshi.begin();
  if (demo) reseat();
}
// ステージを敷いて、まっさらにする
function prepare(n, more) {
  Stage.set(n);
  for (let k = 0; k < open.length; k++) {
    const x = k % COLS * CELL + 4, y = (k / COLS | 0) * CELL + 4;
    open[k] = Stage.outside(x, y) || inPond(x, y) ? 0 : 1;
    field[k] = open[k] && !inWall(x, y) ? 1 : 0;
  }
  makeRoutes();
  owner.fill(0); drips = []; shots = []; ops = []; fx = []; turrets = []; falls = []; gear = []; event = null;
  broadcast({ type: "reset", stage: n, mega: MEGA, ...more });
}

function ratio() {
  const n = [0, 0, 0];
  let total = 0;
  for (let k = 0; k < field.length; k++) if (field[k]) { total++; n[owner[k]]++; }
  return [n[1] / total * 100, n[2] / total * 100];
}
// 試合のがんばりに応じてポイントを配る。同じ人が2つの画面で入っていても1回だけ
const PAY = { paint: 40, ko: 10, win: 60, dango: 8, ride: 1.5, star: 150, more: 80 };   // 何升で1ポイント、1人たおすごと、勝ったとき、おだんご1こ、みこしに1秒、表彰（大きい2つ / ほか）
function reward() {
  const paid = new Set();
  for (const c of slots) {
    const p = c.player && clients.get(c.player);
    if (!p || !p.profile || paid.has(p.profile)) continue;
    const paint = Math.floor(c.did.paint / PAY.paint), ko = c.did.ko * PAY.ko;
    const carried = (c.did.dango || 0) * PAY.dango, ride = Math.round((c.did.ride || 0) * PAY.ride), best = result[3] || (result[0] === result[1] ? 0 : result[0] > result[1] ? 1 : 2);
    const win = paint + ko + carried > 0 && best === c.team ? PAY.win : 0;   // 何もしなければ 0
    const mine = (l, from) => !!l && l.slice(from).some((w) => w[0] === slots.indexOf(c)), star = !stars || paint + ko + carried + ride <= 0 ? 0   // 表彰された分。何もしていない人にはなし
      : (mine(stars.paint, 2) + mine(stars.ko, 2)) * PAY.star + (stars.more || []).filter((l) => mine(l, 3)).length * PAY.more;
    paid.add(p.profile); if (!store.noPay) p.profile.points += paint + ko + win + carried + ride + star;
    if (paint + ko + win + carried + star) save(p);
    p.send(JSON.stringify({ type: "reward", paint, ko, win, dango: carried, ride, star }));
    tell(p);
  }
}

// ---- 持ちもの（ポイントと強化）。だれのものかは、ブラウザが持つひみつの番号で見分ける ----
let store = { get: () => null, put: () => {} };   // 保存先。server.js と worker.js が useStore で決める
const profiles = new Map();                       // ひみつの番号 -> 持ちもの（つないでいる人の分）
const tell = (p) => p.send(JSON.stringify({ type: "me", ...p.profile }));
const save = (p) => { store.put(p.key, p.profile); };
async function login(client, id, key) {
  if (client.key || typeof key !== "string" || !/^[0-9a-f-]{36}$/.test(key)) return;
  client.key = key;
  if (!profiles.has(key)) profiles.set(key, Promise.resolve(store.get(key)).then((v) => v || Up.blank()));
  const profile = await profiles.get(key);
  if (!clients.has(id)) return forget(key);
  client.profile = profile; tell(client);
  if (client.slot >= 0) Object.assign(slots[client.slot], { weapon: chosen(client), kit: chosenSub(client) });   // 先に参加していても、買った武器を持てるように
}
function forget(key) { if (key && ![...clients.values()].some((c) => c.key === key)) profiles.delete(key); }

// ---- 塔（協力モード）。敵やお題は tower.js ----
const tower = makeTower({
  slots, foes, DT, W, H, SP_NEED, rand, Stage, colorAt: (x, y) => ownerAt(x, y), HALL: Stage.battle, prepare, respawn, ground, inWall, blocked, solve, under, ratio,
  get time() { return time; }, set time(v) { time = v; }, get fx() { return fx; }, get falls() { return falls; },
  route: (x, y) => route(x, y), navAt: (x, y) => navAt(x, y), follow: (c, m) => follow(c, m), move: (...a) => move(...a), shoot: (...a) => shoot(...a), paint: (...a) => paint(...a),
  kind: (c) => armOf(c).kind, damage: (...a) => damage(...a), explode: (...a) => explode(...a), fullHp: (c) => fullHp(c),
  wipe() { drips = []; shots = []; falls = []; gear = []; },
  send(id, m) { clients.get(id)?.send(JSON.stringify(m)); },
  pay(list, n) {
    const paid = new Set();
    for (const c of list) { const p = clients.get(c.player); if (p?.profile && !paid.has(p.profile)) { paid.add(p.profile); if (store.noPay) continue; p.profile.points += n; save(p); tell(p); } }
  },
  end() { shots = []; falls = []; gear = []; turrets = []; state = "result"; time = 0; resultWait = 9; },
});
// いる人をみんな同じチーム（多い方）に集めて、塔に入る。5人目からは観戦
function climb() {
  const here = slots.filter((c) => c.player), side = here.filter((c) => c.team === 1).length * 2 >= here.length ? 1 : 2;
  const seats = slots.filter((c) => c.team === side);
  for (const c of here) if (c.team !== side) {
    const seat = seats.find((x) => !x.player), p = clients.get(c.player);
    c.player = null; p.slot = -1;
    if (seat) { seat.player = p.id; p.slot = slots.indexOf(seat); }
    p.send(JSON.stringify({ type: "hello", slot: p.slot, stage: Stage.index }));
  }
  for (const p of clients.values()) p.ready = false;
  dango.stop(); koshi.stop(); intro = 0; event = null; eventTimes = []; result = null; state = "play";
  slots.forEach((c) => { c.did = deeds(); });
  cast(); tower.begin(side, level);
}
// ---- おだんごあつめ（対戦のもう1つのルール）。中身は dango.js ----
const dango = makeDango({ W, H, Stage, BASE, slots, rand, ratio, ground, fx: (e) => fx.push(e), reach: (x, y) => homeRoute[1]?.[navAt(x, y)] >= 0 && !inPond(x, y) });
// ---- コーンみこし（対戦のもう1つのルール）。中身は koshi.js ----
const koshi = makeKoshi({ Stage, slots, ratio, ground, fx: (e) => fx.push(e), shift: (c, dx, dy, dz) => {   // 乗っている人もいっしょに動かす
  c.z += dz; if (!stuck(c, c.x + dx, c.y)) c.x += dx; if (!stuck(c, c.x, c.y + dy)) c.y += dy;
} });
const PUSH = MEGA ? 4 : 2;                                     // CPU 用：いつもみこしに乗りに行く人数
let koshiWay = null;                                           // CPU 用：みこしまでの道のり。みこしが動いたら数えなおす
function toKoshi() {
  const key = navAt(koshi.x, koshi.y); if ((koshiWay?.key !== key && !(MEGA && tick - koshiWay?.at < 20 && tick >= koshiWay.at)) || koshiWay.stage !== Stage.index) koshiWay = { key, at: tick, stage: Stage.index, dist: route(koshi.x, koshi.y) };   // 広いステージは数えるのが重いので、間をあける
  return koshiWay.dist;
}
// 観戦になっていた人を、空いた枠にもどす
function reseat() {
  for (const p of clients.values()) if (p.joined && p.slot < 0) { p.slot = takeSlot(p.id, 0); if (p.slot >= 0) hello(p); }
}
slots.forEach(respawn);

// 表彰：一番ぬった人と、一番たおした人。同じ数なら全員（画面に出すのは3人まで）。[数, 人数, [枠, 武器, 名前]…]
function prizes() {
  const top = (key) => {
    const n = Math.max(...slots.map((c) => c.did[key] || 0)), who = slots.filter((c) => (c.did[key] || 0) === n);
    return n ? [n, who.length, ...who.slice(0, 3).map((c) => { const p = c.player && clients.get(c.player); return [slots.indexOf(c), c.weapon, p ? p.name : ""]; })] : null;
  };
  const paint = top("paint"), ko = top("ko"); if (!paint && !ko) return null;
  // ほかの表彰。[だれの数を比べるか, 最低いくつ, 出す数のけた]。まだもらっていない人が出るものと、このルールだけのものを先にえらぶ
  const seen = new Set([...(paint || []).slice(2), ...(ko || []).slice(2)].map((w) => w[0])), more = [];
  const played = slots.filter((c) => (c.did.on || 0) > MATCH * 0.5), most = Math.max(0, ...slots.map((c) => c.did.down || 0));
  for (const c of played) if (most >= 3 && (c.did.down || 0) < most - 1) c.did.alive = 100 - (c.did.down || 0);
  const list = Object.entries({ pick: 3, dango: 3, steal: 2, haul: 100, guard: 2, gate: 1, ride: 5, chain: 3, stop: 1, heal: 30, alive: 90, walk: 1500, dive: 5, hop: 8, sub: 3, down: 3 })
    .map(([key, least]) => { const got = top(key); return got && got[0] >= least && got[1] <= 2 ? [key, ...got] : null; }).filter(Boolean);
  const rule = ["pick", "dango", "steal", "haul", "guard", "gate", "ride"], luck = new Map(list.map((l) => [l[0], Math.random()]));
  while (more.length < 6 && list.length) {
    const worth = (l) => (rule.includes(l[0]) ? 3 : 0) + (l.slice(3).some((w) => !seen.has(w[0])) ? 2 : 0) + (l.slice(3).some((w) => slots[w[0]].player) ? 1.5 : 0) + luck.get(l[0]);
    list.sort((a, b) => worth(b) - worth(a)); const l = list.shift(); more.push(l); for (const w of l.slice(3)) seen.add(w[0]);
  }
  for (const l of more) l[1] = l[0] === "alive" ? 100 - l[1] : l[0] === "walk" || l[0] === "haul" ? Math.round(l[1] / 20) : Math.round(l[1]);   // 20 で 1m
  return { paint, ko, ...(more.length ? { more } : {}) };
}
function finish() {
  if (state === "demo") return start(-1, true);
  result = dango.on ? dango.result() : koshi.on ? koshi.result() : ratio(); dango.stop(); koshi.stop(); state = "result"; time = 0; event = null; stars = prizes(); resultWait = stars ? (stars.more ? 21 + 2.2 + stars.more.length * 0.55 + 2.6 : 21) : 16;
  // いちばんがんばった人
  const score = (c) => c.did.ko * PAY.ko + c.did.paint / PAY.paint + (c.did.dango || 0) * PAY.dango + (c.did.ride || 0) * PAY.ride, top = slots.reduce((a, c) => score(c) > score(a) ? c : a);
  setTimeout(announce, 0);
  best = [slots.indexOf(top), top.did.ko, top.did.paint, top.did.dango || 0];
  if (result[2] === "koshi") best.push(Math.round(top.did.ride));
  reward();
}

// ---- とちゅうのイベント ----------------------------------------------------
function startEvent() {
  const list = EVENTS.filter((k) => k !== lastEvent);
  const kind = lastEvent = list[Math.random() * list.length | 0];
  event = { kind, t: kind === "meteor" || kind === "wipe" ? 6 : 12, next: 0 };
  if (kind === "meteor") {                                    // 巨大もちは、負けているチームの色で落ちる
    const r = ratio(), team = r[0] <= r[1] ? 1 : 2;
    for (let i = 0; i < (MEGA ? 44 : 16); i++) {
      let x, y;
      do { x = rand(140, W - 140); y = rand(90, H - 90); } while (Stage.outside(x, y, 30));
      falls.push({ x, y, t: 1.6 + i * (MEGA ? 0.1 : 0.27), team });
    }
  }
  if (kind === "wipe") event.y = rand(H * 0.3, H * 0.7);
}
function updateEvent() {
  if (eventTimes.length && time <= eventTimes[0]) { eventTimes.shift(); startEvent(); }
  if (!event) return;
  event.t -= DT;
  if (eventIs("wipe") && event.t < 3 && !event.done) {         // おそうじ：帯の中の色が消える
    event.done = true;
    for (let y = 0; y < ROWS; y++)
      if (Math.abs(y * CELL + 4 - event.y) < 200) owner.fill(0, y * COLS, (y + 1) * COLS);
    fx.push(["wipe", Math.round(event.y), 200]);
  }
  if (event.t <= 0) event = null;
}

// ---- こうげき --------------------------------------------------------------
// 決め台詞。文は画面側にあり、ここでは何番目かだけを決める。first=1 は覚醒した瞬間
function say(c, first) { fx.push(["say", slots.indexOf(c), first, Math.random() * 100 | 0, c.streak - AWAKE.kos + 1]); }
// 当たった光。つづけて当たる武器でも、同じ相手には0.12秒に1回まで
function spark(o, team, who) {
  if (o.lit > 0) return;
  o.lit = 0.12; fx.push(["hit", o.x | 0, o.y | 0, o.z + 18 + (o.big || 0) | 0, team, who ? slots.indexOf(who) : -1]);
}
// 味方に当てると、あたえるはずだったダメージの一部だけ回復する。自分には効かない
const MEND = 0.5;
function mend(c, amount, who) {
  if (!who || who.foe || c.foe || c === who || c.team !== who.team || c.dead > 0 || c.hp >= fullHp(c) - 0.5) return;
  const was = c.hp; c.hp = Math.min(fullHp(c), c.hp + amount); add(who, "heal", c.hp - was);
  if (c.soft > 0) return;
  c.soft = 0.15; fx.push(["heal", c.x | 0, c.y | 0, c.z + 18 | 0, c.team, slots.indexOf(who)]);
}
// who は攻撃した人（いなければ巨大もち）
function damage(c, amount, team, who) {
  if (c.team === team) { mend(c, amount * MEND, who); return false; }
  if (c.dead > 0 || c.safe > 0) return false;
  if (c.roll > 0) amount *= ROLL.guard;
  c.hp -= amount * (c.b.guard || 1) * (c.back > 0 ? BACK.guard : 1) * (who ? who.b.attack * Math.max(awake(who, "attack"), who.back > 0 ? BACK.attack : 1) : 1);
  spark(c, team, who); c.hurtBy = who; c.hurtAt = tick;
  if (tower.on) tower.struck(c, who);
  if (c.hp <= 0 && c.foe) tower.felled(c, who);
  else if (c.hp <= 0) {
    c.dead = tower.on ? 3 : DOWN; if (tower.on) tower.down(c); add(c, "down", 1);
    if (who && !who.foe) { if (c.hold) add(who, "steal", c.hold); if (koshi.on && Math.hypot(c.x - koshi.x, c.y - koshi.y) < 190) add(who, "guard", 1); if (c.awake) add(who, "stop", 1); }
    dango.drop(c); c.charge = 0; c.gauge = Math.floor(c.gauge * 0.6);
    paint(c.x, c.y, 55, team); fx.push(["splash", c.x | 0, c.y | 0, 45, team]);
    fx.push(["ko", slots.indexOf(c), who ? (who.foe ? -2 - who.kind : slots.indexOf(who)) : -1, c.x | 0, c.y | 0]);
    const level = c.awake ? c.streak : 0;
    c.awake = false; c.streak = 0; c.run = 0;
    if (who && who.dead <= 0 && !who.foe) {
      const take = level > who.streak;                          // 自分より上の覚醒をたおしたら、その覚醒Lvを引きつぐ
      who.streak = take ? level : who.streak + 1; who.did.ko++;
      who.run = (who.run || 0) + 1; who.did.chain = Math.max(who.did.chain || 0, who.run); if (!who.player && who.mind && Math.random() < Stage.FOLKS[who.folk].joy) who.mind.joy = 0.9;
      if (take) fx.push(["take", slots.indexOf(who), level - AWAKE.kos + 1]);
      if (who.awake) { who.calm = 0; who.hp = fullHp(who); who.tea = 100; say(who, 0); }   // Lv が上がり、HPもエネルギーも全回復。残り時間も最初にもどる
      else if (who.streak >= AWAKE.kos) { who.awake = true; who.calm = 0; who.hp = fullHp(who); who.tea = 100; say(who, 1); }
    }
  }
  return true;
}
// めんぼうで人をひく：2回で倒せる強さ。同じ相手は ROLL.gap 秒あけてから次の1回（タワーの敵と機械は、ふれている間ずっとけずる）
function crush(c, o, amount) {
  const hits = c.crushed ||= new Map(), gone = tick - (hits.get(o) ?? -999);
  if (gone >= 0 && gone < ROLL.gap * 30) return;
  if (damage(o, amount, c.team, c)) { hits.set(o, tick); fx.push(["splash", o.x | 0, o.y | 0, 28, c.team]); }
}
function hurtTurret(t, amount, team, who) { t.hp -= amount; spark(t, team, who); }
// ころがす攻撃（めんぼう・コロコロ）が届く高さか。段の上と下や、ジャンプ中の下の床には届かない
const REACH_Z = 35;
const sameHeight = (c, z, big = 0) => Math.abs(z - c.z) < REACH_Z + big;
function hurtTurrets(x, y, r, amount, team, who, flat) {
  for (const t of turrets) if (t.team !== team && (!flat || sameHeight(who, t.z)) && Math.hypot(t.x - x, t.y - y) < r + 14) hurtTurret(t, amount, team, who);
}

// 玉を1つ出す。向き(aim)と上下の角度(pitch)の方へ飛び、重力で落ちる
function shoot(c, o, by) {
  if (tower.on && by && !by.foe) o = tower.fit(o, by);
  const a = c.aim + rand(-o.spread, o.spread), sp = o.v * rand(0.97, 1.03), flat = Math.cos(c.pitch) * sp;
  shots.push({ id: shotId++, x: c.x, y: c.y, z: c.z + 18, vx: Math.cos(a) * flat, vy: Math.sin(a) * flat, vz: Math.sin(c.pitch) * sp, g: o.g,
    dmg: o.dmg, paint: o.paint, trail: o.trail || 0, t: 0, blast: o.blast || 0, splash: !!o.splash, bounce: !!o.bounce, split: o.split || 0, hold: o.hold || 0, back: o.back, home: o.home || 0, burst: o.burst || 0, size: o.size,
    team: c.team, by, who: by || c.by });
}
const hits = (c, x, y, z, r) => { const big = c.big || 0; return Math.hypot(c.x - x, c.y - y) < r + big && Math.abs(c.z + 15 + big - z) < 17 + big + r / 2; };

// 画面の敵は、通信の分だけ少し前の位置に見えている。撃った人に見えていた時刻の位置を返す（さかのぼるのは最大0.4秒）
function seenAt(o, when) {
  const past = o.past;
  if (!when || !past?.length) return o;
  const t = Math.max(when, tick - 12);
  const i = past.findIndex((q) => q.tick >= t);
  if (i < 0) return o;
  const b = past[i], a = past[i - 1] || b, k = b === a ? 0 : (t - a.tick) / (b.tick - a.tick);
  if (Math.hypot(b.x - a.x, b.y - a.y) > 60) return { x: b.x, y: b.y, z: b.z, big: o.big };   // 復活やワープの前後は、つながない
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, big: o.big };
}
function remember() {
  for (const o of all()) { (o.past ||= []).push({ tick, x: o.x, y: o.y, z: o.z }); if (o.past.length > 14) o.past.shift(); }
}
function beam(c) {                                             // ストロー鉄砲：ためた分だけ遠く・強く。届いた先からは弾になって落ちる
  const { len: long, power } = armOf(c), p = c.charge, len = long[0] + long[1] * p, flat = Math.cos(c.pitch), up = Math.sin(c.pitch);
  const when = c.player ? clients.get(c.player)?.input.seen : 0, me = seenAt(c, when), hit = new Set(), foes = all().map((o) => [o, seenAt(o, when)]);
  let x = me.x, y = me.y, z = me.z + 18, stopped = false;
  for (let d = 14; d <= len; d += 8) {
    const nx = me.x + Math.cos(c.aim) * flat * d, ny = me.y + Math.sin(c.aim) * flat * d, nz = me.z + 18 + up * d;
    if (blocked(nx, ny, nz) || (nz < ground(nx, ny) && Stage.onFloor(nx, ny))) { stopped = !Stage.beyond(nx, ny); break; }
    const shield = gear.length ? wallBetween(c.team, x, y, z, nx, ny, nz) : null;
    if (shield) { crack(shield, power[0] + power[1] * p, c.team, c); stopped = true; break; }
    x = nx; y = ny; z = nz;
    drip(x, y, z, (11 + 7 * p) * (armOf(c).line || 1), c.team, c);                      // 高い所を通っても、真下の床にしぶきが落ちて塗れる
    for (const [o, at] of foes) if (!hit.has(o) && hits(at, x, y, z, 18)) { hit.add(o); damage(o, power[0] + power[1] * p, c.team, c); }
    hurtTurrets(x, y, 4, 8, c.team, c);
  }
  if (stopped) paint(x, y, 20, c.team, c);
  else shots.push({ id: shotId++, x, y, z, vx: Math.cos(c.aim) * flat * BALL.tip.v, vy: Math.sin(c.aim) * flat * BALL.tip.v, vz: up * BALL.tip.v, g: BALL.tip.g,
    dmg: 20 + 20 * p, paint: 22, trail: 11 + 5 * p, line: true, t: 0, blast: 0, splash: false, size: 6, team: c.team, by: c, who: c });
  fx.push(["beam", me.x | 0, me.y | 0, me.z + 18 | 0, x | 0, y | 0, z | 0, c.team]);
}

function brush(c) {                                            // 計算ふで：広い扇をなぎはらう。壁の向こうには届かない
  const { reach, half, dmg, wide = 0 } = armOf(c);
  for (let k = -half; k <= half + 0.01; k += 0.18)
    for (let r = 25; r <= reach; r += 16) {
      const x = c.x + Math.cos(c.aim + k) * r, y = c.y + Math.sin(c.aim + k) * r;
      if (blocked(x, y, c.z + 18)) break;
      if (Math.abs(ground(x, y) - c.z) < 60) paint(x, y, 6 + wide + r * 0.1, c.team, c);
    }
  const inFan = (o) => {
    const d = Math.max(0, Math.hypot(o.x - c.x, o.y - c.y) - (o.big || 0));
    if (d > reach + 12 || Math.abs(o.z - c.z) > 45) return false;
    if (half < 3 && d > 20 && Math.cos(Math.atan2(o.y - c.y, o.x - c.x) - c.aim) < Math.cos(half + 0.08)) return false;
    for (let t = 12; t < d; t += 12) if (blocked(c.x + (o.x - c.x) * t / d, c.y + (o.y - c.y) * t / d, c.z + 18)) return false;
    return true;
  };
  for (const o of all()) if (inFan(o) && !walled(c, o, dmg)) damage(o, dmg, c.team, c);
  for (const o of gear) if (o.kit === 7 && o.team !== c.team && o.struck !== tick && inFan(o)) { o.struck = tick; crack(o, dmg, c.team, c); }
  for (const t of turrets) if (t.team !== c.team && inFan(t)) hurtTurret(t, dmg, c.team, c);
  fx.push(["sweep", c.x | 0, c.y | 0, +c.aim.toFixed(2), c.team, c.weapon]);
}

function pound(c, a) {                                         // もちつききね：目の前の丸い所をたたく
  let d = 14; while (d < a.ahead && !blocked(c.x + Math.cos(c.aim) * d, c.y + Math.sin(c.aim) * d, c.z + 18)) d += 6;
  const x = c.x + Math.cos(c.aim) * d, y = c.y + Math.sin(c.aim) * d;
  if (sameHeight(c, ground(x, y))) paint(x, y, a.pound - 8, c.team, c);
  for (let r = d + 32; r <= a.wave; r += 22) {                     // 前へ走るひび。壁か段で止まる
    const wx = c.x + Math.cos(c.aim) * r, wy = c.y + Math.sin(c.aim) * r;
    if (blocked(wx, wy, c.z + 18) || !sameHeight(c, ground(wx, wy))) break;
    paint(wx, wy, 19, c.team, c);
  }
  for (const o of all()) if (o.team !== c.team && Math.abs(o.z - c.z) < 45 + (o.big || 0) && Math.min(Math.hypot(o.x - x, o.y - y), Math.hypot(o.x - (x + c.x) / 2, o.y - (y + c.y) / 2)) < a.pound + (o.big || 0) && !walled(c, o, a.dmg)) damage(o, a.dmg, c.team, c);
  for (const o of gear) if (o.kit === 7 && o.team !== c.team && o.struck !== tick && sameHeight(c, o.z) && Math.hypot(o.x - x, o.y - y) < a.pound + 20) { o.struck = tick; crack(o, a.dmg, c.team, c); }
  hurtTurrets(x, y, a.pound - 14, a.dmg, c.team, c, true);
  fx.push(["splash", x | 0, y | 0, a.pound, c.team]);
}

// 武器ごとの動き。held=ボタンを押している / moving=動いている
function weapon(c, held, moving) {
  const pressed = held && !c.held;
  c.held = held;
  if (c.dive) { c.charge = 0; return; }
  const free = eventIs("rain");                                // エネルギーの雨のあいだは使いほうだい
  const can = (cost) => c.cool <= 0 && (free || c.tea >= cost / tank(c));
  const a = armOf(c);
  const use = (cost, cool) => { if (!free) c.tea -= cost / tank(c); c.cool = cool; c.acts = ((c.acts || 0) + 1) % 10; if (tower.on) tower.fired(c, a); };
  const spray = () => { for (const k of a.fan) shoot({ ...c, aim: c.aim + k }, { ...a, ...a.ball, splash: a.kind === 3 }, c); };
  if (a.kind === 0 || a.kind === 3) {
    if (a.spin) c.wind = clamp((c.wind || 0) + (held && c.tea > 2 ? DT / a.spin : -DT * 2), 0, 1);
    if (held && can(a.cost)) { use(a.cost, a.spin ? a.cool * (3 - 2 * c.wind) : a.cool); spray(); }
  } else if (a.kind === 1) {
    if (pressed && can(a.cost)) {                              // ふりおろし
      use(a.cost, a.cool); spray();
    } else if (held && moving && c.tea > 1) {                  // ころがす
      if (!free) c.tea -= a.eat * DT / tank(c);
      const fx_ = c.x + Math.cos(c.aim) * 20, fy = c.y + Math.sin(c.aim) * 20;
      for (const k of a.wide) {
        const px = fx_ - Math.sin(c.aim) * k, py = fy + Math.cos(c.aim) * k;
        if (!inWall(px, py) && sameHeight(c, ground(px, py))) paint(px, py, 15, c.team, c);
      }
      if (Math.random() < 0.6) {                               // ころがすと、両わきへ小さなしぶきが飛ぶ
        const side = Math.random() < 0.5 ? -1 : 1, k = side * (a.wide.at(-1) + rand(16, 30)), f = rand(-6, 22);
        drip(fx_ + Math.cos(c.aim) * f - Math.sin(c.aim) * k, fy + Math.sin(c.aim) * f + Math.cos(c.aim) * k, c.z + 14, 5, c.team, c, true);
      }
      for (const o of all()) if (sameHeight(c, o.z, o.big) && Math.hypot(o.x - fx_, o.y - fy) < a.touch + (o.big || 0)) o.team === c.team ? mend(o, 50 * DT, c) : o.foe ? damage(o, a.press * DT, c.team, c) : crush(c, o, a.crush);
      hurtTurrets(fx_, fy, a.touch - 14, a.press * DT, c.team, c, true);
    }
  } else if (a.kind === 2) {
    if (held && can(6)) c.charge = Math.min(1, c.charge + DT * a.speed * awake(c, "rate") * c.b.rate);
    else if (!held && c.charge > 0) {
      if (c.charge > 0.15) { use(Math.min(c.tea * tank(c), (6 + 12 * c.charge) * (a.thrift || 1)), 0.25); beam(c); }
      c.charge = 0;
    }
  } else if (held && can(a.cost)) {                            // 専用：もちたぴは爆発する弾、こーんはふで
    use(a.cost, a.cool);
    if (a.pound) pound(c, a); else if (a.reach) brush(c); else shoot(c, { spread: 0.01, ...a.ball, split: a.split, dmg: 0, paint: 0, size: 17 }, c);
  }
}

// ---- サブ武器 --------------------------------------------------------------
// 投げる。落ちた所で land() が、置きもの(gear)にするかワープする
function toss(c, pitch) {
  const k = SUBS[c.kit], cost = k.cost / tank(c), free = eventIs("rain");
  if (c.throwAt > 0 || c.dive || c.roll > 0 || c.air || (!free && c.tea < cost)) return false;
  if (!free) c.tea -= cost;
  c.throwAt = 0.7; c.tosses = ((c.tosses || 0) + 1) % 10; add(c, "sub", 1);
  const flat = Math.cos(pitch) * LOB.v;
  shots.push({ id: shotId++, sub: c.kit, x: c.x, y: c.y, z: c.z + 20, vx: Math.cos(c.aim) * flat, vy: Math.sin(c.aim) * flat, vz: Math.sin(pitch) * LOB.v, g: LOB.g, aim: c.aim,
    dmg: 0, t: 0, size: 9, team: c.team, by: c, who: c });
  return true;
}
// 投げたサブが飛んでいる間。かべに当たったら真下に落ちる。まだ飛ぶなら true
function flySub(s, px, py, pz, land, hitWall) {
  if (!hitWall) { if (land) landSub(s, s.x, s.y, ground(s.x, s.y)); return !land; }
  if (blocked(px, py, s.z)) { landSub(s, px, py, support(px, py, pz)); return false; }   // かべの上にのった
  s.x = px; s.y = py; s.vx = s.vy = 0;
  if (s.z > ground(px, py)) return true;
  landSub(s, px, py, ground(px, py)); return false;
}
function landSub(s, x, y, z) {
  const c = s.who, k = SUBS[s.sub];
  if (s.sub === 5) {                                           // とびうつり玉
    if (Stage.atHome(3 - c.team, x, y, 13) || c.dead > 0 || c.team !== s.team || c.roll > 0 || Stage.outside(x, y, 13) || !Stage.onFloor(x, y)) return;
    fx.push(["warp", c.x | 0, c.y | 0, c.z | 0, x | 0, y | 0, z | 0, c.team]);
    Object.assign(c, { x, y, z: support(x, y, z + 2), vx: 0, vy: 0, vz: 0, air: null, onFloor: true, route: null, goal: null });
    paint(x, y, 34, c.team, c); return;
  }
  const mine = gear.filter((o) => o.by === c && o.kit === s.sub);
  if (mine.length >= k.max) gear.splice(gear.indexOf(mine[0]), 1);
  gear.push({ kit: s.sub, x, y, z, team: s.team, by: c, t: k.life, next: 0, aim: s.aim, hp: k.hp || 0 });
}
// せんべいバリア。a から b へまっすぐ行く間に、敵のバリアの面を通るなら、そのバリアを返す
function wallBetween(team, ax, ay, az, bx, by, bz) {
  for (const o of gear) {
    if (o.kit !== 7 || o.team === team || o.hp <= 0) continue;
    const cos = Math.cos(o.aim), sin = Math.sin(o.aim), da = (ax - o.x) * cos + (ay - o.y) * sin, db = (bx - o.x) * cos + (by - o.y) * sin;
    if (da * db > 0 || da === db) continue;
    const k = da / (da - db), x = ax + (bx - ax) * k - o.x, y = ay + (by - ay) * k - o.y, z = az + (bz - az) * k - o.z;
    if (Math.abs(y * cos - x * sin) < SUBS[7].near + 4 && z > -12 && z < 78) return o;
  }
  return null;
}
function crack(o, amount, team, who) { o.hp -= amount; spark(o, team, who); if (o.hp <= 0) fx.push(["splash", o.x | 0, o.y | 0, 40, o.team]); }
const walled = (c, o, amount) => { const w = wallBetween(c.team, c.x, c.y, c.z + 18, o.x, o.y, o.z + 18); if (w && w.struck !== tick) { w.struck = tick; crack(w, amount, c.team, c); } return !!w; };
const boomSub = (o, blast, power) => explode({ blast, power, team: o.team, by: o.by, who: o.by }, o.x, o.y);
function updateGear() {
  gear = gear.filter((o) => {
    const near = SUBS[o.kit].near;
    o.t -= DT; o.next -= DT;
    if (o.kit >= 6) return newGear(o, near);
    const foe = o.kit === 1 || o.kit === 2 ? all().find((c) => c.team !== o.team && c.dead <= 0 && c.safe <= 0 && Math.hypot(c.x - o.x, c.y - o.y) < near + (c.big || 0) && Math.abs(c.z - o.z) < 40) : null;
    if (o.kit === 0) { if (o.t > 0) return true; boomSub(o, 60, 0.75); return false; }
    if (o.kit === 1) {
      const nx = o.x + Math.cos(o.aim) * 230 * DT, ny = o.y + Math.sin(o.aim) * 230 * DT, stop = blocked(nx, ny, o.z + 4, 6);
      if (o.t <= 0 || foe || stop) { boomSub(o, 55, 0.7); return false; }
      o.x = nx; o.y = ny; o.z = support(nx, ny, o.z);
      if (o.next <= 0) { o.next = 0.08; paint(o.x, o.y, 15, o.team, o.by); }
      return true;
    }
    if (o.kit === 2) {
      if (!foe) return o.t > 0;
      for (const c of all()) if (c.team !== o.team && Math.hypot(c.x - o.x, c.y - o.y) < 60 + (c.big || 0)) c.sticky = 2.5;
      boomSub(o, 50, 0.4); return false;
    }
    if (o.kit === 3) {
      for (const c of slots) if (c.team === o.team && c.dead <= 0 && Math.hypot(c.x - o.x, c.y - o.y) < near && c.hp < fullHp(c) - 0.5) {
        c.hp = Math.min(fullHp(c), c.hp + 24 * DT);
        if (o.next <= 0) fx.push(["heal", c.x | 0, c.y | 0, c.z + 18 | 0, c.team, slots.indexOf(o.by)]);
      }
      if (o.next <= 0) o.next = 0.6;
      return o.t > 0;
    }
    if (o.next <= 0) {                                         // くるくるシャワー
      o.next = 0.12; o.aim += 0.8;
      const far = rand(25, near), x = o.x + Math.cos(o.aim) * far, y = o.y + Math.sin(o.aim) * far;
      if (!inWall(x, y)) paint(x, y, 14, o.team, o.by);
      for (const c of all()) if (c.team !== o.team && Math.hypot(c.x - o.x, c.y - o.y) < near + (c.big || 0)) damage(c, 2.2, o.team, o.by);
    }
    return o.t > 0;
  });
}

// 6 はじけるコーン / 7 せんべいバリア / 8 すいこみもち / 9 ぴゅんぴゅんソーダ / 10 おいかけひよこ。消えるなら false
function newGear(o, near) {
  const foe = (c) => c.team !== o.team && c.dead <= 0 && c.safe <= 0, far = (c) => Math.hypot(c.x - o.x, c.y - o.y);
  if (o.kit === 6) {
    if (o.next <= 0) {                                         // ポップコーンは、ふつうの弾として飛ぶ
      o.next = 0.13; const a = rand(0, 7), flat = rand(20, near);
      shots.push({ id: shotId++, x: o.x, y: o.y, z: o.z + 46, vx: Math.cos(a) * flat, vy: Math.sin(a) * flat, vz: 300, g: 640, dmg: 26, paint: 36, trail: 0, t: 0, blast: 0, splash: false, bounce: false, split: 0, home: 0, burst: 0, size: 8, team: o.team, by: o.by, who: o.by });
    }
    return o.t > 0;
  }
  if (o.kit === 7) return o.t > 0 && o.hp > 0;
  if (o.kit === 8) {
    for (const c of all()) {
      const d = far(c); if (!foe(c) || c.roll > 0 || c.air || c.big || d > near || d < 10 || Math.abs(c.z - o.z) > 45) continue;
      const x = c.x + (o.x - c.x) / d * 135 * DT, y = c.y + (o.y - c.y) / d * 135 * DT;
      if (!stuck(c, x, y) && Stage.onFloor(x, y)) { c.x = x; c.y = y; }
    }
    if (o.t > 0) return true;
    boomSub(o, 48, 0.5); return false;
  }
  if (o.kit === 9) {
    if (!o.wet) { o.wet = true; paint(o.x, o.y, 46, o.team, o.by); }
    for (const c of slots) if (c.team === o.team && c.dead <= 0 && far(c) < near && Math.abs(c.z - o.z) < 30) c.fizz = 3;
    return o.t > 0;
  }
  let to = null, best = 260;                                   // おいかけひよこ
  for (const c of all()) if (foe(c) && !c.dive && Math.abs(c.z - o.z) < 45 && far(c) - (c.big || 0) < best) { best = far(c) - (c.big || 0); to = c; }
  if (o.t <= 0 || (to && best < near)) { boomSub(o, 50, 0.55); return false; }
  if (to) { const off = Math.atan2(to.y - o.y, to.x - o.x) - o.aim; o.aim += clamp(Math.atan2(Math.sin(off), Math.cos(off)), -6 * DT, 6 * DT); }
  const step = (a) => { const x = o.x + Math.cos(a) * 175 * DT, y = o.y + Math.sin(a) * 175 * DT; if (blocked(x, y, o.z + 4, 7) || !Stage.onFloor(x, y)) return false; o.x = x; o.y = y; o.z = support(x, y, o.z); return true; };
  if (!step(o.aim)) { const turn = [0.8, -0.8, 1.6, -1.6, 3.1].find((a) => step(o.aim + a)); o.aim += turn ?? 0; }   // 壁にぶつかったら、よけて進む
  if (o.next <= 0) { o.next = 0.09; paint(o.x, o.y, 14, o.team, o.by); }
  return true;
}

// ---- SP --------------------------------------------------------------------
function special(c) {
  if (c.gauge < SP_NEED) return;
  c.gauge = 0; c.tea = 100; c.charge = 0; c.dive = false;
  if (c.team === 1) { c.roll = ROLL.time * (koshi.on ? 0.8 : 1); c.hp = Math.max(c.hp, fullHp(c)); }                             // もちんもちんコロコロ
  else turrets = [...turrets.filter((t) => t.by !== c), { x: c.x, y: c.y, z: support(c.x, c.y, c.z), hp: MACHINE, lit: 0, t: dango.on ? 2.4 : 4.8, cool: 0, aim: c.aim, team: 2, by: c }];   // 計算された機械。置けるのは1人1台で、前のは消える
  fx.push(["sp", c.x | 0, c.y | 0, c.team]);
}

function updateTurrets() {
  for (const t of turrets) {
    t.t -= DT; t.cool -= DT; t.lit -= DT;
    let foe = null, best = 210;
    for (const o of all()) {
      if (o.team === t.team || o.dead > 0 || o.safe > 0) continue;
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      if (d < best) { foe = o; best = d; }
    }
    t.aim = foe ? Math.atan2(foe.y - t.y, foe.x - t.x) : t.aim + 2.6 * DT;
    if (t.cool <= 0) {                                          // 敵との距離を計算して、ぴったり届くように撃つ
      t.cool = 0.23;
      const reach = foe ? best : rand(60, 210), ball = { v: 730, g: 1820, hold: 0.27 };
      t.pitch = solve(reach, foe ? foe.z - t.z - 4 : -18, ball);
      shoot(t, { spread: foe ? 0.05 : 0.15, ...ball, dmg: 10, paint: 19, trail: 8, size: 6 }, null);
    }
  }
  for (const t of turrets) if (t.hp <= 0) fx.push(["break", t.x | 0, t.y | 0, t.team]);
  turrets = turrets.filter((t) => t.t > 0 && t.hp > 0);
}

function explode(s, x, y) {
  const k = s.power || 1;
  const wide = s.dab || s.blast;                               // dab＝塗る広さだけを、爆発より小さくする時
  paint(x, y, wide, s.team, s.by);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + rand(-0.2, 0.2), d = wide * rand(1, 1.25);
    paint(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(14, 24), s.team, s.by);
  }
  for (const o of all()) {
    const d = Math.max(0, Math.hypot(o.x - x, o.y - y) - (o.big || 0));
    if (d < s.blast + 10) damage(o, (d < s.blast * 0.45 ? 110 : 50) * k, s.team, s.who);
  }
  hurtTurrets(x, y, s.blast, 110 * k, s.team, s.who);
  fx.push(["boom", x | 0, y | 0, s.blast, s.team]);
}

// 敵の台の上は、どんな高さからでも入れない
const stuck = (c, x, y) => blocked(x, y, c.z, 13) || Stage.atHome(3 - c.team, x, y, 13);
// いちばん近い、動ける場所へずらす
function free(c) {
  for (let r = 3; r <= 1200; r += r < 90 ? 3 : 20)
    for (let k = 0; k < 16; k++) {
      const x = c.x + Math.cos(k * Math.PI / 8) * r, y = c.y + Math.sin(k * Math.PI / 8) * r;
      if (!stuck(c, x, y) && Stage.onFloor(x, y)) { c.x = x; c.y = y; return; }
    }
}
function move(c, dx, dy) {
  if (c.air) {                                                 // もちトランポリンで飛んでいる
    const a = c.air, k = Math.min(1, a.t += DT / 1.3);
    c.x = a.x + (a.tx - a.x) * k; c.y = a.y + (a.ty - a.y) * k;
    c.z = a.z + (ground(a.tx, a.ty) - a.z) * k + Math.sin(Math.PI * k) * 190;
    if (k >= 1) { c.air = null; c.vz = c.vx = c.vy = 0; paint(c.x, c.y, 45, c.team, c); }
    return false;
  }
  const f = under(c), len = Math.hypot(dx, dy);
  let sp = c.dive && f === c.team ? 310 : 185;
  const a = armOf(c);
  if (a.kind === 1 && c.held) sp = a.run;
  if (a.kind === 2 && c.charge > 0) sp = 115;
  if (a.kind === 4 && c.team === 1) sp *= 0.88;
  if (a.spin && c.held) sp *= 0.75;
  if (f && f !== c.team) sp = 85;
  sp *= c.b.speed;
  sp *= Math.max(awake(c, "speed"), c.back > 0 ? BACK.speed : 1, c.fizz > 0 ? 1.35 : 1) * dango.slow(c);                     // おだんごを持つほど、少し遅い
  if (c.fizz > 0 && (c.fizz -= DT) % 0.25 < DT && len > 0.01) fx.push(["fizz", c.x | 0, c.y | 0, c.z | 0, c.team]);   // ぴゅんぴゅんソーダをふんだ
  if (c.sticky > 0) { c.sticky -= DT; sp *= 0.45; }            // ねばねばトラップをふんだ
  if (eventIs("fever")) sp *= 1.6;
  if (c.roll > 0) sp = ROLL.speed;                             // ころころは、覚醒・強化・フィーバーでも速くならない
  if (c.onFloor && inPond(c.x, c.y)) sp *= 0.5;
  if (c.onFloor && len > 0.01) {                               // のぼりは遅く、くだりは速い
    const slope = (ground(c.x + dx / len * 8, c.y + dy / len * 8) - ground(c.x, c.y)) / 8;
    sp *= clamp(1 - slope * 0.7, 0.6, 1.3);
  }
  const k = sp / Math.max(1, len), grip = Stage.current.ice && c.roll <= 0 ? 0.18 : 1;
  c.vx += (dx * k - c.vx) * grip; c.vy += (dy * k - c.vy) * grip;
  if (stuck(c, c.x, c.y)) free(c);                      // かべの中にはさまったら、外へ出す
  if (!stuck(c, c.x + c.vx * DT, c.y)) c.x += c.vx * DT; else c.vx = 0;
  if (!stuck(c, c.x, c.y + c.vy * DT)) c.y += c.vy * DT; else c.vy = 0;

  const riding = koshi.rides(c);
  if (c.onFloor && !riding) for (const [bx, by, bw, bh, vx, vy] of Stage.current.belts)   // 動く床
    if (c.x > bx && c.x < bx + bw && c.y > by && c.y < by + bh && !stuck(c, c.x + vx * DT, c.y + vy * DT)) { c.x += vx * DT; c.y += vy * DT; }

  // ジャンプと落下。壁より高く跳べば、壁の上に乗れる
  if (c.jump && c.onFloor) { add(c, "hop", 1); c.vz = 310; c.onFloor = false; }
  c.jump = false;
  const base = koshi.deck(c, support(c.x, c.y, c.z));
  if (c.onFloor && c.z - base < 8) c.z = base;               // みこしの台には、歩いてそのまま上がれる
  else {
    c.vz -= (Stage.current.low ? 330 : 800) * DT; c.z += c.vz * DT;
    c.onFloor = c.z <= base;
    if (c.onFloor) { c.z = base; c.vz = 0; }
  }
  if (c.onFloor && !riding) for (const [x, y, tx, ty] of Stage.current.pads)
    if (Math.hypot(c.x - x, c.y - y) < Stage.PAD) { c.air = { t: 0, x: c.x, y: c.y, z: c.z, tx, ty }; c.onFloor = false; fx.push(["splash", x, y, 30, c.team]); break; }
  return len > 0.01;
}

function rolling(c) {
  c.roll -= DT; c.held = false;
  const near = [0, 1, 2, 3, 4, 5].map((k) => [c.x + Math.cos(k * 1.047) * 34, c.y + Math.sin(k * 1.047) * 34]), flat = ([x, y]) => sameHeight(c, ground(x, y));
  if (near.every(flat) && flat([c.x, c.y])) paint(c.x, c.y, 52, c.team);
  else for (const p of [[c.x, c.y], ...near]) if (flat(p)) paint(...p, 20, c.team);   // 段のきわでは、同じ高さの所だけ塗る
  const back = c.back > 0 ? BACK.attack : 1;                   // ひくダメージに、覚醒の分は乗せない
  for (const o of all()) if (o.team !== c.team && o.ran <= 0 && sameHeight(c, o.z, o.big) && Math.hypot(o.x - c.x, o.y - c.y) < 46 + (o.big || 0) && damage(o, ROLL.dmg * back / Math.max(awake(c, "attack"), back), c.team, c)) { o.ran = ROLL.gap; fx.push(["splash", o.x | 0, o.y | 0, 40, c.team]); }
  hurtTurrets(c.x, c.y, 30, 200 * DT, c.team, c, true);
}

// ---- CPU の道さがし（26ピクセルの升目で、目的地までの歩数を数える）
const NAV = 26, NC = W / NAV, NR = H / NAV, walk = new Uint8Array(NC * NR);
let homeRoute = [];
const navAt = (x, y) => clamp(y / NAV | 0, 0, NR - 1) * NC + clamp(x / NAV | 0, 0, NC - 1);
function route(x, y) {
  const dist = new Int16Array(NC * NR).fill(-1), queue = [navAt(x, y)];
  dist[queue[0]] = 0;
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q], cx = k % NC;
    for (const n of [cx > 0 ? k - 1 : -1, cx < NC - 1 ? k + 1 : -1, k - NC, k + NC])
      if (n >= 0 && n < walk.length && walk[n] && dist[n] < 0) { dist[n] = dist[k] + 1; queue.push(n); }
  }
  return dist;
}
function makeRoutes() {
  for (let k = 0; k < walk.length; k++) walk[k] = inWall(k % NC * NAV + NAV / 2, (k / NC | 0) * NAV + NAV / 2, 14) ? 0 : 1;
  homeRoute = [null, route(BASE[1].x, BASE[1].y), route(BASE[2].x, BASE[2].y)];
}
// 3升先まで見て、まっすぐ行ける中でいちばん目的地に近い升目へ向かう
function follow(c, dist) {
  const at = navAt(c.x, c.y), cx = at % NC, cy = at / NC | 0;
  let best = Infinity, to = null;
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
    const x = cx + i, y = cy + j, k = y * NC + x;
    if (x < 0 || y < 0 || x >= NC || y >= NR || dist[k] < 0) continue;
    const px = x * NAV + NAV / 2, py = y * NAV + NAV / 2, score = dist[k] + Math.hypot(px - c.x, py - c.y) / NAV * 0.5;
    if (score >= best) continue;
    let clear = true;
    for (let s = 0.2; s <= 1 && clear; s += 0.2) clear = !blocked(c.x + (px - c.x) * s, c.y + (py - c.y) * s, c.z, 13);
    if (clear) { best = score; to = [px - c.x, py - c.y]; }
  }
  return to;
}

// ---- CPU -------------------------------------------------------------------
// 1人ずつ、性格（Stage.FOLKS）とうまさ（skill 0〜1）がちがう。人と同じように、見えたものだけに、少しおくれて反応する
// 強さ：0 よわい / 1 ふつう / 2 つよい。skill はその部屋の平均で、1人ずつ前後にばらつく
const LEVELS = [{ skill: 0.12, speed: 0.8 }, { skill: 0.5, speed: 1 }, { skill: 0.9, speed: 1 }];
let level = 1;
// 人がいるチームのCPUは、相手にも人がいなければ「ふつう」のまま。選んだ強さは相手のCPUに効く
function levelOf(c) {
  if (state !== "play") return LEVELS[1];
  const people = (t) => slots.some((o) => o.team === t && o.player);
  return LEVELS[people(c.team) && !people(3 - c.team) ? 1 : level];
}
// 試合のはじめに、だれが来るかを決める。同じチームに同じ人は2人いない
function cast() {
  for (const team of [1, 2]) {
    const list = Stage.FOLKS.map((_, i) => i).sort(() => Math.random() - 0.5);
    slots.filter((c) => c.team === team).forEach((c, n) => { const f = Stage.FOLKS[list[n % list.length]]; c.folk = list[n % list.length]; c.knack = f.skill + rand(-0.14, 0.14); });
  }
}
const mix = (a, b, k) => a + (b - a) * k;
const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
// c から o が見えるか（かべの向こうは見えない）
function sees(c, o) {
  const d = Math.hypot(o.x - c.x, o.y - c.y), n = Math.ceil(d / 26);
  for (let i = 1; i < n; i++) if (blocked(c.x + (o.x - c.x) * i / n, c.y + (o.y - c.y) * i / n, c.z + 20 + (o.z - c.z) * i / n, 0)) return false;
  return true;
}
let tide = { at: -1e9, lead: 0 };                             // もちたぴが何％勝っているか。ときどき数える
function leading(team) {
  if (tick - tide.at > 90 || tick < tide.at) { let v; if (dango.on) v = (dango.score[0] - dango.score[1]) / 2; else { const r = ratio(); v = r[0] - r[1]; } tide = { at: tick, lead: v }; }
  return team === 1 ? tide.lead : -tide.lead;
}
// 次に塗りに行く場所。塗れていない広さ・近さ・性格に合う深さ・なかまとかぶらないこと、で点をつける
function pickGoal(c, f, s) {
  const last = time < 45 ? (leading(c.team) > 3 ? -0.15 : leading(c.team) < -3 ? 0.12 : 0) : 0;   // さいごは、勝っていれば守り、負けていれば攻める
  const far = MEGA ? 1300 : W * 0.6, deep = clamp(f.deep + last, 0.1, 0.9);
  let best = null, top = -Infinity;
  for (let n = 0; n < 14; n++) {
    const x = clamp(c.x + rand(-far, far), 40, W - 40), y = clamp(MEGA ? c.y + rand(-far, far) : rand(40, H - 40), 40, H - 40);
    if (Stage.outside(x, y, 16) || inWall(x, y, 16) || inPond(x, y) || !(homeRoute[c.team][navAt(x, y)] >= 0)) continue;
    let want = 0;
    for (const a of [-55, 0, 55]) for (const b of [-55, 0, 55]) { const o = ownerAt(x + a, y + b); want += o === c.team ? 0 : o ? 1.2 : 1; }
    let score = want / 9 - Math.hypot(x - c.x, y - c.y) / (MEGA ? 1500 : 1100) - Math.abs((c.team === 1 ? x / W : 1 - x / W) - deep) * 1.1 + rand(0, 0.5 - 0.4 * s);
    for (const o of slots) if (o !== c && o.team === c.team && o.dead <= 0 && o.goal && !o.player && Math.hypot(o.goal.x - x, o.goal.y - y) < 240) score -= 0.3;
    if (score > top) { top = score; best = { x, y }; }
  }
  return best || { x: BASE[c.team].x, y: BASE[c.team].y };
}
// まわりを見て、だれとどう戦うかを決める（1秒に7回くらい）
function look(c, m, f, s, range) {
  const sight = Math.max(range + 70, 300) * mix(0.8, 1.35, s);
  let foe = null, top = Infinity; m.foes = m.pals = 0;
  for (const o of all()) {
    if (o === c || o.dead > 0 || o.hp <= 0) continue;
    const d = Math.hypot(o.x - c.x, o.y - c.y) - (o.big || 0);
    if (o.team === c.team) { if (d < 300) m.pals++; continue; }
    if (d > sight || (o.dive && under(o) === o.team && d > 45)) continue;
    const front = Math.abs(turnTo(c.aim, Math.atan2(o.y - c.y, o.x - c.x))) < 1.15;
    if (!front && d > 95 && m.foe !== o && !(c.hurtBy === o && tick - c.hurtAt < 25)) continue;   // うしろは、撃たれるまで気づかない
    if (!sees(c, o)) continue;
    m.foes++;
    let v = d * (o.safe > 0 ? 2.5 : 1) * (m.foe === o ? 0.75 : 1);
    if (s > 0.4) v *= mix(0.55, 1, clamp(o.hp / 100, 0, 1)) * (o.hold ? 0.7 : 1) * (slots.some((q) => q !== c && q.team === c.team && q.mind?.foe === o) ? 0.85 : 1);   // 弱った相手、なかまがねらう相手から
    if (v < top) { top = v; foe = o; }
  }
  if (!foe && s > 0.3) for (const t of turrets) { const d = Math.hypot(t.x - c.x, t.y - c.y); if (t.team !== c.team && d < range + 40 && d < top && sees(c, t)) { top = d; foe = t; } }
  if (foe && foe !== m.foe) { m.react = mix(0.55, 0.14, s) * rand(0.8, 1.3); m.hide = !m.last && f.sneak > Math.random() && under(c) === c.team ? 2.6 : 0; }
  m.foe = foe;
  if (foe) { m.last = { x: foe.x, y: foe.y }; m.lost = 2.4 * f.bold + 0.4; }
  // にげるか、つづけるか
  const hp = c.hp / fullHp(c), timid = 1.35 - f.bold;
  const danger = hp < mix(0.12, 0.42, s) * timid || (s > 0.35 && foe && !c.awake && ((foe.awake && f.bold < 0.85) || m.foes > m.pals + 2) && hp < 0.95 * timid);
  if (!m.flee && danger && c.roll <= 0) { m.flee = true; m.fled = 0; }
  if (m.flee && ((hp > 0.85 && c.tea > 60) || m.fled > 7)) m.flee = false;
}
// CPU：性格とうまさに合わせて、塗る・戦う・にげる・待ちぶせる・なかまと動く、をえらぶ
function cpu(c) {
  const lv = levelOf(c), f = Stage.FOLKS[c.folk], m = c.mind ||= { react: 0, miss: 0, missTo: 0, missT: 0, side: Math.random() < 0.5 ? 1 : -1, sideT: 0, pause: rand(0, 0.7), lost: 0, hide: 0, joy: 0, foe: null, last: null, spot: null, spotT: 0, flee: false, fled: 0, sx: 0, sy: 0, shy: rand(0, 1), foes: 0, pals: 0, burst: 0, n: slots.indexOf(c) };
  const s = clamp(lv.skill + c.knack, 0, 1);
  if (!c.air && Stage.atHome(c.team, c.x, c.y) && c.z > ground(c.x, c.y) + 60) {   // 台の上：トランポリンで飛び出す
    if ((m.pause -= DT) > 0) { move(c, 0, 0); return; }
    const own = Stage.current.pads.filter(([x, y]) => Stage.atHome(c.team, x, y)), [x, y] = own[c.exit ??= Math.random() * own.length | 0], d = Math.hypot(x - c.x, y - c.y) || 1;
    c.aim = c.team === 1 ? 0 : Math.PI; c.dive = false; move(c, (x - c.x) / d, (y - c.y) / d); return;
  }
  c.exit = undefined;
  c.cool -= DT * Math.max(0, s - 0.7) * 2;
  const a = armOf(c), range = a.range, ball = a.ball, near = a.kind === 1 || a.kind === 5 || !!a.reach;
  m.n++; if (m.n % 4 === 0) look(c, m, f, s, range);
  if (m.foe && (m.foe.dead > 0 || m.foe.hp <= 0)) m.foe = null;
  const foe = m.foe, foeD = foe ? Math.hypot(foe.x - c.x, foe.y - c.y) : Infinity;
  m.react -= DT; m.pause -= DT; m.joy -= DT; m.hide -= DT; if (!foe) m.lost -= DT; if (m.flee) m.fled += DT;
  if (m.lost <= 0 && !foe) m.last = null;

  // ---- どこへ行くか
  c.think -= DT;
  let bring = null, job = false;
  if (tower.on) { if (c.think <= 0 || !c.goal) { const p = tower.errand(c) || [c.x, c.y]; c.goal = { x: p[0], y: p[1] }; c.route = route(p[0], p[1]); c.think = tower.hurry ? 0.4 : 1.2; } }
  if (dango.on && !(MEGA && c.i > 6 && !c.hold)) {              // おだんごあつめ：拾いに行くか、陣地へ運ぶか。メガバトルでは3人が、拾わずに戦って塗る
    const want = dango.want(c, time);
    if (want === "home") { bring = homeRoute[c.team]; c.goal = BASE[c.team]; c.route = bring; c.wanted = 0; }
    else if (want) { if (c.wanted !== want.id || !c.route) { c.wanted = want.id; c.goal = { x: want.x, y: want.y }; c.route = route(want.x, want.y); } bring = c.route; c.think = 3; }
    else c.wanted = 0;
  }
  const ride = koshi.on && koshi.rides(c);
  if (koshi.on) {                                              // みこし：乗るのがすきな人から順に向かう。押されたら、守りに行く人をふやす
    let rank = 0; for (const o of slots) if (o !== c && o.team === c.team && (o.player ? o.i < c.i : Stage.FOLKS[o.folk].push > f.push)) rank++;
    if (rank < PUSH || (koshi.danger(c.team) > 0.3 && rank < PUSH + 4) || (rank === PUSH && !slots.some((o) => o !== c && o.team === c.team && koshi.rides(o)))) { c.goal = { x: koshi.x, y: koshi.y }; bring = c.route = toKoshi(); c.think = 1; job = true; }
  }
  if (!tower.on && !bring && !foe && f.pal > m.shy && !m.flee) {             // なかま思い：近くのなかまについて行く
    if (c.think <= 0 || !c.goal) {
      let pal = null, best = MEGA ? 900 : 1100;
      for (const o of slots) if (o !== c && o.team === c.team && o.dead <= 0 && !o.air && !Stage.atHome(o.team, o.x, o.y)) { const d = Math.hypot(o.x - c.x, o.y - c.y) * (o.player ? 0.6 : 1); if (d < best) { best = d; pal = o; } }
      if (pal) { c.goal = { x: pal.x, y: pal.y }; c.route = route(pal.x, pal.y); c.think = rand(1.5, 2.5); }
    }
  }
  if (!bring && !foe && m.last && m.lost > 0 && !m.flee && f.bold > 0.5 && Math.hypot(m.last.x - c.x, m.last.y - c.y) > 40) { if (!m.hunt) { m.hunt = true; c.goal = m.last; c.route = route(m.last.x, m.last.y); c.think = 2; } }   // 見失った所を、見に行く
  else if (m.hunt && !foe) { m.hunt = false; if (!bring) c.think = 0; }
  if (!tower.on && !bring && (c.think <= 0 || !c.goal || Math.hypot(c.goal.x - c.x, c.goal.y - c.y) < 34)) {
    c.think = rand(5, 9); c.goal = pickGoal(c, f, s); c.route = route(c.goal.x, c.goal.y);
    if (!foe && Math.random() < (1 - s) * 0.45 * f.lazy) m.pause = rand(0.3, 1.1);   // 次はどこへ行こうかな、と立ちどまる
  }

  // ---- 必殺技とエネルギー
  if (c.gauge >= SP_NEED && c.roll <= 0 && !c.air) {
    const hot = c.team === 1 ? (foe && foeD < 220 && m.react <= 0) : (foe && foeD < 230) || (koshi.on && ride);
    if (hot ? Math.random() < DT * (0.5 + 2.5 * s) * (m.foes > 1 || c.hp < 45 ? 2.5 : 1) : Math.random() < DT * (time < 25 ? 0.5 : 0.03)) special(c);
  }
  const low = a.kind === 4 ? a.cost : Math.max(mix(5, 14, s), a.kind === 2 ? 0 : a.cost);
  if (c.tea < low) c.resting = true;
  if (c.tea > (foe ? 45 : 80)) c.resting = false;
  const back = m.flee || c.resting, on = under(c) === c.team;

  // ---- どう動くか
  let dx = 0, dy = 0, swim = false, still = false;
  const way = (r) => { const w = r && follow(c, r); if (!w) return false; const d = Math.hypot(...w) || 1; dx = w[0] / d; dy = w[1] / d; return true; };
  const toward = (x, y) => { const d = Math.hypot(x - c.x, y - c.y) || 1; dx = (x - c.x) / d; dy = (y - c.y) / d; };
  if (c.roll > 0) { foe ? toward(foe.x, foe.y) : m.last ? toward(m.last.x, m.last.y) : way(c.route) || toward(c.goal.x, c.goal.y); }
  else if (ride && job && !(m.flee && c.hp < 25)) {            // 乗ったら、おりずに守る
    const mx = koshi.x + Math.cos(c.i * 2) * 20 - c.x, my = koshi.y + Math.sin(c.i * 2) * 20 - c.y, d = Math.hypot(mx, my);
    if (d > 8) { dx = mx / d * 0.5; dy = my / d * 0.5; }
  } else if (back) {                                           // にげる・ためる：自分の色にもぐって休む
    swim = on;
    if (foe && foeD < range + 160 || !on) { if (tower.on) { if (foe) toward(2 * c.x - foe.x, 2 * c.y - foe.y); else way(c.route); } else way(homeRoute[c.team]); if (foe && foeD < 90 && !dx && !dy) toward(2 * c.x - foe.x, 2 * c.y - foe.y); }
    else still = true;
  } else if (foe && !(bring && (c.hold || foeD > range * 0.7))) {
    if (m.hide > 0 && on && foeD > range * 0.6) { swim = still = true; }   // 待ちぶせ：もぐったまま、近くに来るまで待つ
    else {
      toward(foe.x, foe.y); const ux = dx, uy = dy;
      const best = near ? (a.kind === 1 ? 20 : range * 0.6) : range * mix(0.55, 0.85, 1 - f.bold), go = clamp((foeD - best) / 70, s > 0.3 ? -1 : -0.2, 1);
      if ((m.sideT -= DT) <= 0) { m.sideT = rand(0.35, 1.2); m.side = Math.random() < 0.65 ? -m.side : m.side; }
      const str = near && foeD > 110 ? 0.3 : mix(0.15, 1, s) * (a.kind === 2 ? 0.7 : 1);
      dx = ux * go - uy * m.side * str; dy = uy * go + ux * m.side * str;
      const fl = (k) => ownerAt(c.x + k * dx * 45, c.y + k * dy * 45);
      if (!Stage.onFloor(c.x + dx * 40, c.y + dy * 40) || (s > 0.45 && fl(1) && fl(1) !== c.team && Math.random() < 0.1)) { m.side *= -1; dx = ux * go; dy = uy * go; }
      swim = s > 0.35 && foeD > range + 25 && on && fl(1) === c.team;      // 遠い相手には、もぐって近づく
      if (c.onFloor && foeD < range && Math.random() < DT * f.hop * mix(0.3, 1.3, s)) c.jump = true;
    }
  } else if (m.pause > 0 && !bring) { still = true; }
  else {
    way(c.route) || toward(c.goal.x, c.goal.y);
    if (bring && Math.hypot(c.goal.x - c.x, c.goal.y - c.y) < 50) toward(c.goal.x, c.goal.y);
    const mine = (d) => ownerAt(c.x + dx * d, c.y + dy * d) === c.team;
    swim = on && mine(35) && (mine(75) || c.dive) && (s > 0.2 || c.tea < 50) && Math.hypot(c.goal.x - c.x, c.goal.y - c.y) > 90;   // 自分の色の上は、泳いだ方が速い
  }
  if (still) dx = dy = 0;
  const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
  dx *= lv.speed; dy *= lv.speed;
  if (m.joy > 0 && !foe && c.onFloor) c.jump = true;           // たおして大よろこび

  // ---- どこをねらうか。人の手のように、おくれて向き、少しずれる
  if ((m.missT -= DT) <= 0) { m.missT = rand(0.25, 0.7); m.missTo = rand(-1, 1) * mix(0.34, 0.025, Math.sqrt(s)) * (c.vx * c.vx + c.vy * c.vy > 4000 ? 1 : 0.7); }
  m.miss += (m.missTo - m.miss) * 0.18;
  let want = c.aim, far = 140, tz = null;
  if (foe) {
    const t = ball && s > 0.3 ? foeD / ball.v * Math.min(1, s * 1.3) : 0, x = foe.x + (foe.vx || 0) * t, y = foe.y + (foe.vy || 0) * t;
    want = Math.atan2(y - c.y, x - c.x) + m.miss; far = foeD; tz = foe.z + 14;
  } else if (still) want = c.aim + Math.sin(time * 1.7 + c.i) * 0.08;                                  // きょろきょろする
  else {
    if ((m.spotT -= DT) <= 0) {                               // 行く手のまわりで、まだ塗れていない所を見つけて塗る
      m.spotT = rand(0.2, 0.45); const base = Math.atan2(dy, dx), r = Math.min(150, range * 0.75); let top = -9; m.spot = null;
      for (const k of [0, -0.35, 0.35, -0.75, 0.75, -1.2, 1.2]) for (const d of [r * 0.55, r]) {
        const x = c.x + Math.cos(base + k) * d, y = c.y + Math.sin(base + k) * d, o = ownerAt(x, y), v = (o === c.team ? -2 : o ? 1.3 : 1) - Math.abs(k) * 0.35 + rand(0, 0.5);
        if (v > top && Stage.onFloor(x, y) && !inWall(x, y)) { top = v; m.spot = { x, y, open: o !== c.team }; }
      }
    }
    if (m.spot) { want = Math.atan2(m.spot.y - c.y, m.spot.x - c.x); far = Math.max(30, Math.hypot(m.spot.x - c.x, m.spot.y - c.y)); }
    else want = Math.atan2(dy, dx);
    want += m.miss * 0.6;
  }
  const off = turnTo(c.aim, want), turn = mix(4, 13, s) * DT; c.aim = turnTo(0, c.aim + clamp(off * mix(0.25, 0.5, s), -turn, turn));
  if (tz === null) tz = ground(c.x + Math.cos(c.aim) * far, c.y + Math.sin(c.aim) * far);
  c.pitch = solve(far, tz - c.z - 18, ball);

  // ---- うごく
  if (!still && (dx || dy) && blocked(c.x + dx * 26, c.y + dy * 26, c.z, 13)) { if (Math.random() < 0.06) c.jump = true; if (c.onFloor && !c.jump) [dx, dy] = m.side > 0 ? [-dy, dx] : [dy, -dx]; }
  if (m.n % 24 === 0) {                               // 動きたいのに進めていなければ、道をかえる
    if (!still && !ride && !c.air && Math.hypot(c.x - m.sx, c.y - m.sy) < 14 && (dx || dy)) { m.side *= -1; c.jump = true; if (!bring && !foe) c.think = 0; }
    m.sx = c.x; m.sy = c.y;
  }
  // うつかどうか
  const lined = Math.abs(turnTo(c.aim, want)) < (near ? 0.5 : 0.3), reach = near ? range + 15 : range + 25;
  if ((m.burst -= DT) < -mix(1.1, 6, s)) m.burst = mix(0.55, 0.12, s);                                   // ときどき手がとまる。へたなほど長い
  let held = m.burst <= 0 && !still && !swim;
  if (foe) held = held && m.react <= 0 && lined && foeD < reach && !(m.hide > 0 && foeD > range * 0.6);
  else held = held && !c.resting && (!on || !!m.spot?.open || a.kind === 1);
  if (foe && foeD >= reach && !swim && !on) held = m.burst <= 0 && !c.resting;                                          // 遠ければ、近づく道を塗る
  if (back && !on && c.tea > 12) held = true;                                                             // 足もとを塗って、にげ道を作る
  c.dive = swim && c.roll <= 0;
  if (held || (foe && foeD < range && m.react <= 0 && !back && !(m.hide > 0))) c.dive = c.dive && back;
  const moving = move(c, dx, dy);
  if (c.roll > 0) return rolling(c);
  if (c.kit === 3 ? c.tea > 56 : !back && c.tea > 70 && m.react <= 0) if (!foe || lined) cpuSub(c, foe, foeD, { fire: mix(0.5, 1.1, s) * f.sub });
  if (a.kind === 2) held = held && c.charge < (foe ? mix(0.6, 0.95, clamp(foeD / range, 0, 1)) : 0.9);   // たまったら撃つ
  if (a.kind === 1 && foe && c.cool <= 0 && foeD < 100) c.held = false;
  weapon(c, held, moving);
}
function cpuSub(c, foe, foeD, lv) {
  const k = c.kit, now = (n) => Math.random() < DT * n * lv.fire, near = (d) => toss(c, solve(d, -18, LOB));
  if (k === 3) { if (c.hp < fullHp(c) * 0.7 && now(0.8)) near(30); }
  else if (k === 7) { if (foe && foeD > 70 && now(0.4)) near(45); }
  else if (k === 9) { if (c.fizz <= 0 && now(0.15)) near(70); }
  else if (k === 5) { if (!foe && now(0.1)) near(200); }
  else if (k === 2 || k === 4 || k === 6) { if (now(foe ? 0.3 : 0.08)) near(foe ? Math.min(foeD, 180) : 90); }
  else if (foe && foeD > 90 && foeD < 230 && now(k ? 1 : 0.12)) toss(c, solve(foeD, foe.z - c.z - 18, LOB));
}

function human(c, input) {
  c.aim = input.aim; c.pitch = input.pitch; c.jump = input.jump;
  c.dive = input.dive && c.roll <= 0;
  if (input.sp) special(c);
  if (input.sub) { input.sub = false; toss(c, input.lob); }
  const moving = move(c, input.dx, input.dy);
  if (c.roll > 0) return rolling(c);
  weapon(c, input.shoot, moving);
}

// 覚醒が切れるまでの残り秒数。切れない間は 0
const calmLeft = (c) => c.awake && !tower.on ? Math.max(0.01, AWAKE_TIME - c.calm) : 0;
function update() {
  if (intro > 0) {                                             // 登場とカウントダウンの間は、時間も止めておく
    intro -= DT;
    for (const p of clients.values()) if (p.slot >= 0) { slots[p.slot].aim = p.input.aim; p.input.sub = false; }
    return;
  }
  time -= DT;
  if (tower.on) { if (!tower.tick()) return; tower.bangs(); }
  else { if (time <= 0 || (dango.on && dango.tick(DT)) || (koshi.on && koshi.tick(DT))) return finish(); updateEvent(); }
  for (const c of slots) {
    if (c.dead > 0) { c.dead -= DT; if (c.dead <= 0) { respawn(c); if (!tower.on) c.back = BACK.time; } continue; }
    // 出てきてから、こうげきするか台をおりるまでは守られている。おりたあとも少しの間だけ
    if (c.fresh) { const p = c.player && clients.get(c.player); if (!c.air && c.safe > 0 && Stage.atHome(c.team, c.x, c.y) && !(p && (p.input.shoot || p.input.sub || p.input.sp))) c.safe = BACK.safe; else c.fresh = false; }
    if (!c.fresh) c.back = Math.max(0, c.back - DT);
    c.fill = Math.min(SP_NEED * 0.2, Math.max(0, c.fill) + SP_NEED / SP_WAIT * c.b.sp * DT);
    c.cool -= DT * awake(c, "rate") * c.b.rate; c.throwAt -= DT; c.safe -= DT; c.ran -= DT; c.lit -= DT; c.soft -= DT;
    const p = state === "play" && c.player && clients.get(c.player);
    const ox = c.x, oy = c.y; p ? human(c, p.input) : cpu(c);
    const gone = Math.hypot(c.x - ox, c.y - oy); if (!c.air && gone < 40) add(c, "walk", gone); if (c.dive && under(c) === c.team) add(c, "dive", DT); add(c, "on", DT);
    if (c.awake && !tower.on && (c.calm += DT) >= AWAKE_TIME) { c.awake = false; c.streak = 0; c.calm = 0; c.hp = Math.min(c.hp, fullHp(c)); fx.push(["calm", slots.indexOf(c)]); }
    const f = under(c);
    c.tea = eventIs("rain") ? 100 : Math.min(100, c.tea + DT * (c.dive && f === c.team ? 55 : 6));
    if (f && f !== c.team && c.safe <= 0 && c.roll <= 0) c.hp = Math.max(Math.min(c.hp, 25), c.hp - DT * 12);
    else c.hp = Math.min(fullHp(c), c.hp + DT * (c.dive || eventIs("rain") ? 50 : 15) * c.b.heal * (c.back > 0 ? BACK.heal : 1));
  }
  updateTurrets(); updateGear(); dripping();
  falls = falls.filter((m) => {
    m.t -= DT;
    if (m.t > 0) return true;
    explode({ blast: 90, team: m.team, power: m.power, who: m.who }, m.x, m.y);
    return false;
  });
  const born = [];                                             // このとき新しく生まれた弾
  shots = shots.filter((s) => {
    s.t -= DT; const drop = s.hold > 0 ? Math.max(0, DT - s.hold) : DT; s.hold -= DT; s.vz -= s.g * drop;   // はじめは、まっすぐ飛ぶ
    if (s.home) chase(s);
    if (s.back !== undefined) return boomerang(s);
    const px = s.x, py = s.y, pz = s.z;
    s.x += s.vx * DT; s.y += s.vy * DT; s.z += s.vz * DT + s.g * drop * (DT - drop / 2);   // コマの間の落ち方も正しく足して、ねらった所に落とす
    const mx = (px + s.x) / 2, my = (py + s.y) / 2, mz = (pz + s.z) / 2;   // 速い弾がうすい壁や人をすりぬけないように、とちゅうも調べる
    if (!Stage.beyond(mx, my) && blocked(mx, my, mz)) { s.x = mx; s.y = my; s.z = mz; }
    const hit = (o, r) => hits(o, s.x, s.y, s.z, r) || hits(o, mx, my, mz, r);
    if (s.z < -500) return false;                              // 床のない所では、ずっと下まで落ちて見えなくなる
    const hitWall = !Stage.beyond(s.x, s.y) && blocked(s.x, s.y, s.z), floor = ground(s.x, s.y);
    const land = hitWall || (s.z <= floor && s.z > floor - 60 && Stage.onFloor(s.x, s.y));
    const shield = gear.length ? wallBetween(s.team, px, py, pz, s.x, s.y, s.z) : null;
    if (shield) { crack(shield, s.sub !== undefined ? 0 : s.blast ? 110 * (s.power || 1) : s.dmg, s.team, s.who); if (s.sub !== undefined) { s.x = px; s.y = py; s.vx = s.vy = 0; } else { if (s.blast) explode(s, px, py); return false; } }
    if (s.sub !== undefined) return flySub(s, px, py, pz, land, hitWall);
    const lx = hitWall ? px : s.x, ly = hitWall ? py : s.y;
    if (!land && s.trail && Stage.onFloor(s.x, s.y)) trail(s, px, py, pz);
    const target = all().find((c) => c.team !== s.team && c.dead <= 0 && c.safe <= 0 && hit(c, (c.roll > 0 ? 28 : 13) + s.size));
    const machine = turrets.find((t) => t.team !== s.team && hit(t, 14 + s.size));
    // 味方はすりぬけて、1つの弾で1人1回だけ回復する
    if (s.dmg && s.who) for (const c of slots)
      if (c.team === s.team && c !== s.who && !s.healed?.includes(c) && hit(c, 13 + s.size)) { (s.healed ||= []).push(c); mend(c, s.dmg * MEND, s.who); }
    if (s.blast) {
      if (!land && !target && !machine) return true;
      explode(s, lx, ly);
      for (let i = 0; i < s.split; i++) {                      // ぶんれつもち砲：小さなもちが四方へ飛んで、もう一度爆発する
        const t = (i + 0.5) / s.split * Math.PI * 2;
        born.push({ ...s, id: shotId++, x: lx, y: ly, z: Math.max(s.z, floor) + 6, vx: Math.cos(t) * 162, vy: Math.sin(t) * 162, vz: 324, blast: 32, dab: 24, power: 0.35, split: 0, hold: 0, size: 10, healed: null });
      }
      return false;
    }
    if (s.burst && (land || target || machine || (s.vz < 0 && s.z - floor < 75 && Stage.onFloor(s.x, s.y)))) {   // はなびづつ：ねらった所の少し上ではじける
      for (let i = 0; i < s.burst; i++) {
        const t = i / s.burst * Math.PI * 2, far = i % 2 ? 256 : 128;
        born.push({ ...s, id: shotId++, x: lx + Math.cos(t) * 30, y: ly + Math.sin(t) * 30, z: Math.max(s.z, floor) + 14, vx: Math.cos(t) * far, vy: Math.sin(t) * far, vz: 122, dmg: s.dmg * 0.5, paint: 25, trail: 9, burst: 0, splash: false, hold: 0, size: 6, healed: null });
      }
      fx.push(["splash", lx | 0, ly | 0, 40, s.team]); s.burst = 0;   // しんは、そのままねらった所へ落ちる
    }
    if (target) { damage(target, s.dmg, s.team, s.who); paint(s.x, s.y, 14, s.team, s.by); return false; }
    if (machine) { hurtTurret(machine, s.dmg, s.team, s.who); return false; }
    if (!land) return true;
    paint(lx, ly, s.paint, s.team, s.by);
    if (s.splash) {                                                 // おたま：着地でもはねる
      for (const o of all()) if (Math.hypot(o.x - lx, o.y - ly) < 36) damage(o, s.dmg * 0.6, s.team, s.who);
      if (!Stage.outside(lx, ly)) fx.push(["splash", lx | 0, ly | 0, s.paint, s.team]);
    }
    if (s.bounce && !hitWall) {                                // はねる。壁や敵に当たるか、外へ落ちるまで続く
      const flat = Math.hypot(s.vx, s.vy) || 1, k = Math.max(1, 270 / flat);   // その場ではね続けないように、前へ進む速さは保つ
      s.z = floor + 1; s.vz = 310; s.vx *= k; s.vy *= k; s.healed = null; return true;
    }
    return false;
  });
  shots.push(...born);
}

function chase(s) {                                            // おっかけだんご：前の方にいる近くの敵へ曲がる
  const sp = Math.hypot(s.vx, s.vy) || 1, now = Math.atan2(s.vy, s.vx); let best = 240, to = null;
  for (const o of all()) {
    if (o.team === s.team || o.dead > 0 || o.safe > 0 || o.dive) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y), off = Math.cos(Math.atan2(o.y - s.y, o.x - s.x) - now);
    if (d < best && off > 0.4) { best = d; to = o; }
  }
  if (!to) return;
  const off = Math.atan2(to.y - s.y, to.x - s.x) - now, a = now + clamp(Math.atan2(Math.sin(off), Math.cos(off)), -s.home * DT, s.home * DT);
  s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp;
  s.vz += clamp((to.z + 15 - s.z) * sp / Math.max(best, 30) - s.vz, -700 * DT, 700 * DT);
}
function boomerang(s) {                                        // せんべいブーメラン：行って、投げた人の所へもどる。敵はつらぬく
  const w = s.who, home = s.back <= 0, sp = home ? 860 : 0;
  s.back -= DT;
  if (home) {
    const dx = w.x - s.x, dy = w.y - s.y, dz = w.z + 18 - s.z, d = Math.hypot(dx, dy, dz) || 1;
    if (d < 24 || w.dead > 0 || s.back < -1.5) return false;
    s.vx = dx / d * sp; s.vy = dy / d * sp; s.vz = dz / d * sp;
  }
  const nx = s.x + s.vx * DT, ny = s.y + s.vy * DT, nz = s.z + s.vz * DT;
  const shield = gear.length ? wallBetween(s.team, s.x, s.y, s.z, nx, ny, nz) : null; if (shield) crack(shield, s.dmg, s.team, w);
  if (shield || blocked(nx, ny, nz) || (nz < ground(nx, ny) && Stage.onFloor(nx, ny))) {
    if (home) return false;                                    // 帰り道のじゃまな壁に当たると、こわれる
    s.back = 0; s.struck = null;
  } else { s.x = nx; s.y = ny; s.z = nz; if (!home && s.back <= 0) s.struck = null; }
  if (Stage.onFloor(s.x, s.y)) trail(s, s.x - s.vx * DT, s.y - s.vy * DT, s.z);
  const once = (o) => !s.struck?.includes(o) && hits(o, s.x, s.y, s.z, 14 + s.size) && (s.struck ||= []).push(o);
  for (const o of all()) if (o.dead <= 0 && o !== w && (o.team === s.team || o.safe <= 0) && once(o)) o.team === s.team ? mend(o, s.dmg * MEND, w) : damage(o, s.dmg, s.team, w);
  for (const t of turrets) if (t.team !== s.team && once(t)) hurtTurret(t, s.dmg, s.team, w);
  return true;
}

function snapshot() {
  return {
    type: "s", n: tick, state, time, result, intro: +Math.max(0, intro).toFixed(2), best: state === "result" && result ? best : null, ...(state === "result" && result && stars ? { stars } : {}),
    event: event && [event.kind, Math.ceil(event.t), Math.round(event.y || 0), event.done ? 1 : 0],
    chars: slots.map((c) => {
      const p = c.player && clients.get(c.player);
      return [Math.round(c.x), Math.round(c.y), +c.aim.toFixed(2), Math.ceil(c.dead),
        c.dive && under(c) === c.team ? 1 : 0, c.safe > 0 ? 1 : 0, Math.round(c.tea), p ? p.name : "",
        c.weapon, +c.charge.toFixed(2), armOf(c).kind === 1 && c.held ? 1 : 0, Math.round(c.hp),
        +(c.gauge / SP_NEED).toFixed(2), c.roll > 0 ? 1 : 0, Math.round(c.z), +c.pitch.toFixed(2),
        c.streak, p && p.ready ? 1 + p.mode : 0, Math.round(fullHp(c)), c.kit, Math.round(c.tea * tank(c)), Math.ceil(calmLeft(c)), Math.ceil(c.back), Math.round(100 * tank(c)), c.folk, (c.tosses || 0) * 10 + (c.acts || 0)];
    }),
    shots: shots.map((s) => [s.id, Math.round(s.x), Math.round(s.y), Math.round(s.z), s.size, s.team, ...(s.back !== undefined ? [1] : s.trail ? [] : s.sub !== undefined ? [0, 1, s.sub] : [0, 1])]).concat(tower.on ? tower.orbs() : []),
    turrets: turrets.map((t) => [Math.round(t.x), Math.round(t.y), +t.aim.toFixed(2), Math.round(t.z), +Math.max(0, t.hp / MACHINE).toFixed(2)]),
    gear: gear.map((o) => [o.kit, Math.round(o.x), Math.round(o.y), Math.round(o.z), o.team, +o.t.toFixed(1), ...(o.kit === 7 || o.kit === 10 ? [+o.aim.toFixed(2)] : []), ...(o.kit === 7 ? [+(o.hp / SUBS[7].hp).toFixed(2)] : [])]),
    tower: tower.view(), dango: dango.view(), koshi: koshi.view(),
    falls: falls.map((m) => [Math.round(m.x), Math.round(m.y), +m.t.toFixed(2), m.team]),
  };
}

// タイマーの間隔はパソコンによってずれるので、本当に過ぎた時間の分だけ進める
let lastTime = 0, behind = 0;
function loop() {
  const now = Date.now();
  behind = Math.min(behind + (now - lastTime) / 1000, 0.2); lastTime = now;
  for (; behind >= DT; behind -= DT) step();
}
function step() {
  if (state === "play" || state === "demo") update();
  else if (state === "lobby" || (resultWait -= DT) <= 0) start(-1, true);
  tick++; remember();
  if (tick % 2) return;                       // 配信は1秒に15回
  if (fx.some((e) => e[0] === "wipe")) { broadcast({ type: "fx", events: fx.filter((e) => e[0] === "wipe") }); fx = fx.filter((e) => e[0] !== "wipe"); }
  if (ops.length) { broadcast({ type: "paint", ops }); ops = []; }
  if (fx.length) { broadcast({ type: "fx", events: fx }); fx = []; }
  broadcast(snapshot());
}

// want のチーム(1か2)の空き枠に入る。おまかせ(0)なら人数が少ない方。空きがなければもう一方、それもなければ観戦
function takeSlot(id, want) {
  const humans = (t) => slots.filter((c) => c.team === t && c.player).length;
  if (tower.on) {                                              // 塔の途中から入る：仲間の空き枠だけ
    const seat = slots.find((c) => c.team === tower.side && !c.player);
    if (!seat) return -1;
    seat.player = id; seat.gauge = 0; tower.enter(seat);
    return slots.indexOf(seat);
  }
  const team = want === 1 || want === 2 ? want : humans(1) <= humans(2) ? 1 : 2;
  const slot = slots.find((c) => c.team === team && !c.player) || slots.find((c) => !c.player);
  if (!slot) return -1;
  slot.player = id;
  return slots.indexOf(slot);
}

function hello(client) {
  client.send(JSON.stringify({ type: "hello", slot: client.slot, stage: Stage.index, mega: MEGA, tower: tower.on ? tower.side : 0 }));
  client.send(JSON.stringify({ type: "grid", grid: owner.join("") }));
}

// 対戦の設定と、立てた人（host）。立てた人がぬけたら、次に長くいる人が代わる
// hosted でない部屋（テスト用）では、全員がOKしたら始まる。設定は最後に押した人のもの
const room = { hosted: false, host: null, title: "", mode: 0, stage: -1, level: 1, changed: null };
function setRoom(m) {
  room.mode = MEGA ? ([4, 5, 6].includes(m.mode) ? m.mode : 4) : [1, 2, 3].includes(m.mode) ? m.mode : 0;   // 4〜6＝メガバトルの ぬりあい・おだんごあつめ・コーンみこし。立てたあとは、ふつうの広さと行き来できない
  room.stage = Number.isInteger(m.stage) && m.stage >= 0 && m.stage < Stage.battle ? m.stage : -1;
  room.level = Math.round(num(m.level ?? 1, 0, LEVELS.length - 1));
}
const okay = () => [...clients.values()].every((p) => p.slot < 0 || p.ready || p.id === room.host);
// 部屋にいる人へ、だれがいて、だれが準備OKかを知らせる
function announce() {
  if (!room.hosted) return;
  const here = [...clients.values()].filter((p) => p.joined);
  if (!here.some((p) => p.id === room.host)) room.host = here[0]?.id ?? null;
  const people = here.map((p) => [p.name, p.slot, p.ready ? 1 : 0, p.id === room.host ? 1 : 0]);
  for (const p of here) p.send(JSON.stringify({ type: "room", title: room.title, mode: room.mode, stage: room.stage, level: room.level, host: p.id === room.host, ready: p.ready, ok: okay(), people }));
  room.changed?.();
}
const info = () => ({ title: room.title, mode: room.mode, stage: room.stage, level: room.level, play: state === "play", n: [...clients.values()].filter((p) => p.joined).length, max: room.mode === 1 ? 4 : SIDE * 2 });
function startWhenReady() { if (!room.hosted && state !== "play" && okay()) begin(); }
function begin() {
  if (![...clients.values()].some((p) => p.slot >= 0)) return;
  level = room.level;
  if (room.mode === 1) climb();
  else { start(room.stage, false, ["", "", "dango", "koshi", "", "dango", "koshi"][room.mode]); intro = INTRO; }
  announce();
}

// 枠をあける。対戦では CPU が引き継ぎ、塔ではだれもいなくなったら終わる
function vacate(slot, id) {
  if (slot < 0) return;
  slots[slot].player = null;
  if (tower.on && state === "play" && !tower.left(slots[slot], id)) start(-1, true);
}
// 1人が接続したときに呼ぶ。send(文字列) はその人へ送る関数。満員なら null
// つないだだけの人は見るだけで、join を送ると試合に入る
let timer = null;
function connect(send) {
  if (clients.size >= MAX_CLIENTS) return null;
  const id = String(nextId++);
  const client = { id, send, name: "", slot: -1, joined: false, ready: false, key: null, profile: null,
    input: { dx: 0, dy: 0, aim: 0, shoot: false, dive: false, sp: false, jump: false, pitch: 0, weapon: 0, kit: 0, sub: false, lob: 0 } };
  clients.set(id, client);
  hello(client);
  if (!timer) { lastTime = Date.now(); behind = 0; timer = setInterval(loop, 15); }
  return {
    message(text) {
      if (typeof text !== "string" || text.length > 500) return;
      let m;
      try { m = JSON.parse(text); } catch { return; }
      if (!m || !clients.has(id)) return;
      if (m.type === "join" && !client.joined) {
        client.joined = true;
        client.name = String(m.name || "").slice(0, 8) || "ゲスト" + id;
        client.input.weapon = Math.floor(num(m.weapon, 0, ARMS.length - 1)); client.input.kit = Math.floor(num(m.kit, 0, SUBS.length - 1));
        client.slot = takeSlot(id, m.team);
        if (client.slot >= 0) {
          const c = slots[client.slot];
          client.input.aim = c.aim;
          c.weapon = chosen(client); c.kit = chosenSub(client); c.charge = 0; c.did = deeds();
        }
        hello(client); announce();
      } else if (m.type === "team") {                              // 試合と試合の間は、チームを変えられる
        if (state === "play" || !client.joined) return;
        const old = client.slot, want = m.team === 1 || m.team === 2 ? m.team : 0;
        if (!want || (old >= 0 && slots[old].team === want)) return;
        if (!slots.some((c) => c.team === want && !c.player)) return;   // 満員なら今のまま
        if (old >= 0) slots[old].player = null;
        client.slot = takeSlot(id, want);
        { slots[client.slot].weapon = chosen(client); slots[client.slot].kit = chosenSub(client); }
        hello(client); announce();
      } else if (m.type === "login") {
        login(client, id, m.key).catch((e) => { client.key = null; profiles.delete(m.key); console.error("login", e.message); });
      } else if (m.type === "buy" || m.type === "merge" || m.type === "equip") {   // ショップ
        const p = client.profile;
        if (!p) return;
        if (m.type === "buy" ? Up.buy(p, m.kind, m.n) : m.type === "merge" ? Up.merge(p, m.kind, m.lv) : Up.equip(p, m.list)) save(client);
        for (const c of clients.values()) if (c.profile === p) tell(c);
      } else if (m.type === "arm" || m.type === "sub") {           // 新武器・サブ武器を買う
        const p = client.profile;
        if (!p) return;
        if (m.type === "arm" ? Up.buyArm(p, m.id) : Up.buySub(p, m.id)) save(client);
        for (const c of clients.values()) if (c.profile === p) tell(c);
      } else if (m.type === "pick") {                              // 塔の部屋を選ぶ
        if (Number.isInteger(m.n)) tower.pick(id, m.n);
      } else if (m.type === "quit") {                              // 入口にもどる（見るだけにもどる）
        const old = client.slot;
        client.slot = -1; client.joined = client.ready = false;
        vacate(old, id);
        hello(client); announce(); startWhenReady();
      } else if (m.type === "set") {                               // 立てた人が、始まる前にルールなどを変える。準備OKは、もう一度
        if (state === "play" || !room.hosted || id !== room.host) return;
        setRoom(m); for (const p of clients.values()) p.ready = false;
        announce();
      } else if (m.type === "go") {                                // 立てた人が始める。全員が準備OKのときだけ
        if (state !== "play" && room.hosted && id === room.host && okay()) begin();
      } else if (m.type === "start") {                             // 準備OK
        if (state === "play" || client.slot < 0) return;
        client.ready = m.ready !== false;                          // ready:false で取り消し
        if (!room.hosted) setRoom(m);
        announce(); startWhenReady();
      } else if (m.type === "input") {
        client.input = { dx: num(m.dx, -1, 1), dy: num(m.dy, -1, 1), aim: num(m.aim, -7, 7), shoot: !!m.shoot, dive: !!m.dive,
          sp: !!m.sp, jump: !!m.jump, pitch: num(m.pitch, -1.4, 1.4), weapon: Math.floor(num(m.weapon, 0, ARMS.length - 1)),
          kit: Math.floor(num(m.kit, 0, SUBS.length - 1)), lob: num(m.lob, -1.4, 1.4), sub: !!m.sub || client.input.sub, seen: num(m.seen, 0, 1e12) };   // sub は、投げるまで覚えておく
        // 試合中の持ちかえは、次に出てくるときから
        if (state !== "play" && client.slot >= 0) { slots[client.slot].weapon = chosen(client); slots[client.slot].kit = chosenSub(client); }
      }
    },
    leave() {
      if (!clients.delete(id)) return;
      forget(client.key);
      vacate(client.slot, id);
      announce(); startWhenReady();
      if (!clients.size) { tower.stop(); state = "lobby"; result = null; clearInterval(timer); timer = null; }   // だれもいなければ止まる
    },
  };
}
// 試合中でも、結果を見せている間でもないか
const idle = () => state !== "play" && !(state === "result" && resultWait > 3);
// 対戦として使いはじめる。changed は、一覧に出ることが変わったときに呼ぶ
function host(m, title, changed) { Object.assign(room, { hosted: true, title, changed }); setRoom(m); }
module.exports = { connect, idle, info, host, useStore: (s) => { store = s; } };

},
"./tower.js": function (module, require) {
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

  function begin(side, level) {
    T = { side, dark: 3 - side, level, hard: HARD[level], floor: 0, phase: "fight", lives: 0, chips: new Map(), waiting: new Set(), votes: new Map(), earned: 0, chip: null, rooms: plan() };
    T.lives = 2 + climbers().length;
    for (const c of slots) c.gauge = 0;
    hall(g.HALL + 1); choice();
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
    if (climbers().length === 1) slots.find((c) => c.team === T.side && !c.player).pal = true;
    for (const c of slots) {
      g.respawn(c); c.wet = c.leapt = 0;
      if (c.team !== T.side || (!c.player && !c.pal)) c.dead = 1e9;
    }
  }
  // 次の階の部屋を、みんなで選ぶ（多数決）
  function choice() {
    T.floor++; T.phase = "pick"; T.zone = null; T.votes.clear(); T.waiting.clear(); g.time = PICK;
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
    if (d > 16 + f.big) g.move(f, dx, dy);
    if (f.soot <= 0) { f.soot = 0.3; g.paint(f.x, f.y, 11 + f.big * 0.6, f.team); }
    if (KIND[f.kind].bite && f.bite <= 0 && Math.hypot(t.x - f.x, t.y - f.y) < 24 + f.big && Math.abs(t.z - f.z) < 30 + f.big) { f.bite = 0.9; g.damage(t, KIND[f.kind].bite, f.team, f); }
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
    const n = T.goal === "nest" ? foes.filter((f) => f.kind === 4) : foes; let best = null, far = Infinity;
    for (const f of n) { const d = Math.hypot(f.x - c.x, f.y - c.y); if (d < far) { far = d; best = f; } }
    return best ? [best.x, best.y] : null;
  }

  // ---- 進みぐあい ----
  // 1コマ進める。false なら、この階の試合は止まっている
  function tick() {
    if (T.phase === "pick") {
      if (!T.waiting.size || g.time <= 0) next();
      return true;
    }
    if (g.time <= 0) { if (T.goal === "gold") return clear(), !!T; return over(false), false; }   // 宝の部屋は、時間切れでもクリア
    if (climbers().every((c) => c.dead > 99)) return over(false), false;
    powers();
    for (const f of [...foes]) if (f.hp > 0) act(f);
    for (let i = foes.length - 1; i >= 0; i--) if (foes[i].hp <= 0) foes.splice(i, 1);
    if (T.tiles) crumble();
    if (T.goal !== "boss" && T.goal !== "gold" && (T.spawn -= DT) <= 0) {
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
    const pay = T.bonus + Math.round((30 + T.floor * 6 + (T.floor === FLOORS ? 300 : 0)) * T.hard.pay);
    T.earned += pay; g.pay(climbers(), pay);
    if (T.floor === FLOORS) return over(true);
    if (T.floor === 5) T.lives++;
    give(T.chip); if (T.goal === "gold" && T.got >= T.need) { const k = HADE[Math.random() * HADE.length | 0]; give(k); T.also = k; } else T.also = null;   // 全部つかまえたら、ハデな強化もおまけ
    choice();
  }
  // 部屋の報酬を、のぼっている全員にわたす
  function give(k) {
    if (k === "life") T.lives++;
    for (const { player } of climbers()) {
      const have = T.chips.get(player) || {};
      have[k] = (have[k] || 0) + 1; T.chips.set(player, have);
      g.send(player, { type: "chips", have });
    }
  }
  function pick(id, n) {
    if (T?.phase !== "pick" || !T.waiting.has(id) || !T.rooms[T.floor - 1][n]) return;
    T.waiting.delete(id); T.votes.set(id, n);
  }
  function over(won) { T.phase = won ? "won" : "lost"; foes.length = 0; g.end(); }

  return {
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
    down(c) { if (!c.player) return; if (T.lives > 0) T.lives--; else c.dead = 1e9; },
    enter(c) { if (T.lives > 0 || T.phase === "pick") g.respawn(c); else c.dead = 1e9; },
    left(c, id) { T.waiting.delete(id); T.votes.delete(id); c.dead = 1e9; return climbers().length; },
    view() {
      return T && { f: T.floor, of: FLOORS, phase: T.phase, goal: T.goal, got: Math.min(T.need, Math.floor(T.got)), need: T.need, lives: T.lives, side: T.side, zone: T.zone, earned: T.earned, wait: T.waiting.size, chip: T.chip, boss: T.boss, tiles: T.tiles && T.phase === "fight" ? [TILE, T.wide, T.tiles.map((t) => t.i), T.tiles.map((t) => t.s).join("")] : undefined,
        foes: foes.map((f) => [f.id, f.kind, Math.round(f.x), Math.round(f.y), Math.round(f.z), +f.aim.toFixed(2), +Math.max(0, f.hp / f.max).toFixed(2), f.wind > 0 || f.dash > 0 ? 1 : 0]) };
    },
  };
};

},
"./dango.js": function (module, require) {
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

},
"./koshi.js": function (module, require) {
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

},
"./upgrades.js": function (module, require) {
// 強化とポイント。買う・合体・つけるの計算と、強化の効き目
const { ARMS, SUBS } = require("./docs/stage.js");
const NEED = 30, SLOTS = 5, PRICE = 100;          // NEED 個で1つ上へ、つけられる数、Lv1 の値段
const STARS = 2, STAR = 1.5;                     // はじめの2わくは、効き目が1.5倍
// 種類ごとの、Lv1 の効き目と上限。cap があるものは、上げるほど近づくが超えない（速くなりすぎて壊れないように）
const KINDS = {
  attack: { base: 0.03 }, hp: { base: 0.05 }, heal: { base: 0.08 }, sp: { base: 0.05 },
  speed: { base: 0.02, cap: 0.5 }, rate: { base: 0.025, cap: 0.8 }, tea: { base: 0.05, cap: 2 }, paint: { base: 0.02, cap: 0.5 },
};
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const power = (kind, lv) => KINDS[kind].base * lv * (lv + 1) / 2;   // Lv1=1倍、Lv2=3倍、Lv3=6倍…と、いくらでも伸びる
const blank = () => ({ points: 0, items: {}, equip: [], arms: [], subs: [] });          // equip はわくの順。あいている所は null          // items[種類][Lv-1] = 持っている数
const count = (p, kind, lv) => (own(p.items, kind) && p.items[kind][lv - 1]) || 0;

// つけている強化を合わせた倍率
function boosts(p) {
  const sum = {};
  for (const k in KINDS) sum[k] = 0;
  if (p) p.equip.forEach((e, i) => { if (e) sum[e[0]] += power(e[0], e[1]) * (i < STARS ? STAR : 1); });
  for (const k in KINDS) { const { cap } = KINDS[k]; sum[k] = 1 + (cap ? cap * (1 - Math.exp(-sum[k] / cap)) : sum[k]); }
  return sum;
}
const whole = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const fits = (p, equip) => equip.every((a) => !a || equip.filter((e) => e && e[0] === a[0] && e[1] === a[1]).length <= count(p, a[0], a[1]));

// 変わったら true
function buy(p, kind, n) {
  if (!own(KINDS, kind) || !whole(n, 1, 1000) || p.points < PRICE * n) return false;
  p.points -= PRICE * n;
  (p.items[kind] ||= [0])[0] += n;
  return true;
}
function merge(p, kind, lv) {
  if (!own(KINDS, kind) || !own(p.items, kind) || !whole(lv, 1, p.items[kind].length) || count(p, kind, lv) < NEED) return false;
  p.items[kind][lv - 1] -= NEED;
  p.items[kind][lv] = (p.items[kind][lv] || 0) + 1;
  while (!fits(p, p.equip)) p.equip[p.equip.findLastIndex((e) => e && e[0] === kind && e[1] === lv)] = null;   // 使った分は外れる
  return true;
}
function equip(p, list) {
  if (!Array.isArray(list) || list.length > SLOTS) return false;
  if (!list.every((e) => e === null || (Array.isArray(e) && own(KINDS, e[0]) && whole(e[1], 1, 1000))) || !fits(p, list)) return false;
  p.equip = list.map((e) => e && [e[0], e[1]]);
  return true;
}
// 新武器。前からいる人のデータには arms がない
const have = (list, box) => (p, id) => !!list[id] && (!list[id].price || !!p?.[box]?.includes(id));
const buyFrom = (list, box) => (p, id) => {
  if (!whole(id, 0, list.length - 1) || have(list, box)(p, id) || p.points < list[id].price) return false;
  p.points -= list[id].price;
  (p[box] ||= []).push(id);
  return true;
};
const canUse = have(ARMS, "arms"), buyArm = buyFrom(ARMS, "arms"), canSub = have(SUBS, "subs"), buySub = buyFrom(SUBS, "subs");
module.exports = { canUse, buyArm, canSub, buySub, blank, boosts, buy, merge, equip, KINDS, NEED, SLOTS, PRICE };

},
"./docs/stage.js": function (module, require) {
// ステージと弾道のデータ。サーバーと画面の両方がこのファイルを使う
// half に左半分を書くと、右半分は点対称で自動的に作られる（どちらのチームも同じ条件になる）
//   floor ステージの形。{c:[x,y,半径]} 円 / {r:[x,y,幅,奥行]} 四角 / {p:[[x,y],...]} 多角形（時計まわり）/ {road:[x1,y1,x2,y2,幅]} 道 を重ねる
//   holes [x, y, 半径] 床にあいた穴。床のない所には入れないが、弾は飛びこえる
//   walls [x, y, 幅, 奥行] / hills [x, y, 半径, 高さ] / ponds [x, y, 半径] / pads [x, y, 着地x, 着地y]
(function (root) {
// mega＝メガバトル用の、広さ3倍のステージ
const build = (mega) => {
  const W = mega ? 5408 : 3120, H = mega ? 3640 : 2080, WALL_H = 45, PAD = 34;
  // 下の表は、もとの広さ（2080×1352）で書いてある。対戦のステージは BIG 倍に広げ、塔の広間は大きさを変えずに真ん中へ置く
  const BIG = mega ? 2.6 : 1.5, OLD = [1040, 676];
  // 出てくる場所：敵が登れない高い台。[左, 上, 幅, 奥行]。trip＝台のトランポリンで飛んでいく先（もとの広さで [上, 中, 下]）
  const HOME = [60, H / 2 - 110, 240, 220], HIGH = 150, HIGH_LOW = 240, DOCK = 400;
  const list = [
    { name: "もちもち丘", note: "もこもこ型。真ん中の大きな丘を取り合う",
      sky: "#dff0ff", floor: "#e6e2d6", dot: "#cfcabb", wall: "#c9a27a", edge: "#8d7760", pond: "#c77b3a",
      half: {
        floor: [{ c: [1040, 676, 640] }, { c: [240, 676, 220] }, { c: [600, 360, 330] }, { c: [600, 992, 330] }],
        trip: [[560, 420], [540, 676], [560, 930]],
        walls: [[560, 180, 40, 90], [640, 640, 90, 36], [880, 900, 40, 110], [860, 560, 36, 90], [480, 300, 170, 50], [480, 1010, 170, 50], [760, 420, 50, 170], [1000, 180, 80, 80], [330, 630, 50, 92]],
        hills: [[1040, 676, 330, 110], [560, 800, 200, 65], [720, 1080, 180, 55]],
        ponds: [[780, 220, 85], [410, 480, 65]],
        pads: [[470, 180, 1040, 400], [380, 1000, 820, 900]] } },
    { name: "シロップ運河", note: "川を3本の橋かトランポリンで渡る", sea: "#b8641e",
      sky: "#ffe3cf", floor: "#efe0c8", dot: "#d9c6a6", wall: "#b5654a", edge: "#7d4636", pond: "#b8641e",
      half: {
        floor: [{ r: [20, 200, 860, 952] }, { r: [300, 30, 580, 1292] }, { c: [1040, 676, 170] }, { r: [860, 616, 360, 120] }, { r: [860, 110, 360, 100] }],
        trip: [[450, 300], [480, 676], [450, 1080]],
        walls: [[340, 540, 40, 80], [700, 800, 110, 40], [470, 1180, 110, 40], [600, 330, 40, 110], [560, 560, 60, 232], [650, 170, 150, 50], [330, 330, 110, 50], [420, 950, 150, 50]],
        hills: [[1040, 676, 160, 50], [640, 1120, 190, 65], [230, 440, 130, 40]],
        ponds: [],
        pads: [[780, 420, 1300, 420]] } },
    { name: "計算ずみ迷路", note: "通路がつながる「田」の形。待ちぶせに注意",
      sky: "#e4e8ff", floor: "#e9ebf2", dot: "#c3c8dc", wall: "#5b6aa8", edge: "#14205a", pond: "#7a5fc0",
      half: {
        floor: [{ r: [20, 476, 300, 400] }, { r: [200, 90, 1680, 230] }, { r: [200, 566, 1680, 220] }, { r: [200, 90, 230, 1172] }, { r: [700, 90, 220, 1172] }],
        trip: [[310, 240], [480, 676], [310, 1080]],
        walls: [[640, 230, 40, 90], [760, 700, 100, 36], [780, 1010, 36, 90], [300, 520, 40, 60], [540, 90, 40, 120], [540, 1142, 40, 120], [990, 636, 100, 80], [700, 420, 110, 40], [810, 900, 110, 40], [320, 900, 110, 40], [200, 400, 110, 40]],
        hills: [[560, 676, 100, 38], [1040, 205, 110, 45]], ponds: [],
        pads: [[260, 150, 810, 640], [260, 1200, 760, 1010]] } },
    { name: "ゆきみ氷原", note: "穴のあいた氷の上。つるつるすべる", ice: true, sea: "#5aa7c9",
      sky: "#eaf6ff", floor: "#eef6fa", dot: "#cfe0ea", wall: "#a9cfe2", edge: "#6f9db5", pond: "#5aa7c9",
      half: {
        floor: [{ p: [[20, 560], [520, 30], [1560, 30], [2060, 560], [2060, 792], [1560, 1322], [520, 1322], [20, 792]] }],
        holes: [[640, 400, 140], [700, 980, 170]],
        trip: [[500, 330], [470, 676], [450, 980]],
        walls: [[560, 640, 44, 90], [900, 420, 90, 40], [600, 1180, 40, 90], [860, 860, 90, 40], [1000, 260, 80, 60], [330, 640, 50, 72], [800, 640, 44, 72], [420, 1080, 90, 50]],
        hills: [[1040, 676, 230, 80], [400, 820, 170, 55], [900, 170, 140, 45]],
        ponds: [],
        pads: [[470, 250, 830, 480], [480, 1190, 900, 1130]] } },
    { name: "よるの屋台", note: "丸い島を道とトランポリンで飛び回る",
      sky: "#2b2f5c", floor: "#cfc6d8", dot: "#aba0ba", wall: "#d0573f", edge: "#4a3560", pond: "#7a3f8f",
      half: {
        floor: [{ c: [240, 676, 220] }, { c: [620, 300, 230] }, { c: [620, 1052, 230] }, { c: [1040, 676, 240] },
          { road: [240, 676, 620, 300, 120] }, { road: [240, 676, 620, 1052, 120] }, { road: [620, 300, 1040, 676, 120] },
          { road: [620, 1052, 1040, 676, 120] }, { road: [620, 300, 1460, 300, 130] }],
        trip: [[560, 260], [860, 740], [570, 1010]],
        walls: [[710, 230, 40, 90], [690, 1010, 40, 90], [900, 590, 36, 80], [470, 240, 36, 60], [570, 150, 110, 60], [560, 1130, 110, 60], [985, 646, 110, 60], [300, 640, 50, 72]],
        hills: [[620, 330, 120, 42], [560, 1000, 110, 35]], ponds: [],
        pads: [[240, 520, 500, 420], [740, 960, 1120, 560], [1040, 860, 1480, 980]] } },
    { name: "ぐるぐるドーナツ", note: "真ん中が大きな穴。トランポリンで飛びこえる",
      sky: "#ffe6ee", floor: "#f3e3c6", dot: "#dcc59d", wall: "#b9774f", edge: "#8a5236", pond: "#e58fb0",
      half: {
        floor: [{ c: [1040, 676, 650] }, { c: [240, 676, 220] }],
        holes: [[1040, 676, 270]],
        trip: [[560, 340], [460, 676], [560, 1010]],
        walls: [[600, 630, 40, 92], [700, 960, 90, 40], [760, 170, 40, 90], [1080, 1010, 40, 100], [560, 420, 130, 50], [560, 882, 130, 50], [900, 130, 60, 130], [330, 630, 50, 92]],
        hills: [[1040, 230, 170, 55], [620, 676, 130, 40]],
        ponds: [[820, 330, 55]],
        pads: [[700, 740, 1390, 740], [860, 1040, 1040, 250]] } },
    { name: "もちつき工場", note: "動く床が、のっている人を運ぶ",
      sky: "#dfe6e6", floor: "#e3e3dd", dot: "#c2c2ba", wall: "#6c8794", edge: "#46565e", pond: "#46565e",
      half: {
        floor: [{ r: [20, 420, 420, 512] }, { r: [200, 130, 850, 1092] }],
        trip: [[520, 210], [520, 676], [460, 1100]],
        walls: [[860, 420, 110, 40], [880, 860, 40, 110], [390, 190, 36, 80], [330, 560, 36, 70], [430, 470, 60, 140], [430, 742, 60, 140], [720, 560, 60, 232], [820, 130, 60, 120], [560, 1040, 140, 50]],
        hills: [[1040, 676, 170, 50], [330, 1080, 150, 45]], ponds: [], pads: [[260, 220, 640, 430]],
        belts: [[330, 290, 720, 90, 130, 0], [560, 440, 80, 460, 0, 130]] } },
    { name: "お月見クレーター", note: "重力が弱くて、とても高くジャンプできる", low: true,
      sky: "#141a3a", floor: "#ded9c4", dot: "#bcb69e", wall: "#8c86a8", edge: "#5b5674", pond: "#5b5674",
      half: {
        floor: [{ c: [1040, 676, 600] }, { c: [250, 676, 230] }, { c: [640, 330, 260] }, { c: [640, 1022, 260] }],
        holes: [[820, 560, 95], [600, 1000, 75]],
        trip: [[560, 330], [450, 676], [470, 960]],
        walls: [[640, 700, 90, 40], [600, 220, 40, 90], [780, 1040, 40, 90], [900, 420, 40, 110], [520, 606, 60, 140], [980, 330, 120, 60], [760, 850, 60, 120]],
        hills: [[1040, 676, 200, 100], [640, 330, 180, 80], [380, 900, 130, 50]],
        ponds: [], pads: [[560, 200, 1040, 480]] } },
    // ここから下は「ぬりぬりタワー」の広間（tower: 出てくる場所の、真ん中からの距離）。対戦では使わない
    { name: "塔の広間", tower: 330, sky: "#3a3358", floor: "#e2dcd0", dot: "#c6bdac", wall: "#8a6fa8", edge: "#54406e", pond: "#54406e",
      half: { floor: [{ c: [1040, 676, 430] }], walls: [[830, 520, 60, 60], [830, 772, 60, 60]], hills: [[1040, 676, 190, 45]], ponds: [], pads: [] } },
    { name: "塔の中庭", tower: 350, sky: "#33425e", floor: "#dfe3d6", dot: "#bfc6b0", wall: "#6f8f86", edge: "#3e5a58", pond: "#3e5a58",
      half: { floor: [{ r: [600, 326, 880, 700] }], holes: [[1040, 676, 90]], walls: [[800, 440, 130, 44], [760, 830, 44, 110]], hills: [[700, 640, 90, 30]], ponds: [], pads: [] } },
    { name: "塔の玉座", tower: 390, sky: "#4a2c40", floor: "#e6d9cf", dot: "#cdb9ab", wall: "#a4574f", edge: "#6a3440", pond: "#6a3440",
      half: { floor: [{ c: [1040, 676, 480] }], walls: [[760, 480, 54, 54], [760, 818, 54, 54]], hills: [], ponds: [], pads: [] } },
    // 波からにげる階：すき間で区切られた、曲がりくねった長い道
    { name: "塔の長ろうか", tower: 830, sky: "#2b2f55", floor: "#dcd8e6", dot: "#bdb6cf", wall: "#7a78ad", edge: "#474578", pond: "#474578",
      half: { floor: [{ r: [110, 246, 290, 860] }, { r: [470, 246, 350, 860] }, { r: [890, 246, 300, 860] }, { r: [390, 886, 90, 220] }, { r: [810, 246, 90, 220] }], walls: [[600, 700, 100, 40], [505, 470, 60, 40]], hills: [], ponds: [], pads: [] } },
    { name: "塔の屋上", tower: 350, sky: "#6a4a78", floor: "#eadfd2", dot: "#cfc0ae", wall: "#c07a6a", edge: "#7c4550", pond: "#7c4550",
      half: { floor: [{ r: [610, 376, 380, 600] }, { r: [980, 566, 120, 220] }, { c: [1040, 676, 150] }], walls: [[760, 470, 90, 40], [700, 800, 40, 90]], hills: [], ponds: [], pads: [[880, 440, 1170, 440]] } },
  ];

  // 点対称の相手を足す（真ん中にあって自分と重なるものは1つのまま）
  const mirrored = (items, flip) => items.flatMap((a) => {
    const b = flip(a);
    return a.every((v, i) => v === b[i]) ? [a] : [a, b];
  });
  // 床の部品を、画面でも使える「円」か「多角形」にそろえる
  const piece = ({ c, r, p, road }) => {
    if (c) return { c };
    if (r) { const [x, y, w, h] = r; return { p: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }; }
    if (p) return { p };
    const [x1, y1, x2, y2, w] = road, d = Math.hypot(x2 - x1, y2 - y1), nx = (y2 - y1) / d * w / 2, ny = -(x2 - x1) / d * w / 2;
    return { p: [[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]] };
  };
  const turn = ({ c, p }) => c ? { c: [W - c[0], H - c[1], c[2]] } : { p: p.map(([x, y]) => [W - x, H - y]) };
  const inPoly = (p, x, y) => p.every(([ax, ay], i) => {       // 出っぱった形（凸）だけに使う
    const [bx, by] = p[(i + 1) % p.length];
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
  });
  // 広さを合わせる。at＝場所、k＝長さ
  for (const s of list) {
    const m = s.tower ? 1 : BIG, h = s.half, X = (x) => W / 2 + (x - OLD[0]) * m, Y = (y) => H / 2 + (y - OLD[1]) * m, k = (n) => n * m;
    const round = ([x, y, q, ...z]) => [X(x), Y(y), k(q), ...z], rect = ([x, y, w, d, ...z]) => [X(x), Y(y), k(w), k(d), ...z];
    h.floor = h.floor.map(({ c, r, p, road }) => c ? { c: round(c) } : r ? { r: rect(r) } : p ? { p: p.map(([x, y]) => [X(x), Y(y)]) } : { road: [X(road[0]), Y(road[1]), X(road[2]), Y(road[3]), k(road[4])] });
    h.holes = h.holes?.map(round); h.walls = h.walls.map(rect); h.ponds = h.ponds.map(round); h.belts = h.belts?.map(rect);
    h.hills = h.hills.map(([x, y, q, z]) => [X(x), Y(y), k(q), s.tower ? z : Math.round(z * 1.25)]);
    h.pads = h.pads.map(([x, y, tx, ty]) => [X(x), Y(y), X(tx), Y(ty)]);
    s.homes = [];
    if (s.tower) continue;
    const top = s.low ? HIGH_LOW : HIGH;                       // 重力が弱いステージでは、もっと高い台
    s.homes = [null, [...HOME, top], [W - HOME[0] - HOME[2], HOME[1], HOME[2], HOME[3], top]];
    h.walls.push(s.homes[1]);
    h.trip.forEach(([x, y], i) => h.pads.push([HOME[0] + HOME[2] - 40, H / 2 + (i - 1) * 73, X(x), Y(y)]));
  }
  for (const s of list) {
    s.pieces = s.half.floor.map(piece).flatMap((a) => [a, turn(a)]);
    s.holes = mirrored(s.half.holes || [], ([x, y, r]) => [W - x, H - y, r]);
    s.walls = mirrored(s.half.walls, ([x, y, w, h, ...z]) => [W - x - w, H - y - h, w, h, ...z]);
    s.hills = mirrored(s.half.hills, ([x, y, r, h]) => [W - x, H - y, r, h]);
    s.ponds = mirrored(s.half.ponds, ([x, y, r]) => [W - x, H - y, r]);
    s.belts = mirrored(s.half.belts || [], ([x, y, w, h, vx, vy]) => [W - x - w, H - y - h, w, h, -vx, -vy]);   // 動く床：四角と、運ぶ速さ
    s.pads = mirrored(s.half.pads, ([x, y, tx, ty]) => [W - x, H - y, W - tx, H - ty]);
  }

  const near = ([wx, wy, ww, wh], x, y, r) => x > wx - r && x < wx + ww + r && y > wy - r && y < wy + wh + r;
  // 壁をさがすのを速くする：床を 64 ごとの升に分けて、升の近く（REACH まで）にある壁だけを覚えておく
  const BOX = 64, REACH = 48, BX = Math.ceil(W / BOX), none = [];
  let boxes = [], tops = new Map();
  const wallsAt = (x, y, r) => r > REACH ? Stage.current.walls : boxes[Math.floor(y / BOX) * BX + Math.floor(x / BOX)] || (x < 0 || y < 0 || x > W || y > H ? Stage.current.walls : none);
  function sortWalls() {
    boxes = []; tops = new Map();
    for (const w of Stage.current.walls) {
      const [x, y, ww, hh] = w; tops.set(w, Stage.wallTop(w));
      for (let j = Math.max(0, Math.floor((y - REACH) / BOX)); j <= Math.floor((y + hh + REACH) / BOX); j++)
        for (let i = Math.max(0, Math.floor((x - REACH) / BOX)); i <= Math.min(BX - 1, Math.floor((x + ww + REACH) / BOX)); i++) (boxes[j * BX + i] ||= []).push(w);
    }
  }
  // 武器の表。番号 0〜4 は初期武器、5 からはショップで買う新武器（price がある）
  // kind＝動きの種類：0 連射 / 1 ころがす / 2 ためて撃つ / 3 山なりの大つぶ / 4 専用 / 5 近くをたたく・つく
  // ball＝弾の速さと重力、cost＝使うエネルギー、cool＝次を撃つまでの秒、fan＝一度に出る弾の向き、range＝CPUが近づく距離
  // fast(k, 弾)＝同じ道すじのまま、k 倍の速さで飛ばす
  const fast = (k, b) => ({ ...b, v: b.v * k, g: b.g * k * k, ...(b.hold ? { hold: b.hold / k } : {}) });
  const splash = fast(1.35, { v: 350, g: 620, high: true }), cannon = fast(1.35, { v: 380, g: 600, high: true });   // hold＝出てからまっすぐ飛ぶ秒数。そのあと落ちはじめる
  const ARMS = [
    { kind: 0, name: "バシャバシャ", about: "連射しやすい基本の武器", ball: fast(1.5, { v: 660, g: 900, hold: 0.42 }), cost: 3, cool: 0.11, spread: 0.07, dmg: 24, paint: 22, trail: 9, size: 6, fan: [0], range: 190 },
    { kind: 1, name: "めんぼう", about: "ころがして太く塗る。ふりおろしも", ball: fast(1.5, { v: 480, g: 900, hold: 0.26 }), cost: 8, cool: 0.55, spread: 0.04, dmg: 34, paint: 18, trail: 4.5, size: 5, fan: [-0.4, -0.2, 0, 0.2, 0.4], wide: [-18, 0, 18], touch: 28, press: 250, crush: 62, eat: 9, run: 205, range: 110 },
    { kind: 2, name: "ストロー鉄砲", about: "長押しでためて、遠くを撃つ", ball: null, len: [180, 340], power: [38, 72], speed: 1.15, range: 380 },
    { kind: 3, name: "おたま", about: "山なりに飛ぶ大つぶを3つ。落ちた所でもはねる", ball: splash, cost: 8, cool: 0.6, spread: 0.03, dmg: 52, paint: 34, trail: 8, size: 9, fan: [-0.15, 0, 0.15], range: 170 },
    { kind: 4, name: "専用武器", about: "もちたぴ：大爆発のもちもち砲／こーん：広い計算ふで", by: [null,
      { name: "もちもち砲", ball: { ...cannon, blast: 80 }, cost: 35, cool: 1.35, range: 230 },
      { name: "計算ふで", ball: null, reach: 105, half: 0.9, dmg: 42, cost: 12, cool: 0.55, range: 105 }] },
    { kind: 2, price: 2000, name: "スコープストロー", about: "ためると画面が拡大。射程がとても長いけど、ためるのはゆっくり", from: "ストロー鉄砲", ball: null, len: [240, 600], power: [30, 80], speed: 0.85, scope: true, range: 575 },
    { kind: 0, price: 1000, name: "シャワーバシャ", about: "こまかい弾をまきちらして、すごい速さで塗る。1発は弱い", from: "バシャバシャ", ball: fast(1.5, { v: 580, g: 900, hold: 0.38 }), cost: 1.5, cool: 0.07, spread: 0.2, dmg: 13, paint: 20, trail: 9, size: 5, fan: [0], range: 150 },
    { kind: 0, price: 1500, name: "みつまたバシャ", about: "3方向に同時に撃つ。近くで全部当てると強い", from: "バシャバシャ", ball: fast(1.5, { v: 620, g: 900, hold: 0.36 }), cost: 7, cool: 0.32, spread: 0.02, dmg: 27, paint: 20, trail: 8, size: 6, fan: [-0.16, 0, 0.16], range: 150 },
    { kind: 1, price: 1500, name: "でかめんぼう", about: "塗るはばが約2倍。でも足がおそく、ふりおろしもゆっくり", from: "めんぼう", ball: fast(1.5, { v: 500, g: 900, hold: 0.26 }), cost: 12, cool: 0.85, spread: 0.04, dmg: 44, paint: 20, trail: 5, size: 7, fan: [-0.5, -0.25, 0, 0.25, 0.5], wide: [-40, -20, 0, 20, 40], touch: 42, press: 300, crush: 62, eat: 13, run: 165, range: 110 },
    { kind: 3, price: 2000, name: "ぴょんぴょんおたま", about: "床で何回でもはねて、塗りながら進む。何かに当たるか、落ちると止まる", from: "おたま", ball: fast(1.35, { v: 300, g: 620, high: false }), cost: 8, cool: 0.45, spread: 0.03, dmg: 46, paint: 30, size: 9, fan: [0], bounce: true, range: 150 },
    { kind: 4, price: 3000, name: "専用武器・改", about: "もちたぴ：分裂するもち砲／こーん：まわり全部をなぎはらうふで", from: "専用武器", by: [null,
      { name: "ぶんれつもち砲", ball: { ...cannon, blast: 58 }, split: 3, cost: 38, cool: 1.35, range: 230 },
      { name: "ぐるぐる計算ふで", ball: null, reach: 82, half: Math.PI, dmg: 38, cost: 14, cool: 0.6, range: 78 }] },
    // back＝もどり始めるまでの秒 / spin＝撃ち続けると速くなる / home＝敵の方へ曲がる速さ / burst＝空ではじける数 / pound＝たたく広さ
    { kind: 2, price: 1800, name: "はやうちストロー", about: "すぐにたまるストロー。遠くへは届かないけど、つぎつぎ撃てる", from: "ストロー鉄砲", ball: null, len: [150, 150], power: [26, 34], speed: 2.6, thrift: 0.5, range: 260 },
    { kind: 0, price: 2500, name: "せんべいブーメラン", about: "まっすぐ飛んで、手元にもどってくる。行きと帰りの2回当たり、敵をつらぬく", ball: fast(2, { v: 400, g: 0 }), back: 0.25, len: [200, 0], cost: 8, cool: 0.62, spread: 0.01, dmg: 40, paint: 26, trail: 34, size: 9, fan: [0], range: 170 },
    { kind: 0, price: 2500, name: "ぽんぽんガトリング", about: "撃ち続けると、どんどん連射が速くなる。撃っている間は足がおそい", ball: fast(1.5, { v: 680, g: 900, hold: 0.42 }), spin: 1.3, cost: 1.7, cool: 0.065, spread: 0.1, dmg: 15, paint: 20, trail: 9, size: 6, fan: [0], range: 200 },
    { kind: 0, price: 3000, name: "おっかけだんご", about: "近くの敵の方へ曲がって飛ぶ。1発は弱い", ball: fast(1.5, { v: 340, g: 500, hold: 0.6 }), home: 3, cost: 5, cool: 0.32, spread: 0.05, dmg: 31, paint: 27, trail: 12, size: 8, fan: [0], range: 200 },
    { kind: 3, price: 3000, name: "はなびづつ", about: "ねらった所の空ではじけて、まわりに火花がふりそそぐ。広く塗れる", ball: fast(1.35, { v: 400, g: 600, high: true }), burst: 9, cost: 16, cool: 1, spread: 0.02, dmg: 60, paint: 32, size: 11, fan: [0], range: 230 },
    { kind: 5, price: 2000, name: "もちつききね", about: "目の前をドスンとたたく。とても強く、前の床に塗れるひびが走る。ふるのはおそい", ball: null, pound: 54, ahead: 72, wave: 215, reach: 124, half: 0.5, dmg: 85, cost: 13, cool: 0.8, range: 104 },
    { kind: 5, price: 2000, name: "だんごぐし", about: "細長くつく。ふでより遠くまで届くけど、はばはせまい", ball: null, reach: 165, half: 0.15, dmg: 36, cost: 7, cool: 0.34, wide: 9, range: 145 },
  ];
  // サブ武器の表。0 はみんなが最初から持っている。cost＝エネルギー、life＝床に出ている秒、max＝1人が同時に置ける数、near＝効く広さ
  const SUBS = [
    { name: "もち爆弾", about: "投げて、床に落ちて少しすると爆発", cost: 50, life: 0.7, max: 9, near: 0 },
    { name: "ころころ爆弾", price: 1000, about: "まっすぐ転がって塗り、敵や壁に当たると爆発", cost: 45, life: 2.4, max: 9, near: 28 },
    { name: "ねばねばトラップ", price: 1200, about: "床にしかける。敵がふむと爆発し、しばらく足がおそくなる", cost: 40, life: 30, max: 2, near: 36 },
    { name: "かいふくポット", price: 1500, about: "置いた近くにいる味方と自分のHPが回復する", cost: 55, life: 7, max: 1, near: 80 },
    { name: "くるくるシャワー", price: 1500, about: "置くと、まわりを塗り続ける。近い敵には少しダメージ", cost: 55, life: 8, max: 1, near: 78 },
    { name: "とびうつり玉", price: 2500, about: "投げて落ちた場所に、一瞬で移動する", cost: 60, life: 0, max: 1, near: 0 },
    { name: "はじけるコーン", price: 1500, about: "置くとポンポンはじけて、まわりにポップコーンをまきちらす。広く塗れる", cost: 45, life: 1.8, max: 2, near: 90 },
    { name: "せんべいバリア", price: 2000, about: "大きなせんべいの壁を立てて、敵の弾をふせぐ。味方の弾は通る。撃たれ続けるとわれる", cost: 50, life: 8, max: 1, near: 44, hp: 260 },
    { name: "すいこみもち", price: 2500, about: "近くの敵を引きよせてから、小さく爆発する", cost: 60, life: 1.7, max: 1, near: 100 },
    { name: "ぴゅんぴゅんソーダ", price: 1200, about: "ソーダの水たまりを作る。ふんだ味方と自分は、しばらく足が速くなる", cost: 45, life: 10, max: 1, near: 55 },
    { name: "おいかけひよこ", price: 2000, about: "もちのひよこが、床を塗りながら近くの敵を追いかけて爆発する", cost: 50, life: 4.5, max: 2, near: 26 },
  ];
  // CPU の人たち。name＝もちたぴ側 / こーん側の名前、kind＝どんな人か
  // skill＝うまさの足し引き、bold＝強気、deep＝よく行く深さ（0＝自分の陣地 1＝相手の陣地）、pal＝なかまについて行く、sneak＝待ちぶせ
  // hop＝よくとぶ、push＝みこしに乗りたがる、sub＝サブ武器ずき、lazy＝ぼーっとする、joy＝よろこぶ、arm＝いつもの武器
  const FOLKS = [
    { name: ["もちごろう", "コーンたろう"], kind: "あばれんぼう", skill: 0.02, bold: 1, deep: 0.65, pal: 0, sneak: 0, hop: 0.8, push: 0.7, sub: 0.8, lazy: 0.4, joy: 0.7, arm: 0 },
    { name: ["もちぬり", "コーンぬり"], kind: "ぬりぬり職人", skill: 0, bold: 0.35, deep: 0.42, pal: 0, sneak: 0, hop: 0.2, push: 0.2, sub: 0.7, lazy: 0.5, joy: 0.1, arm: 1 },
    { name: ["しのびもち", "かげコーン"], kind: "待ちぶせ名人", skill: 0.08, bold: 0.6, deep: 0.6, pal: 0, sneak: 0.85, hop: 0.3, push: 0.1, sub: 1, lazy: 0.3, joy: 0, arm: 4 },
    { name: ["もちすな", "とおうちコーン"], kind: "遠くから一発", skill: 0.08, bold: 0.25, deep: 0.45, pal: 0.2, sneak: 0.15, hop: 0.1, push: 0.15, sub: 0.7, lazy: 0.4, joy: 0.2, arm: 2 },
    { name: ["もちまもり", "コーンのたて"], kind: "守りのかなめ", skill: 0.03, bold: 0.5, deep: 0.28, pal: 0.2, sneak: 0.2, hop: 0.3, push: 0.95, sub: 1.2, lazy: 0.4, joy: 0.2, arm: 3 },
    { name: ["もちまる", "ともコーン"], kind: "なかま思い", skill: 0, bold: 0.6, deep: 0.5, pal: 0.95, sneak: 0, hop: 0.4, push: 0.9, sub: 1.2, lazy: 0.4, joy: 0.5, arm: 0 },
    { name: ["もちのすけ", "のんびりコーン"], kind: "のんびりや", skill: -0.18, bold: 0.45, deep: 0.38, pal: 0.3, sneak: 0, hop: 0.2, push: 0.4, sub: 0.5, lazy: 2, joy: 0.4, arm: 3 },
    { name: ["もちキング", "キングコーン"], kind: "エース", skill: 0.2, bold: 0.8, deep: 0.55, pal: 0, sneak: 0.2, hop: 1, push: 0.5, sub: 1.3, lazy: 0, joy: 0.3, arm: 0 },
    { name: ["うらもち", "うらコーン"], kind: "うら取り", skill: 0.04, bold: 0.55, deep: 0.82, pal: 0, sneak: 0.35, hop: 0.4, push: 0.05, sub: 0.8, lazy: 0.3, joy: 0.2, arm: 1 },
    { name: ["もちぴょん", "はねコーン"], kind: "おちょうしもの", skill: -0.06, bold: 0.85, deep: 0.55, pal: 0.3, sneak: 0, hop: 2.6, push: 0.6, sub: 1.6, lazy: 1, joy: 1, arm: 4 },
  ];
  const Stage = {
    FOLKS, mega, SUBS, LOB: { v: 500, g: 1125 },               // LOB＝サブを投げる速さと重力
    W, H, PAD, list, battle: list.filter((s) => !s.tower).length,   // battle＝対戦で使うステージの数（はじめの方にならんでいる）
    index: 0, current: list[0],
    set(i) { Stage.index = i; Stage.current = list[i]; sortWalls(); },
    ground(x, y) {                               // その場所の地面の高さ
      let z = 0;
      for (const [hx, hy, r, h] of Stage.current.hills) {
        const k = 1 - ((x - hx) ** 2 + (y - hy) ** 2) / (r * r);
        if (k > 0) z += h * k * k;
      }
      return z;
    },
    wallTop: ([x, y, w, h, top = WALL_H]) => Stage.ground(x + w / 2, y + h / 2) + top,
    DOCK: [null, { x: DOCK, y: H / 2 }, { x: W - DOCK, y: H / 2 }],   // 台の下の、陣地の入口
    // team の台の上か（r は体の半径）
    atHome: (team, x, y, r = 0) => { const h = Stage.current.homes[team]; return !!h && near(h, x, y, r); },
    inPond: (x, y) => Stage.current.ponds.some(([px, py, r]) => (x - px) ** 2 + (y - py) ** 2 < r * r),
    beyond: (x, y) => x < 0 || y < 0 || x > W || y > H,
    onFloor: (x, y) => Stage.current.pieces.some(({ c, p }) => c ? (x - c[0]) ** 2 + (y - c[1]) ** 2 <= c[2] ** 2 : inPoly(p, x, y))
      && !Stage.current.holes.some(([hx, hy, r]) => (x - hx) ** 2 + (y - hy) ** 2 < r * r),
    // 床の外か。r は体の半径（まわり8か所で調べる）
    outside(x, y, r = 0) {
      if (!Stage.onFloor(x, y)) return true;
      if (r) for (let i = 0; i < 8; i++) if (!Stage.onFloor(x + Math.cos(i * Math.PI / 4) * r, y + Math.sin(i * Math.PI / 4) * r)) return true;
      return false;
    },
    inWall: (x, y, r = 0) => Stage.outside(x, y, r) || wallsAt(x, y, r).some((w) => near(w, x, y, r)),
    // 高さ z にいるとき、壁にぶつかるか（壁より上にいれば通れる）。弾(r=0)は床のない所も飛べる
    blocked: (x, y, z, r = 0) => (r ? Stage.outside(x, y, r) : Stage.beyond(x, y)) || wallsAt(x, y, r).some((w) => near(w, x, y, r) && z < tops.get(w) - 4),
    // 足をつける高さ（地面か、壁の上）
    support(x, y, z, r = 13) {
      let b = Stage.ground(x, y);
      for (const w of wallsAt(x, y, r)) if (near(w, x, y, r) && z >= tops.get(w) - 4) b = Math.max(b, tops.get(w));
      return b;
    },
    // コーンみこしの道：左の陣地から右の陣地まで、壁とトランポリンから離れて歩ける道。{ p: [[x, y], ...], long: 長さ }
    road() {
      const st = Stage.current; if (st.track) return st.track;
      const N = 26, C = W / N, R = H / N, mid = (k) => [k % C * N + 13, (k / C | 0) * N + 13], [from, to] = [1, 2].map((t) => (Stage.DOCK[t].y / N | 0) * C + (Stage.DOCK[t].x / N | 0));
      let best = null;                                         // すきまが広い道がいい。ただし、せまい道より2割以上遠回りになるならやめる
      for (const gap of [34, 46, 58, 70]) {
        const ok = new Uint8Array(C * R);
        for (let k = 0; k < ok.length; k++) { const [x, y] = mid(k); ok[k] = k === from || k === to || (!Stage.inWall(x, y, gap) && !Stage.inPond(x, y) && !st.pads.some(([px, py]) => Math.hypot(px - x, py - y) < 60)) ? 1 : 0; }
        const cost = new Float64Array(C * R).fill(Infinity), prev = new Int32Array(C * R).fill(-1); let edge = [from]; cost[from] = 0;
        while (edge.length) {                                  // 近い升から順に広げる（よくなる升がなくなるまで）
          const next = new Set();
          for (const k of edge) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
            const x = k % C + i, y = (k / C | 0) + j, n = y * C + x; if ((!i && !j) || x < 0 || y < 0 || x >= C || y >= R || !ok[n]) continue;
            const v = cost[k] + (i && j ? 1.4142 : 1); if (v < cost[n] - 1e-9) { cost[n] = v; prev[n] = k; next.add(n); }
          }
          edge = [...next];
        }
        if (prev[to] < 0) continue;
        let p = []; for (let k = to; k >= 0; k = prev[k]) p.unshift(mid(k));
        p[0] = [Stage.DOCK[1].x, Stage.DOCK[1].y]; p[p.length - 1] = [Stage.DOCK[2].x, Stage.DOCK[2].y];
        for (let t = 0; t < 8; t++) p = p.map((q, i) => { if (!i || i === p.length - 1) return q; const n = [0, 1].map((a) => (p[i - 1][a] + q[a] * 2 + p[i + 1][a]) / 4); return Stage.inWall(...n, Math.min(gap, 40)) ? q : n; });   // 角をなめらかに
        let long = 0; for (let i = 1; i < p.length; i++) long += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        if (!best || long < best.min * 1.2) best = { p, long, gap, min: Math.min(long, best?.min ?? long) };
      }
      return st.track = best || { p: [[Stage.DOCK[1].x, H / 2], [Stage.DOCK[2].x, H / 2]], long: Stage.DOCK[2].x - Stage.DOCK[1].x, gap: 0 };
    },
    GATES: mega ? [0.2, 0.4, 0.6, 0.8] : [0.34, 0.7],                          // コーンみこしの関門。真ん中から相手の陣地までのどこにあるか
    // 道の始まりから d 進んだ場所と向き
    along({ p }, d) {
      for (let i = 1; ; i++) {
        const [ax, ay] = p[i - 1], [bx, by] = p[i], n = Math.hypot(bx - ax, by - ay);
        if (d <= n || i === p.length - 1) { const t = Math.min(1, d / n); return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, aim: Math.atan2(by - ay, bx - ax) }; }
        d -= n;
      }
    },
    DRIP: 700,                                   // 軌道から落ちるしぶきの重力。塗られるのは、しぶきが床に着いたとき
    // 武器ごとの弾の速さ v と重力 g。hold はまっすぐ飛ぶ秒数、high は山なり。null はずっとまっすぐ
    BALL: { tip: { v: 420, g: 600 } },            // tip＝ストローの先から落ちる弾
    ARMS,
    // 専用武器はチームでちがう
    arm: (id, team) => ARMS[id].by ? { ...ARMS[id], ...ARMS[id].by[team] } : ARMS[id],
    // 水平距離 d、高さの差 dz に当てるための上下の角度
    solve(d, dz, ball) {
      d = Math.max(d, 1);
      if (!ball?.g) return Math.atan2(dz, d);    // まっすぐ飛ぶもの
      const { v, g, high, hold = 0 } = ball;
      if (hold) {                                // 照準へまっすぐ撃つ。遠くて届かない分を、上へ向けて山なりにはしない（少しだけ、落ちる分を足す）
        const line = Math.atan2(dz, d); let p = line;
        for (let i = 0; i < 14; i++) { const t = Math.max(0, d / (v * Math.cos(p)) - hold), next = Math.atan2(dz + g / 2 * t * t, d); if (Math.abs(next - p) < 0.001 || next > line + 0.04) { p = next; break; } p = next; }
        return Math.min(p, line + 0.04);
      }
      const q = v ** 4 - g * (g * d * d + 2 * dz * v * v);
      if (q < 0) return Math.PI / 4;             // 届かないときは、いちばん遠くへ
      return Math.min(1.25, Math.atan((v * v + (high ? 1 : -1) * Math.sqrt(q)) / (g * d)));
    },
  };
  sortWalls();
  return Stage;
};
  const Stage = build(false); Stage.build = build;
  if (typeof module !== "undefined") module.exports = Stage; else root.Stage = Stage;
})(globalThis);

}
};
const fresh = () => { const made = {}, need = (k) => { if (!made[k]) { made[k] = { exports: {} }; defs[k](made[k], need); } return made[k].exports; }; return need; };
Object.assign(defs, {
"./lobby.js": function (module, require) {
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
          const mega = [4, 5, 6].includes(m.mode);                           // 10対10。計算が重いので、数をしぼる
          if (matches.size >= MATCHES) return no("many");
          if (mega && [...matches.values()].filter((x) => x.mega).length >= MEGAS) return no("mega");
          const match = { id: String(nextId++), lock: clean(m.lock, 12), mega, game: makeGame(mega) };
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

},
"./arena.js": function (module) { module.exports = (mega) => { const need = fresh(); need("./docs/stage.js").want = !!mega; return need("./game.js"); }; }
});
const need = fresh();
// ページの中の部屋。ページとは [つなぎ番号, 種類, 中身] でやりとりする（bundle.js が docs/local.js に入れる）
const game = need("./lobby.js")(), Up = need("./upgrades.js"), { ARMS, SUBS } = need("./docs/stage.js");
const bags = new Map(), players = new Map();
game.useStore({ get: (key) => bags.get(key), put: () => {}, noPay: true });   // ここでの試合では、ポイントは増えない
// ほかの人のPCから来る持ちものなので、形をたしかめてから使う
function clean(v) {
  const p = Up.blank(), ids = (list, all) => (Array.isArray(list) ? [...new Set(list)] : []).filter((n) => Number.isInteger(n) && n >= 0 && n < all.length);
  if (!v || typeof v !== "object") return p;
  for (const k in Up.KINDS) {
    const list = v.items && Object.prototype.hasOwnProperty.call(v.items, k) && v.items[k];
    if (Array.isArray(list)) p.items[k] = Array.from(list.slice(0, 30), (n) => (Number.isInteger(n) && n > 0 ? Math.min(n, 1e6) : 0));
  }
  p.arms = ids(v.arms, ARMS); p.subs = ids(v.subs, SUBS);
  Up.equip(p, v.equip);
  if (Number.isSafeInteger(v.points) && v.points > 0) p.points = v.points;   // お休み中の買い物のため。本物の部屋は、あとで自分の記録でたしかめる
  return p;
}
onmessage = ({ data: [id, kind, text] }) => {
  if (kind === "open") {
    const player = game.connect((t) => postMessage([id, t]), () => { players.delete(id); postMessage([id, null]); });
    if (player) players.set(id, player); else postMessage([id, null]);
    return;
  }
  const player = players.get(id);
  if (!player) return;
  if (kind === "close") { players.delete(id); player.leave(); return; }
  if (typeof text !== "string" || text.length > 6000) return;
  let m; try { m = JSON.parse(text); } catch { return; }
  if (m?.type !== "login") return player.message(text);
  const key = crypto.randomUUID();                             // 本当のひみつの番号は、友達の部屋には送られてこない
  bags.set(key, clean(m.bag)); player.message(JSON.stringify({ type: "login", key }));
};
