// bundle.js が作るファイル。直接なおさない
const defs = {
"./game.js": function (module, require) {
// もちたぴ vs こーん ぬりあい：試合の計算（通信のしかたには関係しない部分）
// server.js（自分のパソコン）と worker.js（Cloudflare）の両方がこのファイルを使う。1つの対戦が、このファイル1つ分（いくつも立てるのは lobby.js）
const base = require("./docs/stage.js"), Stage = base.want ? base.build(base.want) : base;   // want＝メガバトルとして作る（arena.js が決める）
const MEGA = !!Stage.mega, SOLO = Stage.solo || 0, SIDE = SOLO ? SOLO / 2 : MEGA ? 10 : 4;                // SIDE＝1チームの人数
const Up = require("./upgrades.js");
const makeBrain = require("./brain.js"), makeTactics = require("./tactics.js");
const makeTower = require("./tower.js"), makeDango = require("./dango.js"), makeKoshi = require("./koshi.js"), makeSurvive = require("./survive.js");
const { W, H, BALL, ARMS, SUBS, LOB, arm, solve, inWall, inPond, blocked, support } = Stage;
const CELL = SOLO ? 16 : 8, HALF_ = CELL / 2, EACH = CELL * CELL / 64, LOOSE = SOLO ? 3 : 0, COLS = W / CELL, ROWS = H / CELL;
const MATCH = SOLO ? 1500 : MEGA ? 420 : 240, DT = 1 / 30;
// 出てくる台の上も、ふつうの床。塗れて、もぐれて、広さにも数える。homeTop＝台の上の高さ（台でなければ 0）
const homeTop = (x, y) => { for (let t = 1; t <= 2; t++) { const h = Stage.current.homes[t]; if (h && x >= h[0] && x <= h[0] + h[2] && y >= h[1] && y <= h[1] + h[3]) return Stage.wallTop(h); } return 0; };
const ground = (x, y) => homeTop(x, y) || Stage.ground(x, y);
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
const DASH = { time: 2.4, speed: 430, dmg: 45, blast: 92, paint: 40 };   // スターダッシュ：向いている方へ突進。通り道を塗り、さわった敵にダメージ。最後に爆発
const SURF = { waves: [85, 125, 165], gap: 0.75, heal: 30, dmg: 32 };   // ざぶーん：まわりに広がる3つの波。味方のHPをもどし、敵にダメージ。塗りもする
const SP_PACE = [1, 1.2, 1, 1.1, 1.1];   // 対戦で、1升目塗るとたまる量（もちたぴ / こーん / ほし / ウーパー）。こーんは塗るのが速いので少なめ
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

const owner = SOLO ? new Stage.Big(COLS, ROWS) : new Uint8Array(COLS * ROWS), open = new Uint8Array(SOLO ? 0 : COLS * ROWS), field = new Uint8Array(SOLO ? 0 : COLS * ROWS);   // open=塗れる升目 field=そのうち、広さに数える所（壁の下は数えない）
const clients = new Map();        // id -> { send, name, slot, input }
const MAX_CLIENTS = 32;           // 観戦もふくめた接続の上限
let state = "lobby", time = 0, shots = [], ops = [], fx = [], turrets = [], falls = [], gear = [], result = null;   // gear＝置いたサブ武器
let intro = 0, best = null, stars = null, resultWait = 0, event = null, eventTimes = [], lastEvent = "", nextId = 1, shotId = 1, tick = 0;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, a, b) => Number.isFinite(v) ? clamp(v, a, b) : 0;
const ownerAt = (x, y) => { const k = clamp(y / CELL | 0, 0, ROWS - 1) * COLS + clamp(x / CELL | 0, 0, COLS - 1); return SOLO ? owner.get(k) : owner[k]; };
// 足もとの色。空中や壁の上では 0
let stained = false, wallOwner = new Uint8Array(0); const wallInk = new Map();   // wallInk＝サバイバルの、塗られた面の升（面の番号ごと）
const wallAt_ = (f, n) => SOLO ? wallInk.get(f.id)?.[n] || 0 : wallOwner[f.at + n], wallSet = (f, n, team) => { if (!SOLO) { wallOwner[f.at + n] = team; return; } let a = wallInk.get(f.id); if (!a) wallInk.set(f.id, a = new Uint8Array(f.rows * f.cols)); a[n] = team; };                    // 壁の升を塗ったチーム（Stage.faces の順）と、画面に送る分
const under = (c) => c.climb ? c.team : c.air ? 0 : c.z - ground(c.x, c.y) > 6 ? (c.onFloor ? roofed(c) : 0) : soaked(c);
// 物の上に立っているときの、足もとの色
function roofed(c) { const t = soakAt(c.x, c.y, c.z); return c.dive && t !== c.team && TOUCH.some(([i, j]) => soakAt(c.x + i, c.y + j, c.z) === c.team) ? c.team : t; }
// 足もとの色。溶けているときは体がひらたく広がるので、すぐ横に自分の色があれば、つながっている（細いインクの上も泳げる）
const TOUCH = [[11, 0], [-11, 0], [0, 11], [0, -11]];
function soaked(c) { const t = ownerAt(c.x, c.y); return c.dive && t !== c.team && TOUCH.some(([i, j]) => ownerAt(c.x + i, c.y + j) === c.team && Math.abs(ground(c.x + i, c.y + j) - c.z) < 8) ? c.team : t; }
const melted = (c) => c.dive && under(c) === c.team;            // 自分の色に溶けて、かくれている。よその所で溶けても、相手に見える
// 自分の色から、溶けたまま飛び出すと、勢いがのこっている間（GUSH 秒）は速くて、通った所が少しぬれる。つづけては使えない
const GUSH = 0.28, GUSH_REST = 0.9;
function gush(c, own, moving) {
  if (!c.dive || c.climb || c.air || !c.onFloor || c.roll > 0) { c.gush = 0; return 0; }
  if (own && !(c.gush > 0)) { c.wetAt = tick; return 0; }
  if (!moving) { c.gush = 0; return 0; }
  if (!(c.gush > 0)) { if (c.wetAt !== tick - 1 || tick - (c.gushAt || -999) < (GUSH + GUSH_REST) * 30) return 0; c.gush = GUSH; c.gushAt = tick; fx.push(["gush", c.x | 0, c.y | 0, c.z | 0, c.team]); }
  const k = c.gush / GUSH; c.gush -= DT; if (tick % 2 === 0) tread(c, c.x, c.y, 8 + 5 * k) || paint(c.x, c.y, 8 + 5 * k, c.team, c, true); return k;
}
const eventIs = (k) => event && event.kind === k;

// 前半分がもちたぴ(1)、後ろ半分がこーん(2)。4人ずつ、メガバトルは10人ずつ。player が null なら CPU が動かす
// 塔の敵（tower.js）。対戦のときは空っぽ
const foes = [], all = () => SOLO && solo.on ? solo.crowd() : foes.length ? slots.concat(foes, tower.body || []) : slots;
const deeds = () => ({ paint: 0, ko: 0 });
const slots = Array.from({ length: SIDE * 2 }, (_, n) => ({ team: SOLO ? n + 1 : n < SIDE ? 1 : 2, i: SOLO ? n % 5 : n % SIDE, player: null, folk: (SOLO ? n >> 1 : n) % (SOLO ? Stage.FOLKS.length : SIDE), knack: 0, gauge: 0, b: Up.boosts(null), did: deeds() }));
const add = (c, key, n) => { if (c && c.did) c.did[key] = (c.did[key] || 0) + n; };   // 表彰のために数える
const fullHp = (c) => awake(c, "hp") * c.b.hp;
// キャラごとの能力：もちたぴは体力が多め、こーんは連射（とためる速さ）が速め、ほしは高くとべる、ウーパーはHPのもどりが早い（サバイバルでも、少しずつもどる）
const kindOf = Stage.kindOf, dashing = (c) => c.roll > 0 && kindOf(c.team) === 3;
const NATURE = [null, { hp: 1.2 }, { rate: 1.12 }, {}, { heal: 1.6 }], LEAP = [1, 1, 1, 1.18, 1], SELF = 0.15;
function respawn(c) {
  const p = c.player && clients.get(c.player);
  const own = p && p.profile, times = (up) => { for (const k in up) c.b[k] = (c.b[k] ?? 1) * up[k]; };
  c.b = Up.boosts(own); times(NATURE[kindOf(c.team)]);
  c.cast = p ? Up.castFor(own, kindOf(c.team)) : Stage.CAST[c.mask]?.kind === kindOf(c.team) ? c.mask : kindOf(c.team) - 1;
  const { coin, grit, hops, ...up } = Stage.CAST[c.cast].up; times(up); Object.assign(c.b, { coin, grit, hops, sp: c.b.sp * (1 + 0.02 * (Up.levelOf(own, c.cast) - 1)) });
  if (p && !SOLO) times(Up.modOf(own, chosen(p)));              // サバイバルは武器をひろうので、改造はない
  c.form = Up.formOf(own, c.cast); c.cards = Up.cardsOf(own); c.cardLvs = c.cards.map((id) => Up.cardLv(own, id)); c.wear = (own?.equip || []).filter(Boolean); c.cardPow = c.cards.map((id) => Stage.CARD_POW[Up.cardLv(own, id)]); c.sets = {}; for (const k in Stage.SETS) if (Up.trio(own, k)) c.sets[k] = true; c.shine = Up.shine(own);
  if (c.sets.speed) c.b.leap = 1.14; if (c.sets.sp && !SOLO) c.gauge = Math.max(c.gauge, SP_NEED * 0.3);
  tower.bless(c);
  const home = tower.on ? { x: W / 2 + (c.team === 1 ? -1 : 1) * Stage.current.tower, y: H / 2 } : { x: c.team === 1 ? 105 : W - 105, y: H / 2 };
  const back = c.i > 4 ? (c.team === 1 ? 48 : -48) : 0;        // 10人のときは、5人ずつ2列
  Object.assign(c, { x: home.x + back, y: home.y + (MEGA ? (c.i % 5 - 2) * 42 : (c.i - 1.5) * 46), hp: 100 * c.b.hp, tea: 100,
    gritted: false, hopped: false, bubble: 0, hopAt: 0, zoom: 0, start: 8, popped: 0, heat: 0,
    weapon: p ? chosen(p) : cpuPick(SHOP_ARMS, Stage.FOLKS[c.folk].arm), kit: p ? chosenSub(p) : cpuPick(SHOP_SUBS, 0), throwAt: 0, sticky: 0, fizz: 0,
    cool: 0, dead: 0, dive: false, safe: 1.5, aim: c.team === 1 ? 0 : Math.PI,
    held: false, charge: 0, roll: 0, parry: 0, ran: 0, lit: 0, soft: 0, think: 0, pitch: 0, z: support(home.x, H / 2, 999), fresh: !tower.on, vz: 0, vx: 0, vy: 0, air: null, jump: false, onFloor: true, goal: null, route: null, mind: null, hurtBy: null, hurtAt: 0, resting: false, streak: 0, awake: false, calm: 0, back: 0, fill: 0, surf: null });
  if (tower.on) { tower.rise(c); c.hp = fullHp(c); }
}

// 1升目塗った分の SP をためる。c.fill は今ためてよい残りで、時間がたつとふえる
function charge(c) {
  const add = awake(c, "gauge") * c.b.sp * (SOLO ? c.b.spfill || 0 : 1) * EACH, give = tower.on ? add : Math.min(c.fill, add * SP_PACE[kindOf(c.team)]);
  c.fill -= give; c.gauge = Math.min(SP_NEED, c.gauge + give);
}
// サバイバルの島は広いので、塗れる升かどうかは、表にしないで、塗るときに調べる（メモリをへらすため）
const canInk = (k) => !Stage.outside(k % COLS * CELL + HALF_, (k / COLS | 0) * CELL + HALF_) && !inPond(k % COLS * CELL + HALF_, (k / COLS | 0) * CELL + HALF_);
// 段のふちまで塗ったら、あふれて、横の面をたれる
function spillOver(x, y, r, team) {
  const z = ground(x, y);
  for (const f of Stage.facesNear(x, y)) {
    const px = x - f.x, py = y - f.y, d = px * f.nx + py * f.ny, u = px * f.dx + py * f.dy; if (d > 0 || -d > r * 0.8 || u < 4 || u > f.long - 4 || Math.abs(Stage.edgeTop(f, u) - z) > 10) continue;
    paintWall(x - f.nx * (d - 1), y - f.ny * (d - 1), Stage.edgeTop(f, u) - 3, Math.min(20, r * 0.35), team);
  }
}
// なわばり：チームごとの塗った升の数と、そのLv（1秒に1回だけ数えなおす）
let inked = [], turfLv = [], turfNow = [];
function turfing() { for (const c of slots) if (c.dead <= 0 && inked[c.team] >= 0) { turfNow[c.team] = Stage.turf(inked[c.team] * CELL * CELL, solo.duo); turfLv[c.team] = turfNow[c.team][1]; } }
// by を渡すと、新しく自分の色にした分だけ SP がたまる
function paint(x, y, r, team, by, thin) {                       // thin＝軌道のしぶき。まわりのとびちりは付けない（通信をへらす）
  if (by) r *= by.b.paint * tower.wide(by);
  const blobs = [[x, y, r]];
  if (!thin) for (let i = 0; i < 3; i++) {
    const a = rand(0, 7), d = r * rand(0.8, 1.2);
    blobs.push([x + Math.cos(a) * d, y + Math.sin(a) * d, r * rand(0.2, 0.4)]);
  }
  const way = Stage.spill(x, y, r * 1.25 + LOOSE, CELL);
  for (const q of blobs) {
    if (way && q !== blobs[0] && !way.has(q[0], q[1])) continue;   // かべの向こうや、段の上へは とびちらない
    const [bx, by_, br] = q.map(Math.round), part = Stage.spill(bx, by_, br + LOOSE, CELL); ops.push([bx, by_, br, team]); if (q === blobs[0] && way && !thin) spillOver(bx, by_, br, team);
    for (let cy = Math.max(0, (by_ - br) / CELL | 0); cy <= Math.min(ROWS - 1, (by_ + br) / CELL | 0); cy++)
      for (let cx = Math.max(0, (bx - br) / CELL | 0); cx <= Math.min(COLS - 1, (bx + br) / CELL | 0); cx++) {
        if (Math.hypot(cx * CELL + HALF_ - bx, cy * CELL + HALF_ - by_) > br + LOOSE) continue;
        const k = cy * COLS + cx;
        if ((part && !part.has(cx * CELL + HALF_, cy * CELL + HALF_)) || !(SOLO ? canInk(k) : open[k])) continue;
        if (by && (SOLO ? owner.get(k) : owner[k]) !== team) { by.did.paint += EACH; charge(by); }
        if (SOLO) { const was = owner.get(k); if (was !== team) { owner.set(k, team); inked[team] = (inked[team] || 0) + 1; if (was) inked[was]--; } } else owner[k] = team; stained = true;
      }
  }
}

// 軌道から落ちる小さなしぶき。z の高さから落ちて、床に着いたときに塗る
let drips = [];
// 弾が1コマで進んだ道に、すきまなくしぶきを落とす
// 床のほかの、ぜんぶの物（壁・屋根・物の下・丸い物・飾り）のインク。[x, y, z, 半径, チーム, 向き, 足もとの高さ]
// 向き（Stage.touches と同じ）があれば、その面のうらへは通りぬけない。足もとがあれば、そこまで下へたれている
const blots = new Set(), BLOTS = 5000, SOAK = 64, soakBox = new Map(); let vops = [];
const soakKey = (x, y) => Math.floor(y / SOAK) * 100003 + Math.floor(x / SOAK);
function soakCells(q, f) { const r = q[3] + 2; for (let j = Math.floor((q[1] - r) / SOAK); j <= Math.floor((q[1] + r) / SOAK); j++) for (let i = Math.floor((q[0] - r) / SOAK); i <= Math.floor((q[0] + r) / SOAK); i++) f(j * 100003 + i); }
function soakHas([a, b, c, r, , way, foot], x, y, z) {
  const d = Math.hypot(x - a, y - b), deep = way < 0 ? 0 : way === 0 ? a - x : way === 1 ? b - y : way === 2 ? x - a : way === 3 ? y - b : way === 4 ? c - z : z - c;
  return deep < 10 && (Math.hypot(d, z - c) <= r + 2 || (foot > -900 && z < c && z >= foot - 8 && d <= Math.max(9, r * 0.5) + 2));
}
function soakAt(x, y, z) { const list = soakBox.get(soakKey(x, y)); if (list) for (let i = list.length - 1; i >= 0; i--) if (soakHas(list[i], x, y, z)) return list[i][4]; return 0; }   // 物の表面の、その点の色
function dropBlot(q) { if (!blots.delete(q)) return; soakCells(q, (k) => { const l = soakBox.get(k), n = l ? l.indexOf(q) : -1; if (n >= 0) { l.splice(n, 1); if (!l.length) soakBox.delete(k); } }); }
function blotAt(x, y, z, r, team, way = -1, foot = -999) {
  const q = [x, y, z, clamp(r, 12, 130)].map(Math.round), k = q[3] * 0.7, side = way < 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : way > 3 ? [[1, 0, 0], [0, 1, 0]] : way % 2 ? [[1, 0, 0], [0, 0, 1]] : [[0, 1, 0], [0, 0, 1]]; q.push(team, way, Math.round(foot));
  if (soakAt(q[0], q[1], q[2]) === team && side.every(([i, j, h]) => [-k, k].every((n) => soakAt(q[0] + i * n, q[1] + j * n, q[2] + h * n) === team)) && (foot < -900 || soakAt(q[0], q[1], foot + 6) === team)) return;   // もう同じ色
  const under_ = new Set(); soakCells(q, (c) => { for (const o of soakBox.get(c) || []) if (o[5] === way && (o[6] < -900 || foot > -900) && Math.hypot(o[0] - q[0], o[1] - q[1], o[2] - q[2]) + o[3] <= q[3] && o[3] <= q[3] * (o[6] > -900 ? 0.5 : 1)) under_.add(o); }); for (const o of under_) dropBlot(o);   // すっかりかくれた古い塗りは、忘れる
  soakCells(q, (c) => { const l = soakBox.get(c); l ? l.push(q) : soakBox.set(c, [q]); }); blots.add(q); if (blots.size > BLOTS) dropBlot(blots.values().next().value); stained = true; vops.push(q);
}
// (x, y, z) ではじけたインクを、r までにある物の、見えている面ぜんぶにつける。物のかげにはつかない
function douse(x, y, z, r, team) {
  if (!team) return; let n = 0;
  for (const [a, b, c, way, d, f, u] of Stage.touches(x, y, z, r)) {
    const wide = Math.sqrt(r * r - d * d); if (wide < 9) continue; if (++n > 10) break;
    if (d > 20 && [0.3, 0.6, 0.85].some((k) => Stage.wallAt(x + (a - x) * k, y + (b - y) * k, z + (c - z) * k))) continue;
    const [nx, ny] = way < 0 || way > 3 ? [0, 0] : [[1, 0], [0, 1], [-1, 0], [0, -1]][way];
    blotAt(a, b, c, wide, team, way, nx || ny ? Math.max(0, support(a + nx * 16, b + ny * 16, c, 2)) : -999); if (!f) continue;
    const v = c - f.low, thin = Math.max(9, wide * 0.5);         // 登れる面の升も、同じ色にする
    for (let row = 0; row < f.rows; row++) for (let col = Math.max(0, (u - wide) / 16 | 0); col <= Math.min(f.cols - 1, (u + wide) / 16 | 0); col++) { const du = Math.abs(col * 16 + 8 - u), dv = row * 16 + 8 - v; if (Math.hypot(du, dv) <= wide + 6 || (dv < 0 && du <= thin + 4)) wallSet(f, row * f.cols + col, team); }
  }
}
// 物に当たったインク。(x, y, z) のいちばん近くの面に、半径 r。角なら、となりの面にもまわりこむ
function paintWall(x, y, z, r, team, by) {
  const [q] = Stage.touches(x, y, z, 48); if (!q) return; if (by) r *= by.b.paint;
  const d = q[4] || 1, k = Math.min(1, 3 / d); douse(q[0] + (x - q[0]) * k, q[1] + (y - q[1]) * k, q[2] + (z - q[2]) * k, r, team);
}
// 物の上にいる人の足もとを塗る。物の上でなければ false
function tread(c, x, y, r) {
  if (c.z - ground(x, y) < 9) return false; const top = support(x, y, c.z + 10, 2); if (Math.abs(top - c.z) > 24 || top - ground(x, y) < 9) return false;
  blotAt(x, y, top, r * (c.b?.paint || 1), c.team, SOLO ? 4 : -1); return true;
}
// かべをけって、うしろの上へとぶ。hop の間は、かべに向かって進んでいても勢いがのこる
function kick(c, nx, ny) { c.hop = 0.35; c.vz = 290; c.vx = nx * 210; c.vy = ny * 210; c.onFloor = false; c.hopAt = tick; add(c, "hop", 1); }
// 面の表にない物（木・タンク・とう・建物の中の壁など）も、塗った所なら登れる。相手の陣地の台だけは登れない
function cling(c, dx, dy, len, was) {
  const s = len > 0.01 || was ? Stage.solid(c.x, c.y, c.z + 6, 24) : null; if (!s || (s[5] && s[5] === Stage.current.homes?.[3 - c.team])) return false;
  const [a, b, nx, ny, top] = s, into = len > 0.01 ? -(dx * nx + dy * ny) / len : 0, side = len > 0.01 ? (dy * nx - dx * ny) / len : 0;
  if (into < (was ? -0.4 : 0.35) || (soakAt(a, b, Math.min(top, c.z + 6)) !== c.team && soakAt(a, b, Math.min(top, c.z + 16)) !== c.team)) return false;
  c.climb = { way: Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 0 : 2) : ny > 0 ? 1 : 3 }; c.vx = c.vy = c.vz = 0; c.onFloor = false;
  if (c.jump) { c.jump = false; c.climb = null; kick(c, nx, ny); return false; }
  const sp = 210 * c.b.speed * Math.min(1.4, awake(c, "speed")), k = side * sp * DT, x = c.x - ny * k, y = c.y + nx * k, z = c.z; if (!stuck(c, x, y)) { c.x = x; c.y = y; }
  if (into > 0.2) { c.z += sp * into * DT; if (stuck(c, c.x, c.y)) c.z = z; }
  if (c.z >= top - 3) { c.z = top + 5; c.climb = null; c.vz = 70; for (const d of [14, 9]) if (!stuck(c, c.x - nx * d, c.y - ny * d)) { c.x -= nx * d; c.y -= ny * d; break; } add(c, "climb", 1); }
  return true;
}
function scale(c, dx, dy, len) {
  const was = c.climb; c.climb = null; if (c.hop > 0) c.hop -= DT;
  if (!c.dive || c.roll > 0 || c.hop > 0) return false;
  const f = Stage.faceAt(c.x, c.y, c.z + 6, 25); if (!f) return cling(c, dx, dy, len, was);
  const u = (c.x - f.x) * f.dx + (c.y - f.y) * f.dy, into = len > 0.01 ? -(dx * f.nx + dy * f.ny) / len : 0, side = len > 0.01 ? (dx * f.dx + dy * f.dy) / len : 0;
  if (into < (was ? -0.4 : 0.35)) return false;
  const row = clamp((c.z + 6 - f.low) / 16 | 0, 0, f.rows - 1), col = clamp(u / 16 | 0, 0, f.cols - 1);
  if (wallAt_(f, row * f.cols + col) !== c.team) return cling(c, dx, dy, len, was);
  c.climb = f; c.vx = c.vy = c.vz = 0; c.onFloor = false;
  if (c.jump) { c.jump = false; c.climb = null; kick(c, f.nx, f.ny); return false; }   // けって、うしろへとぶ
  const sp = 210 * c.b.speed * Math.min(1.4, awake(c, "speed")), k = side * sp * DT, nx = c.x + f.dx * k, ny = c.y + f.dy * k;
  if (!stuck(c, nx, ny)) { c.x = nx; c.y = ny; }
  if (into > 0.2) c.z += sp * into * DT;
  const peak = Stage.edgeTop(f, (c.x - f.x) * f.dx + (c.y - f.y) * f.dy); if (c.z >= peak - 3) { c.z = peak + 5; c.climb = null; c.vz = 70; const x = c.x - f.nx * 9, y = c.y - f.ny * 9; if (!stuck(c, x, y)) { c.x = x; c.y = y; } add(c, "climb", 1); }
  return true;
}
function trail(s, px, py, pz) {
  const far = Math.hypot(s.x - px, s.y - py), n = Math.min(4, Math.max(1, Math.round(far / 13)));
  for (let i = 1; i <= n; i++) drip(px + (s.x - px) * i / n, py + (s.y - py) * i / n, pz + (s.z - pz) * i / n, s.trail * 0.85, s.team, s.by, true);
}
function drip(x, y, z, r, team, by, thin) { x += rand(-3, 3); y += rand(-3, 3); const low = Math.max(ground(x, y), support(x, y, z, 2)); drips.push({ x, y, r: r * rand(0.85, 1.15), team, by, thin, top: low - ground(x, y) > 8 ? low : null, t: Math.sqrt(2 * clamp(z - low, 0, 300) / Stage.DRIP) }); }
const DROP = 4;                                                // しぶき1つぶのダメージ。真上に落ちてきたときだけ当たる
function dripping() {
  drips = drips.filter((d) => {
    if ((d.t -= DT) > 0) return true;
    d.top !== null ? blotAt(d.x, d.y, d.top, d.r, d.team, SOLO ? 4 : -1) : paint(d.x, d.y, d.r, d.team, d.by, d.thin);
    if (state === "play" || state === "demo") for (const o of all()) if (o.team !== d.team && o.dead <= 0 && o.hp > 0 && !melted(o) && Math.hypot(o.x - d.x, o.y - d.y) < 17 + (o.big || 0) && o.z < (d.top ?? ground(d.x, d.y)) + 60 && (d.top === null || o.z > d.top - 20)) damage(o, DROP, d.team, d.by);
    return false;
  });
}

function tellMates(team, note) { const text = JSON.stringify(note); for (const p of clients.values()) if (p.joined && p.slot >= 0 && slots[p.slot].team === team) p.send(text); }   // 合図は、なかまにだけ送る
function broadcast(msg) { const text = JSON.stringify(msg); for (const c of [...clients.values()]) c.send(text); }

// n はステージ番号。-1 なら、前と違うものをおまかせで選ぶ
// demo は、メニューの後ろで流れる CPU だけの試合。ルールは毎回くじびき
// goal＝"dango" なら、おだんごあつめ。"koshi" なら、コーンみこし
function start(n, demo = false, goal = "") {
  tower.stop(); dango.stop(); koshi.stop(); intro = 0;
  if (solo.on) solo.stop();
  if (demo && !goal) goal = ["", "dango", "koshi"][Math.random() * 3 | 0];
  if (n < 0) n = (Stage.index + 1 + (Math.random() * (Stage.battle - 1) | 0)) % Stage.battle;
  if (SOLO && !demo) solo.duo = room.duo;
  prepare(n); tactics.reset(); for (const c of slots) if (c.mind) c.mind.aim = c.mind.sour = null;
  if (!demo) result = null;                                    // デモの間は、前の試合の結果を残す
  time = MATCH; state = demo ? "demo" : "play";
  if (!demo) for (const p of clients.values()) p.ready = false;
  eventTimes = MEGA ? [370, 318, 266, 214, 162, 110, 48].map((t) => rand(t, t + 12)) : [rand(195, 207), rand(147, 159), rand(97, 109), rand(42, 54)];
  if (SOLO && !demo) { solo.duo = room.duo; slots.forEach((c, n) => { c.team = solo.duo ? Math.floor(n / solo.duo) + 1 : n + 1; }); }   // 2人組・3人組は、組で1つのチーム（色も同じ）
  cast(); for (const c of slots) c.run = 0;
  slots.forEach((c) => { respawn(c); c.gauge = 0; c.did = deeds(); });
  if (SOLO) { eventTimes = []; if (!demo) solo.begin(); return; }
  for (let t = 1; t <= 2; t++) {
    paint(BASE[t].x, BASE[t].y, 80, t); const h = Stage.current.homes[t]; if (h) for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) paint(h[0] + 36 + (h[2] - 72) * i / 4, h[1] + 36 + (h[3] - 72) * j / 4, 50, t, null, true);   // 台の上は、はじめから自分の色
  }
  if (goal === "dango") dango.begin();
  if (goal === "koshi") koshi.begin();
  if (demo) reseat();
}
// ステージを敷いて、まっさらにする
function prepare(n, more) {
  Stage.set(n);
  if (!SOLO) for (let k = 0; k < open.length; k++) {
    const x = k % COLS * CELL + 4, y = (k / COLS | 0) * CELL + 4;
    open[k] = Stage.outside(x, y) || inPond(x, y) ? 0 : 1;
    field[k] = open[k] && (!inWall(x, y) || homeTop(x, y)) ? 1 : 0;
  }
  makeRoutes();
  blots.clear(); soakBox.clear(); vops = []; stained = false; SOLO ? owner.clear() : owner.fill(0); inked = []; turfLv = []; turfNow = []; wallInk.clear(); wallOwner = new Uint8Array(SOLO ? 0 : Stage.faces().cells); for (const c of slots) c.climb = c.wall = null; drips = []; shots = []; ops = []; fx = []; turrets = []; falls = []; gear = []; event = null;
  broadcast({ type: "reset", stage: n, mega: SOLO || MEGA, duo: SOLO ? solo.duo : 0, sides: Stage.sides, ...more });
}

function ratio() {
  if (SOLO) return [0, 0];
  const n = [0, 0, 0];
  let total = 0;
  for (let k = 0; k < field.length; k++) if (field[k]) { total++; n[owner[k]]++; }
  return [n[1] / total * 100, n[2] / total * 100];
}
// 試合のがんばりに応じてポイントを配る。同じ人が2つの画面で入っていても1回だけ
const PAY = { paint: 40, ko: 10, win: 60, dango: 8, ride: 1.5, star: 150, more: 80, solo: { ko: 60, first: 200, place: 90 } };   // solo＝サバイバル：1人たおすごと・1位・2位からの順位（たおすほど得）。ほかは 何升で1ポイント、1人たおすごと、勝ったとき、おだんご1こ、みこしに1秒、表彰（大きい2つ / ほか）
// 今日のお題と記録。1つの試合で1回だけ
function note(p, c, paint, win) { return Up.tally(p.profile, c.did, { win, paint, solo: SOLO || 0, place: c.place, half: SOLO > 0 && c.place <= Math.ceil(SOLO / (solo.duo || 1)) / 2 }); }
// サバイバルで、やられたあと終わる前にぬけた人の分
function early(p) { const c = slots[p.slot]; if (!SOLO || !solo.on || state !== "play" || !c || !(c.dead > 0) || !p.profile || store.noPay) return; const paint = Math.floor(c.did.paint / PAY.paint); if (paint + c.did.ko <= 0) return; note(p, c, paint, false); Up.raise(p.profile, c.cast, paint + c.did.ko * PAY.solo.ko); c.did = deeds(); save(p); tell(p); }
function reward() {
  const paid = new Set();
  for (const c of slots) {
    const p = c.player && clients.get(c.player);
    if (!p || !p.profile || paid.has(p.profile)) continue;
    const paint = Math.floor(c.did.paint / PAY.paint), ko = c.did.ko * (SOLO ? PAY.solo.ko : PAY.ko);
    const carried = (c.did.dango || 0) * PAY.dango, ride = Math.round((c.did.ride || 0) * PAY.ride), best = result[3] || (result[0] === result[1] ? 0 : result[0] > result[1] ? 1 : 2);
    const win = paint + ko + carried > 0 && best === c.team ? PAY.win : 0;   // 何もしなければ 0
    const mine = (l, from) => !!l && l.slice(from).some((w) => w[0] === slots.indexOf(c)), star = !stars || paint + ko + carried + ride <= 0 ? 0   // 表彰された分。何もしていない人にはなし
      : (mine(stars.paint, 2) + mine(stars.ko, 2)) * PAY.star + (stars.more || []).filter((l) => mine(l, 3)).length * PAY.more;
    if (SOLO) {                                                // サバイバル：残った順位が高いほど多い
      const place = Math.round((c.place === 1 ? PAY.solo.first : PAY.solo.place * (1 - (c.place - 1) / Math.ceil(SOLO / (solo.duo || 1)))) * (0.5 + SOLO / 40)), used = paint + ko > 0; paid.add(p.profile); const quest = used && !store.noPay ? note(p, c, paint, c.place === 1) : null; const coin = Math.round((paint + ko + place + star) * (c.b.coin || 0)), grew = used && !store.noPay ? Up.raise(p.profile, c.cast, paint + ko + place) : null; if (used && !store.noPay) { p.profile.points += paint + ko + place + star + coin; save(p); }
      p.send(JSON.stringify({ type: "reward", paint, ko, win: 0, coin, grew, star, place: used ? place : 0, rank: c.place, quest })); tell(p); continue;
    }
    paid.add(p.profile); if (!store.noPay) p.profile.points += paint + ko + win + carried + ride + star;
    const quest = paint + ko + win + carried > 0 && !store.noPay ? note(p, c, paint, win > 0) : null;
    const all = paint + ko + win + carried + ride + star, coin = Math.round(all * (c.b.coin || 0)), grew = all > 0 && !store.noPay ? Up.raise(p.profile, c.cast, all) : null; if (!store.noPay) p.profile.points += coin;
    if (paint + ko + win + carried + star) save(p);
    p.send(JSON.stringify({ type: "reward", coin, grew, paint, ko, win, dango: carried, ride, star, quest }));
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
  if (client.slot >= 0 && !solo.on) Object.assign(slots[client.slot], { weapon: chosen(client), kit: chosenSub(client) });   // 先に参加していても、買った武器を持てるように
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
function climb(guard) {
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
  cast(); tower.begin(side, level, guard);
}
// ---- おだんごあつめ（対戦のもう1つのルール）。中身は dango.js ----
const dango = makeDango({ W, H, Stage, BASE, slots, rand, ratio, ground, fx: (e) => fx.push(e), reach: (x, y) => homeRoute[1]?.[navAt(x, y)] >= 0 && !inPond(x, y) });
// ---- コーンみこし（対戦のもう1つのルール）。中身は koshi.js ----
const koshi = makeKoshi({ Stage, slots, ratio, ground, fx: (e) => fx.push(e), shift: (c, dx, dy, dz) => {   // 乗っている人もいっしょに動かす
  c.z += dz; if (!stuck(c, c.x + dx, c.y)) c.x += dx; if (!stuck(c, c.x, c.y + dy)) c.y += dy;
} });
// ---- サバイバル。中身は survive.js ----
// 宝箱から出る武器：人には、その人がショップで買ったもの（1つも買っていなければ初期武器）。CPU には、ショップの武器か初期武器
const START_ARMS = ARMS.map((_, i) => i).filter((i) => !ARMS[i].price && !ARMS[i].legend), START_SUBS = SUBS.map((_, i) => i).filter((i) => !SUBS[i].price);
function loot(c) {
  const p = c.player && clients.get(c.player), one = (l) => l[Math.random() * l.length | 0], pool = (goods, first, can) => { const mine = p ? goods.filter((i) => can(p.profile, i)) : Math.random() < 0.5 ? goods : []; return mine.length ? mine : first; };
  const fresh = (l) => l.filter((w) => !c.bag?.some((o) => o.w === w)), arms = pool(SHOP_ARMS, START_ARMS, Up.canUse), left = fresh(arms).length ? fresh(arms) : fresh(START_ARMS);   // まだ持っていない武器から出す。買った武器が全部そろったら、初期武器
  return [one(left.length ? left : arms), one(pool(SHOP_SUBS, START_SUBS, Up.canSub))];
}
let gameOver = false;                                         // サバイバル：ダウンにしないで、ほんとうにたおすとき
const solo = makeSurvive({ turf: (team) => turfLv[team] || 0, W, H, DT, Stage, slots, rand, clamp, ground, blocked, inPond, support, loot, free: (c) => free(c), paint: (...a) => paint(...a), damage: (...a) => damage(...a), fx: (e) => fx.push(e), human: (c) => !!c.player, kill: (c, by) => { c.roll = 0; c.safe = 0; c.hp = 0; gameOver = true; damage(c, 1, by ? by.team : 0, by || null); gameOver = false; } });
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
  const list = Object.entries(SOLO ? { bell: 1, help: 1, lord: 50, gift: 1, drive: 50, box: 4, chain: 3, heal: 30, walk: 3000, dive: 5, hop: 15, sub: 3 } : { pick: 3, dango: 3, steal: 2, haul: 100, guard: 2, gate: 1, ride: 5, chain: 3, stop: 1, heal: 30, alive: 90, walk: 1500, dive: 5, hop: 8, sub: 3, down: 3 })
    .map(([key, least]) => { const got = top(key); return got && got[0] >= least && (got[1] <= 2 || key === "bell") ? [key, ...got] : null; }).filter(Boolean);
  const rule = ["pick", "dango", "steal", "haul", "guard", "gate", "ride", "bell", "help", "lord"], luck = new Map(list.map((l) => [l[0], Math.random()]));
  while (more.length < 6 && list.length) {
    const worth = (l) => (l[0] === "bell" ? 9 : rule.includes(l[0]) ? 3 : 0) + (l.slice(3).some((w) => !seen.has(w[0])) ? 2 : 0) + (l.slice(3).some((w) => slots[w[0]].player) ? 1.5 : 0) + luck.get(l[0]);
    list.sort((a, b) => worth(b) - worth(a)); const l = list.shift(); more.push(l); for (const w of l.slice(3)) seen.add(w[0]);
  }
  for (const l of more) l[1] = l[0] === "alive" ? 100 - l[1] : l[0] === "walk" || l[0] === "haul" ? Math.round(l[1] / (SOLO ? 10 : 20)) : Math.round(l[1]);   // ふつうは 20、サバイバルは 10 で 1m
  return { paint, ko, ...(more.length ? { more } : {}) };
}
const resultLong = () => stars ? (stars.more ? 21 + 2.2 + stars.more.length * 0.55 + 2.6 : 21) : 16;   // 結果を見せる秒
function finish() {
  if (state === "demo") return start(-1, true);
  if (SOLO) {                                                  // 順位。[0, 0, "solo", 1位の枠, [枠, 順位, たおした数, 名前]…]
    const list = solo.result((c) => clients.get(c.player)?.name || ""); result = [0, 0, "solo", list[0][0], list]; solo.stop(); state = "result"; time = 0; best = null; stars = prizes(); resultWait = resultLong(); setTimeout(announce, 0); reward(); return;
  }
  result = dango.on ? dango.result() : koshi.on ? koshi.result() : ratio(); dango.stop(); koshi.stop(); state = "result"; time = 0; event = null; stars = prizes(); resultWait = resultLong();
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
  if (c.thing || c.core || !who || who.foe || c.foe || c === who || c.team !== who.team || c.dead > 0 || c.hp >= fullHp(c) - 0.5) return;
  const was = c.hp; c.hp = Math.min(fullHp(c), c.hp + amount); add(who, "heal", c.hp - was);
  if (c.soft > 0) return;
  c.soft = 0.15; fx.push(["heal", c.x | 0, c.y | 0, c.z + 18 | 0, c.team, slots.indexOf(who)]);
}
// who は攻撃した人（いなければ巨大もち）
// 技カードと、強化のおまけ
const holds = (c, id) => c.cardPow?.[c.cards.indexOf(id)] || 0;   // 技カードの効き目の倍率（つけていなければ0）
function prey(who, c) {                                        // 敵をたおしたとき
  if (holds(who, 0)) who.zoom = 4 * holds(who, 0);
  if (holds(who, 2)) who.hp = Math.max(who.hp, Math.min(fullHp(who), who.hp + 40 * holds(who, 2)));
  if (holds(who, 3)) { who.tea = 100; who.hp = Math.max(who.hp, Math.min(fullHp(who), who.hp + 40 * (holds(who, 3) - 1))); }
  if (who.sets?.attack) { paint(c.x, c.y, 95, who.team, who); douse(c.x, c.y, c.z + 14, 95, who.team); }
}
function damage(c, amount, team, who) {
  if (c.core) return c.team !== team && tower.hurt(amount, who);
  if (c.ride && team !== c.team && !gameOver) c = c.ride;       // 車に乗っている人のかわりに、車が受ける
  if (c.thing) { if (c.team === team || c.hp <= 0) return false; spark(c, team, who); return solo.strike(c, amount, team, who); }
  if (c.team === team && !gameOver) { if (!c.knock) mend(c, amount * MEND * (who?.b?.care || 1), who); return false; }
  if (c.dead > 0 || c.safe > 0) return false;
  if (c.roll > 0) amount *= ROLL.guard;
  amount *= (c.b.guard || 1) * (c.back > 0 ? BACK.guard : 1) * (who ? who.b.attack * Math.max(awake(who, "attack"), who.back > 0 ? BACK.attack : 1) : 1);
  if (who && who !== c) amount *= (who.b.close && Math.hypot(who.x - c.x, who.y - c.y) < 170 ? who.b.close : 1) * (who.popped > 0 ? 1 + 0.2 * holds(who, 6) : 1);
  if (c.start > 0) amount *= 1 - 0.3 * holds(c, 7);
  if (c.bubble > 0) amount *= 0.6;
  c.hp -= SOLO && team ? solo.shield(c, amount) : amount;     // アーマーがあれば、先にアーマーがへる（もやもやは防げない）
  spark(c, team, who); c.hurtBy = who; c.hurtAt = tick; if (who && team !== c.team && !c.player) tactics.hit(c, who);
  if (tower.on) tower.struck(c, who);
  if (c.hp <= 0 && c.b.grit && !c.gritted && team && amount < 900) { c.gritted = true; c.hp = 1; c.safe = Math.max(c.safe, 0.6); fx.push(["grit", slots.indexOf(c)]); return true; }   // ねばうぱ
  if (c.hp <= 0 && SOLO && !gameOver && solo.knock(c, who)) return true;   // 2人組：まだ助けられる
  if (SOLO && c.hp <= 0 && c.knock) who = c.knock.by || who;      // たおした数は、ダウンさせた人に入る
  if (c.hp <= 0 && who && who !== c && !(who.dead > 0)) prey(who, c);
  if (c.hp <= 0 && c.foe) tower.felled(c, who);
  else if (c.hp <= 0) {
    c.dead = SOLO ? 9999 : tower.on ? 3 : DOWN; if (tower.on) tower.down(c); add(c, "down", 1); solo.down(c);
    if (who && !who.foe) { if (c.hold) add(who, "steal", c.hold); if (koshi.on && Math.hypot(c.x - koshi.x, c.y - koshi.y) < 190) add(who, "guard", 1); if (c.awake) add(who, "stop", 1); }
    dango.drop(c); c.charge = 0; c.gauge = Math.floor(c.gauge * 0.6);
    if (holds(c, 5) && !SOLO) explode({ blast: 85 * holds(c, 5), dab: 80 * holds(c, 5), power: 0.5, team: c.team, by: c, who: c, z: c.z }, c.x, c.y);
    if (team) paint(c.x, c.y, 55, team); fx.push(["splash", c.x | 0, c.y | 0, 45, team || c.team]);   // team 0＝もやもやにやられた
    fx.push(["ko", slots.indexOf(c), who ? (who.foe ? -2 - who.kind : slots.indexOf(who)) : -1, c.x | 0, c.y | 0]);
    if (!SOLO && c.player && who && who !== c && !who.foe && !tower.on) fx.push(["foewear", slots.indexOf(c), slots.indexOf(who), (who.cards || []).map((id, n) => [id, who.cardLvs?.[n] ?? 0]), who.wear || []]);   // やられた人の画面に、たおした人の持ちものを出す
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
// 敵の置いたサブで、こわせるもの（せんべいバリアは crack で別にへらす）
const frail = (o, team) => o.team !== team && o.kit !== 7 && !o.broken && o.hp > 0;
function hurtGear(o, amount, team, who) { o.hp -= amount; spark(o, team, who); if (o.hp <= 0) { o.broken = true; fx.push(["splash", o.x | 0, o.y | 0, 40, team]); } }
// z があれば、その高さを通るものだけに当てる
function hurtTurrets(x, y, r, amount, team, who, flat, z = null) {
  for (const o of gear) if (frail(o, team) && (!flat || sameHeight(who, o.z)) && (z === null || Math.abs(z - o.z - 12) < 26) && Math.hypot(o.x - x, o.y - y) < r + 12) hurtGear(o, amount, team, who);
  for (const t of turrets) if (t.team !== team && (!flat || sameHeight(who, t.z)) && Math.hypot(t.x - x, t.y - y) < r + 14) hurtTurret(t, amount, team, who);
}

// 玉を1つ出す。向き(aim)と上下の角度(pitch)の方へ飛び、重力で落ちる
function shoot(c, o, by) {
  if (tower.on && by && !by.foe) o = tower.fit(o, by);
  const blur = o.spread * (c.b?.blur ?? 1), a = c.aim + rand(-blur, blur), sp = o.v * rand(0.97, 1.03), flat = Math.cos(c.pitch) * sp;
  let [x, y, z] = [c.x, c.y, c.z + 18];
  if (o.rise) { z += o.rise; const nx = x + Math.cos(a) * o.ahead, ny = y + Math.sin(a) * o.ahead; if (!blocked(nx, ny, z)) { x = nx; y = ny; } }   // めんぼうは、ふり上げた頭の上から
  shots.push({ id: shotId++, x, y, z, vx: Math.cos(a) * flat, vy: Math.sin(a) * flat, vz: Math.sin(c.pitch) * sp, g: o.g,
    dmg: o.dmg, paint: o.paint, trail: o.trail || 0, t: 0, blast: o.blast || 0, splash: !!o.splash, bounce: !!o.bounce, split: o.split || 0, hold: o.hold || 0, back: o.back, home: o.home || 0, burst: o.burst || 0, size: o.size, rain: o.rain, skin: o.skin,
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
    const back = parrier(c.team, nx, ny, nz, Math.cos(c.aim), Math.sin(c.aim));
    if (back) {                                                // 計算ふでにはね返されると、同じ強さの弾になって自分へもどってくる
      const s = { id: shotId++, x: nx, y: ny, z: nz, vx: -Math.cos(c.aim) * 900, vy: -Math.sin(c.aim) * 900, vz: 0, g: BALL.tip.g, dmg: power[0] + power[1] * p, paint: 22, trail: 11, line: true, t: 0, blast: 0, splash: false, size: 7, team: c.team, by: c, who: c };
      fling(s, back); shots.push(s); fx.push(["beam", me.x | 0, me.y | 0, me.z + 18 | 0, nx | 0, ny | 0, nz | 0, c.team]); return;
    }
    x = nx; y = ny; z = nz;
    drip(x, y, z, (11 + 7 * p) * (armOf(c).line || 1), c.team, c);                      // 高い所を通っても、真下の床にしぶきが落ちて塗れる
    for (const [o, at] of foes) if (!hit.has(o) && hits(at, x, y, z, 18)) { hit.add(o); damage(o, power[0] + power[1] * p, c.team, c); }
    hurtTurrets(x, y, 4, 8, c.team, c, false, z);
  }
  if (stopped) { paint(x, y, 20, c.team, c); paintWall(x, y, z, 20 + 10 * p, c.team, c); }
  else shots.push({ id: shotId++, x, y, z, vx: Math.cos(c.aim) * flat * BALL.tip.v, vy: Math.sin(c.aim) * flat * BALL.tip.v, vz: up * BALL.tip.v, g: BALL.tip.g,
    dmg: 20 + 20 * p, paint: 22, trail: 11 + 5 * p, line: true, t: 0, blast: 0, splash: false, size: 6, team: c.team, by: c, who: c });
  fx.push(["beam", me.x | 0, me.y | 0, me.z + 18 | 0, x | 0, y | 0, z | 0, c.team]);
}

// (x, y, z) を (vx, vy) の向きに通る team の弾を、いま計算ふではね返せる人。うしろから来た弾は、はね返せない
function parrier(team, x, y, z, vx, vy) {
  for (const c of slots) {
    if (!(c.parry > 0 && armOf(c).parry) || c.team === team || c.dead > 0) continue;
    const { reach, half } = armOf(c), d = Math.hypot(x - c.x, y - c.y);
    if (d < reach + 16 && Math.abs(z - c.z - 18) < 52 && (half > 3 || (vx * Math.cos(c.aim) + vy * Math.sin(c.aim) < 0.2 * Math.hypot(vx, vy) && (d < 24 || Math.cos(Math.atan2(y - c.y, x - c.x) - c.aim) > Math.cos(half + 0.1))))) return c;
  }
  return null;
}
const rang = (c, x, y, z) => { add(c, "parry", 1); fx.push(["parry", x | 0, y | 0, z | 0, c.team]); };
// 弾 s を、撃った人の方へはね返す。ここからは、はね返した人の弾になる
function fling(s, c) {
  const to = s.who && s.who !== c && !(s.who.dead > 0) ? s.who : null, sp = Math.max(300, Math.hypot(s.vx, s.vy)), a = to ? Math.atan2(to.y - s.y, to.x - s.x) : Math.atan2(-s.vy, -s.vx), t = to ? Math.max(0.06, Math.hypot(to.x - s.x, to.y - s.y) / sp) : 0;
  s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp; s.vz = to ? clamp((to.z + 15 - s.z) / t + s.g * t / 2, -500, 700) : 80;
  Object.assign(s, { team: c.team, by: c, who: c, aim: a, hold: 0, home: 0, healed: null, struck: null }); rang(c, s.x, s.y, s.z);
}
function brush(c, a = armOf(c)) {                                            // 計算ふで：広い扇をなぎはらう。壁の向こうには届かない
  const { reach, half, dmg, wide = 0, parry = 0 } = a; c.parry = parry;
  for (let k = -half; k <= half + 0.01; k += 0.18)
    for (let r = 25; r <= reach; r += 16) {
      const x = c.x + Math.cos(c.aim + k) * r, y = c.y + Math.sin(c.aim + k) * r;
      if (blocked(x, y, c.z + 18)) { paintWall(x - Math.cos(c.aim + k) * 16, y - Math.sin(c.aim + k) * 16, c.z + 26, 26, c.team, c); break; }
      if (tread(c, x, y, 6 + wide + r * 0.1)) continue; if (Math.abs(ground(x, y) - c.z) < 60) paint(x, y, 6 + wide + r * 0.1, c.team, c);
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
  for (const o of gear) if (frail(o, c.team) && inFan(o)) hurtGear(o, dmg, c.team, c);
  for (const t of turrets) if (t.team !== c.team && inFan(t)) hurtTurret(t, dmg, c.team, c);
  fx.push(["sweep", c.x | 0, c.y | 0, +c.aim.toFixed(2), c.team, c.weapon]);
}

// 伝説の武器。銃剣の左クリック：切る
function cut(c, a) {
  const k = a.slash, free = eventIs("rain"), cost = k.cost / tank(c);
  if (c.throwAt > 0 || c.bare || c.using || c.dive || c.roll > 0 || c.air || (!free && c.tea < cost)) return false;
  if (!free) c.tea -= cost;
  c.throwAt = k.cool; c.cool = Math.max(c.cool, 0.18); c.tosses = ((c.tosses || 0) + 1) % 10; brush(c, k); return true;
}
// 大餅：自分のいる所の、上から落とす。家の中では、天井の下から
function slam(c, a) {
  const { blast, power, high, v } = a.drop;
  shots.push({ id: shotId++, x: c.x, y: c.y, z: c.z + (SOLO && Stage.indoors(c.x, c.y) ? 60 : high), vx: 0, vy: 0, vz: -v, g: 0, hold: 0, dmg: 0, paint: 0, trail: 0, t: 0, blast, power, size: 26, skin: 92, team: c.team, by: c, who: c });
}
// 刀：切って、斬撃を飛ばして、ふみこむ
function draw(c, a) { brush(c, a); shoot(c, a.fly, c); c.lunge = { left: a.lunge, x: Math.cos(c.aim), y: Math.sin(c.aim) }; }
function lunge(c) {
  const k = c.lunge; if (c.air || c.ride || c.sky || c.roll > 0 || c.climb) { c.lunge = null; return; }
  for (let d = 0; d < 12 && k.left > 0; d += 4, k.left -= 4) {
    const x = c.x + k.x * 4, y = c.y + k.y * 4;
    if (stuck(c, x, y) || inPond(x, y) || !Stage.onFloor(x, y) || ground(x, y) - c.z > 6 || all().some((o) => o.team !== c.team && o.dead <= 0 && Math.abs(o.z - c.z) < 40 && Math.hypot(o.x - x, o.y - y) < 30 + (o.big || 0))) { k.left = 0; break; }   // 敵の前で止まる
    c.x = x; c.y = y;
  }
  if (k.left <= 0) c.lunge = null;
}

function pound(c, a) {                                         // もちつききね：目の前の丸い所をたたく
  let d = 14; while (d < a.ahead && !blocked(c.x + Math.cos(c.aim) * d, c.y + Math.sin(c.aim) * d, c.z + 18)) d += 6;
  const x = c.x + Math.cos(c.aim) * d, y = c.y + Math.sin(c.aim) * d;
  if (!tread(c, x, y, a.pound - 8) && sameHeight(c, ground(x, y))) paint(x, y, a.pound - 8, c.team, c); douse(x, y, c.z + 10, a.pound - 8, c.team);
  for (let r = d + 32; r <= a.wave; r += 22) {                     // 前へ走るひび。壁か段で止まる
    const wx = c.x + Math.cos(c.aim) * r, wy = c.y + Math.sin(c.aim) * r;
    if (blocked(wx, wy, c.z + 18)) break; if (tread(c, wx, wy, 19)) continue; if (!sameHeight(c, ground(wx, wy))) break;
    paint(wx, wy, 19, c.team, c);
  }
  for (const o of all()) if (o.team !== c.team && Math.abs(o.z - c.z) < 45 + (o.big || 0) && Math.min(Math.hypot(o.x - x, o.y - y), Math.hypot(o.x - (x + c.x) / 2, o.y - (y + c.y) / 2)) < a.pound + (o.big || 0) && !walled(c, o, a.dmg)) damage(o, a.dmg, c.team, c);
  for (const o of gear) if (o.kit === 7 && o.team !== c.team && o.struck !== tick && sameHeight(c, o.z) && Math.hypot(o.x - x, o.y - y) < a.pound + 20) { o.struck = tick; crack(o, a.dmg, c.team, c); }
  hurtTurrets(x, y, a.pound - 14, a.dmg, c.team, c, true);
  fx.push(["splash", x | 0, y | 0, a.pound, c.team]);
}

// ざぶざぶポンプ：床を走る波。つぶが横にならんで進み、床を塗る。1つの波は、同じ相手に1回だけ当たる
function surge(c, a) {
  const { n, half, far, v } = a.wave, ring = half > 3, hit = new Set(), z = c.onFloor ? c.z : support(c.x, c.y, c.z);
  for (let i = 0; i < n; i++) {
    const k = ring ? i / n * Math.PI * 2 : (i / (n - 1) * 2 - 1) * half, side = ring ? 0 : (i - (n - 1) / 2) * 12, t = c.aim + k;
    shots.push({ id: shotId++, x: c.x - Math.sin(c.aim) * side, y: c.y + Math.cos(c.aim) * side, z: z + 9, vx: Math.cos(t) * v, vy: Math.sin(t) * v, vz: 0, g: 900, hold: 0, dmg: a.dmg, paint: 20, trail: 0, t: 0, blast: 0, size: 11, skin: 91, team: c.team, by: c, who: c, wave: { hit, far, v, push: a.wave.push } });
  }
}
function flood(s) {                                          // 波の1つぶ。まだ走るなら true
  const w = s.wave, px = s.x, py = s.y, pz = s.z, low = pz - 9; s.vz = 0; s.x += s.vx * DT; s.y += s.vy * DT; w.far -= w.v * DT;
  const back = parrier(s.team, s.x, s.y, s.z, s.vx, s.vy); if (back) { s.wave = null; fling(s, back); return true; }
  if (!Stage.onFloor(s.x, s.y) || Stage.outside(s.x, s.y)) return false;
  const floor = support(s.x, s.y, low + 12); if (ground(s.x, s.y) - low > 20 && floor - low < -20 || floor - low > 20 || blocked(s.x, s.y, low + 12)) { paintWall(px, py, low + 24, 24, s.team, s.by); return false; }   // 壁や高い段に当たると、くだけて壁を塗る
  s.z = Math.max(floor, low - 420 * DT) + 9;                    // 低い段からは、流れ落ちる
  const wall = gear.length ? wallBetween(s.team, px, py, pz, s.x, s.y, s.z) : null; if (wall) { if (!w.hit.has(wall)) { w.hit.add(wall); crack(wall, s.dmg, s.team, s.who); } return false; }
  if (s.z - floor < 12 && Math.abs(ground(s.x, s.y) - floor) < 12) paint(s.x, s.y, s.paint, s.team, s.by);
  for (const o of all()) {
    if (o.dead > 0 || w.hit.has(o) || o === s.who || Math.hypot(o.x - s.x, o.y - s.y) > 24 + (o.big || 0) || Math.abs(o.z - s.z + 9) > 24 + (o.big || 0)) continue;   // ジャンプすれば、よけられる
    if (o.team === s.team) { w.hit.add(o); if (!o.foe) mend(o, s.dmg * MEND * (s.who?.b?.care || 1), s.who); continue; }
    if (o.safe > 0) continue; w.hit.add(o); damage(o, s.dmg, s.team, s.who);
    if (o.big || o.roll > 0 || o.air || o.ride || o.sky || o.foe) continue;
    for (let d = 0; d < w.push; d += 5) { const x = o.x + s.vx / w.v * 5, y = o.y + s.vy / w.v * 5; if (stuck(o, x, y) || !Stage.onFloor(x, y) || ground(x, y) - o.z > 6) break; o.x = x; o.y = y; }   // 床のない所や壁へは押さない
  }
  for (const t of [...turrets, ...gear.filter((o) => frail(o, s.team))]) if (t.team !== s.team && !w.hit.has(t) && Math.hypot(t.x - s.x, t.y - s.y) < 26 && Math.abs(t.z - s.z + 9) < 35) { w.hit.add(t); (t.kit === undefined ? hurtTurret : hurtGear)(t, s.dmg, s.team, s.who); }
  return w.far > 0;
}

// 武器ごとの動き。held=ボタンを押している / moving=動いている
function weapon(c, held, moving) {
  if (c.using) held = false;                                   // 回復アイテムを使っている間は、撃てない
  const pressed = held && !c.held;
  c.held = held;
  if (c.dive || c.bare) { c.charge = 0; c.held = false; return; }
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
      c.pitch = Math.min(c.pitch, solve(999, 0, a.ball)); use(a.cost, a.cool); spray();   // 持ちかえた直後でも、上へは飛ばさない
    } else if (held && moving && c.tea > 1) {                  // ころがす
      if (!free) c.tea -= a.eat * DT / tank(c);
      const fx_ = c.x + Math.cos(c.aim) * 20, fy = c.y + Math.sin(c.aim) * 20;
      for (const k of a.wide) {
        const px = fx_ - Math.sin(c.aim) * k, py = fy + Math.cos(c.aim) * k;
        if (tread(c, px, py, 15)) continue; if ((!inWall(px, py) || homeTop(px, py)) && sameHeight(c, ground(px, py))) paint(px, py, 15, c.team, c);
      }
      if (tick % 3 === 0 && blocked(c.x + Math.cos(c.aim) * 30, c.y + Math.sin(c.aim) * 30, c.z + 18)) paintWall(c.x + Math.cos(c.aim) * 12, c.y + Math.sin(c.aim) * 12, c.z + 40, a.wide.at(-1) + 14, c.team, c);   // 壁におしつけると、壁も塗れる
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
    if (a.pound) pound(c, a); else if (a.drop) slam(c, a); else if (a.fly) draw(c, a); else if (a.reach) brush(c); else if (a.wave) surge(c, a); else shoot(c, { spread: 0.01, ...a.ball, split: a.split, rain: a.rain, skin: a.rain && 90, dmg: 0, paint: 0, size: 17 }, c);
  }
}

// ---- サブ武器 --------------------------------------------------------------
// 投げる。落ちた所で land() が、置きもの(gear)にするかワープする
function toss(c, pitch) {
  const arm = armOf(c); if (arm.nosub) return arm.slash ? cut(c, arm) : false;
  const k = SUBS[c.kit], cost = k.cost / tank(c), free = eventIs("rain");
  if (c.throwAt > 0 || c.bare || c.dive || c.roll > 0 || c.air || (!free && c.tea < cost)) return false;
  if (!free) c.tea -= cost;
  c.throwAt = 0.7; c.tosses = ((c.tosses || 0) + 1) % 10; add(c, "sub", 1);
  const ball = Stage.lobOf(c.kit), flat = Math.cos(pitch) * ball.v;   // とびうつり玉だけ、遠くまで飛ぶ
  shots.push({ id: shotId++, sub: c.kit, x: c.x, y: c.y, z: c.z + 20, vx: Math.cos(c.aim) * flat, vy: Math.sin(c.aim) * flat, vz: Math.sin(pitch) * ball.v, g: ball.g, aim: c.aim,
    dmg: 0, t: 0, size: 9, team: c.team, by: c, who: c });
  return true;
}
// 投げたサブが飛んでいる間。かべに当たったら真下に落ちる。まだ飛ぶなら true
function flySub(s, px, py, pz, land, hitWall) {
  if (!hitWall) { if (land) landSub(s, s.x, s.y, ground(s.x, s.y)); return !land; }
  if (blocked(px, py, s.z)) { landSub(s, px, py, support(px, py, pz)); return false; }   // かべの上にのった
  s.x = px; s.y = py; s.vx = s.vy = 0;
  if (!Stage.onFloor(px, py)) return s.z > -60;                // 穴の上の建物に当たったら、そのまま下へ落ちて消える
  if (s.z > ground(px, py)) return true;
  landSub(s, px, py, ground(px, py)); return false;
}
function landSub(s, x, y, z) {
  const c = s.who, k = SUBS[s.sub];
  if (s.sub === 5) {                                           // とびうつり玉
    if (Stage.atHome(3 - c.team, x, y, 13) || c.dead > 0 || c.team !== s.team || c.roll > 0 || Stage.outside(x, y, 13) || !Stage.onFloor(x, y)) return;
    fx.push(["warp", c.x | 0, c.y | 0, c.z | 0, x | 0, y | 0, z | 0, c.team]);
    Object.assign(c, { x, y, z: support(x, y, z + 2), vx: 0, vy: 0, vz: 0, air: null, onFloor: true, route: null, goal: null });
    tread(c, x, y, 34) || paint(x, y, 34, c.team, c); return;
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
    if (o.broken) return false;                                // こわされた（爆発はしない）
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
      if (!inWall(x, y) || (homeTop(x, y) && homeTop(o.x, o.y))) paint(x, y, 14, o.team, o.by);
      for (const c of all()) if (c.team !== o.team && Math.hypot(c.x - o.x, c.y - o.y) < near + (c.big || 0)) damage(c, 2.2, o.team, o.by);
    }
    return o.t > 0;
  });
}

const SUCK = 330;                                              // すいこみもちが引きよせる速さ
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
      const d = far(c); if (!foe(c) || c.roll > 0 || c.air || c.big || d > near || d < 10 || Math.abs(c.z - o.z) > 120) continue;
      const ux = (o.x - c.x) / d, uy = (o.y - c.y) / d, pull = Math.min(d, (SUCK + Math.max(0, -(c.vx * ux + c.vy * uy))) * DT);   // 逃げる速さの分を打ち消すので、走っても泳いでも抜け出せない
      const x = c.x + ux * pull, y = c.y + uy * pull, ok = (a, b) => !stuck(c, a, b) && Stage.onFloor(a, b);
      if (ok(x, y)) { c.x = x; c.y = y; } else if (ok(x, c.y)) c.x = x; else if (ok(c.x, y)) c.y = y;   // 壁にあたったら、壁にそってすべる
    }
    if (o.t > 0) return true;
    boomSub(o, 48, 0.5); return false;
  }
  if (o.kit === 9) {
    if (!o.wet) { o.wet = true; paint(o.x, o.y, 46, o.team, o.by); }
    for (const c of slots) if (c.team === o.team && c.dead <= 0 && far(c) < near && Math.abs(c.z - o.z) < 30) c.fizz = 3;
    return o.t > 0;
  }
  if (o.kit === 11) {                                          // ぴょんぴょん台
    for (const c of slots) if (c.team === o.team && c.dead <= 0 && c.onFloor && !c.air && !c.sky && !c.knock && !c.ride && far(c) < near && Math.abs(c.z - o.z) < 20) { c.vz = Stage.current.low ? 380 : 590; c.onFloor = false; c.hopAt = tick; c.hopped = false; fx.push(["pop", o.x | 0, o.y | 0, o.z | 0, o.team]); }
    return o.t > 0;
  }
  if (o.kit === 12) { for (const c of slots) if (c.team === o.team && c.dead <= 0 && far(c) < near && Math.abs(c.z - o.z) < 70) c.bubble = 0.15; return o.t > 0; }   // あわのまもり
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
  if (kindOf(c.team) === 1) { c.roll = ROLL.time * (koshi.on ? 0.8 : 1) * (c.form === 1 ? 1.35 : 1); c.hp = Math.max(c.hp, fullHp(c)); }                             // もちんもちんコロコロ
  else if (kindOf(c.team) === 3) { c.roll = DASH.time; if (c.form === 1) c.gauge = SP_NEED * 0.35; }
  else if (kindOf(c.team) === 4) c.surf = { n: 0, t: 0 };
  else turrets = [...turrets.filter((t) => t.by !== c || (c.form === 2 && t === turrets.findLast((o) => o.by === c))), { x: c.x, y: c.y, z: support(c.x, c.y, c.z), hp: MACHINE, lit: 0, t: (dango.on ? 2.4 : 4.8) * (c.form === 1 ? 1.4 : 1), cool: 0, aim: c.aim, team: SOLO ? c.team : 2, by: c }];   // 計算された機械。置けるのは1人1台で、前のは消える
  fx.push(["sp", c.x | 0, c.y | 0, c.team]);
}

// ざぶーん：波は、出した人といっしょに動く
function surfing() {
  for (const c of slots) {
    const q = c.surf; if (!q) continue; if (c.dead > 0) { c.surf = null; continue; } if ((q.t -= DT) > 0) continue;
    const waves = c.form === 1 ? [...SURF.waves, 205] : SURF.waves, cure = SURF.heal * (c.form === 2 ? 1.7 : 1), R = waves[q.n]; q.t = SURF.gap; fx.push(["wave", c.x | 0, c.y | 0, R, c.team, Math.round(c.z)]);
    douse(c.x, c.y, c.z + 14, R, c.team); const z = ground(c.x, c.y); for (let d = 0; d < R; d += 34) for (let k = 0, n = d ? Math.ceil(d / 6) : 1; k < n; k++) { const x = c.x + Math.cos(k / n * 6.2832) * d, y = c.y + Math.sin(k / n * 6.2832) * d; if (Math.abs(z - c.z) < 60 && Math.abs(ground(x, y) - z) < 45 && !Stage.outside(x, y, 0)) paint(x, y, 27, c.team, c); }
    for (const o of all()) {
      if (o.dead > 0 || Math.hypot(o.x - c.x, o.y - c.y) > R + (o.big || 0) || !sameHeight(c, o.z, o.big)) continue;
      if (o.team !== c.team) { if (!walled(c, o, SURF.dmg)) damage(o, SURF.dmg, c.team, c); } else if (slots.includes(o) && !o.knock) { const gain = Math.min(cure, Math.max(0, fullHp(o) - o.hp)); o.hp += gain; if (o !== c) add(c, "heal", gain); }
    }
    hurtTurrets(c.x, c.y, R - 20, SURF.dmg, c.team, c, true); if (++q.n >= waves.length) c.surf = null;
  }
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
  const z = s.z ?? s.by?.z, high = z !== undefined && Stage.parted(x, y, z + 8, ground(x, y));   // high＝建物の上の階
  const way = high ? null : Stage.spill(x, y, wide * 1.25, CELL); if (!high) paint(x, y, wide, s.team, s.by);
  if (!high) for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + rand(-0.2, 0.2), d = wide * rand(1, 1.25);
    const u = x + Math.cos(a) * d, v = y + Math.sin(a) * d, r = rand(14, 24); if (!way || way.has(u, v)) paint(u, v, r, s.team, s.by);
  }
  const roof = Stage.roofAt(x, y), at = z === undefined ? (roof ?? ground(x, y)) : Math.max(z, ground(x, y)); douse(x, y, (roof !== null && at > roof - 40 ? Math.max(roof, at) : at) + 6, wide * 1.1, s.team);   // まわりの物にも、上・横・下ぜんぶにつく
  for (const o of all()) {
    const d = Math.max(0, Math.hypot(o.x - x, o.y - y) - (o.big || 0));
    if (z !== undefined && SOLO && Stage.parted(o.x, o.y, z + 8, o.z + 8)) continue;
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
  if (dashing(c) && (c.player || !(dx || dy))) { dx = Math.cos(c.aim); dy = Math.sin(c.aim); }   // スターダッシュ：いつも、見ている方へまっすぐ
  if (c.air) {                                                 // もちトランポリンで飛んでいる
    const a = c.air, k = Math.min(1, a.t += DT / 1.3);
    c.x = a.x + (a.tx - a.x) * k; c.y = a.y + (a.ty - a.y) * k;
    c.z = a.z + (ground(a.tx, a.ty) - a.z) * k + Math.sin(Math.PI * k) * 190;
    if (k >= 1) { c.air = null; c.vz = c.vx = c.vy = 0; paint(c.x, c.y, 45, c.team, c); }
    return false;
  }
  const len = Math.hypot(dx, dy); if (scale(c, dx, dy, len)) return len > 0.01;
  const f = under(c);
  const swim = 310 * (c.b.swim || 1), push = gush(c, f === c.team, len > 0.01); let sp = c.dive && f === c.team ? swim : 185;
  const a = armOf(c);
  if (a.kind === 1 && c.held) sp = a.run;
  if (a.kind === 2 && c.charge > 0) sp = 115;
  if (a.kind === 4 && a.ball) sp *= 0.88;
  if (a.spin && c.held) sp *= 0.75;
  if (f && f !== c.team) sp = 85 * (c.b.mire || 1);
  if (push) sp += Math.max(0, swim - sp) * push;
  sp *= c.b.speed * (c.zoom > 0 ? 1.25 : 1) * (c.hp < fullHp(c) * 0.3 ? 1 + 0.3 * holds(c, 4) : 1) * (c.onFloor ? 1 : c.b.air || 1);
  sp *= Math.max(awake(c, "speed"), c.back > 0 ? BACK.speed : 1, c.fizz > 0 ? 1.35 : 1) * dango.slow(c);                     // おだんごを持つほど、少し遅い
  if (c.fizz > 0 && (c.fizz -= DT) % 0.25 < DT && len > 0.01) fx.push(["fizz", c.x | 0, c.y | 0, c.z | 0, c.team]);   // ぴゅんぴゅんソーダをふんだ
  if (c.using) sp *= 0.5;
  if (c.sticky > 0) { c.sticky -= DT; sp *= 0.45; }            // ねばねばトラップをふんだ
  if (eventIs("fever")) sp *= 1.6;
  if (c.roll > 0) sp = dashing(c) ? DASH.speed : ROLL.speed;                             // ころころは、覚醒・強化・フィーバーでも速くならない
  if (c.onFloor && inPond(c.x, c.y)) sp *= 0.5;
  if (c.onFloor && len > 0.01) {                               // のぼりは遅く、くだりは速い
    const slope = (Stage.ground(c.x + dx / len * 8, c.y + dy / len * 8) - Stage.ground(c.x, c.y)) / 8;
    sp *= clamp(1 - slope * 0.7, 0.6, 1.3) * (SOLO ? solo.rush(c, slope) : 1);
  }
  const k = sp / Math.max(1, len), grip = c.hop > 0 && !c.onFloor ? 0.04 : Stage.current.ice && c.roll <= 0 ? 0.18 : 1;
  c.vx += (dx * k - c.vx) * grip; c.vy += (dy * k - c.vy) * grip;
  if (stuck(c, c.x, c.y)) free(c);                      // かべの中にはさまったら、外へ出す
  if (!stuck(c, c.x + c.vx * DT, c.y)) c.x += c.vx * DT; else c.vx = 0;
  if (!stuck(c, c.x, c.y + c.vy * DT)) c.y += c.vy * DT; else c.vy = 0;

  const riding = koshi.rides(c);
  if (c.onFloor && !riding) for (const [bx, by, bw, bh, vx, vy] of Stage.current.belts)   // 動く床
    if (c.x > bx && c.x < bx + bw && c.y > by && c.y < by + bh && !stuck(c, c.x + vx * DT, c.y + vy * DT)) { c.x += vx * DT; c.y += vy * DT; }

  // ジャンプと落下。壁より高く跳べば、壁の上に乗れる
  if (c.jump && c.onFloor) { add(c, "hop", 1); c.vz = 310 * LEAP[kindOf(c.team)] * (c.b.leap || 1); c.onFloor = false; c.hopAt = tick; }
  else if (c.jump && c.b.hops && !c.hopped && !c.climb && tick - c.hopAt > 5) { c.hopped = true; c.vz = 290; c.hopAt = tick; add(c, "hop", 1); fx.push(["pop", c.x | 0, c.y | 0, c.z | 0, c.team]); }   // ポップんの2回目
  c.jump = false;
  const base = SOLO ? solo.deck(c, support(c.x, c.y, c.z)) : koshi.deck(c, support(c.x, c.y, c.z));
  if (c.onFloor && c.z - base < 8) c.z = base;               // みこしの台には、歩いてそのまま上がれる
  else {
    c.vz -= (Stage.current.low ? 330 : 800) * (c.vz < 0 ? c.b.float || 1 : 1) * DT; c.z += c.vz * DT; const fast = c.vz;
    c.onFloor = c.z <= base;
    if (c.onFloor) { c.z = base; c.vz = 0; c.hopped = false; if (fast < -150 && holds(c, 1)) { const wide = Math.round(46 * holds(c, 1)); tread(c, c.x, c.y, wide) || paint(c.x, c.y, wide, c.team, c); fx.push(["splash", c.x | 0, c.y | 0, wide, c.team]); } }
  }
  if (c.onFloor && !riding) for (const [x, y, tx, ty] of Stage.current.pads)
    if (Math.hypot(c.x - x, c.y - y) < Stage.PAD) { c.air = { t: 0, x: c.x, y: c.y, z: c.z, tx, ty }; c.onFloor = false; fx.push(["splash", x, y, 30, c.team]); break; }
  return len > 0.01;
}

function rolling(c) {
  c.roll -= DT; c.held = false; const star = kindOf(c.team) === 3, { dmg, paint: wide } = star ? DASH : { dmg: ROLL.dmg, paint: c.form === 2 ? 73 : 52 };
  const near = [0, 1, 2, 3, 4, 5].map((k) => [c.x + Math.cos(k * 1.047) * 34, c.y + Math.sin(k * 1.047) * 34]), flat = ([x, y]) => sameHeight(c, ground(x, y));
  if (tick % 3 === 0) douse(c.x, c.y, c.z + 14, wide, c.team);
  if (tread(c, c.x, c.y, wide)) {} else if (near.every(flat) && flat([c.x, c.y])) paint(c.x, c.y, wide, c.team);
  else for (const p of [[c.x, c.y], ...near]) if (flat(p)) paint(...p, 20, c.team);   // 段のきわでは、同じ高さの所だけ塗る
  const back = c.back > 0 ? BACK.attack : 1;                   // ひくダメージに、覚醒の分は乗せない
  for (const o of all()) if (o.team !== c.team && o.ran <= 0 && sameHeight(c, o.z, o.big) && Math.hypot(o.x - c.x, o.y - c.y) < 46 + (o.big || 0) && damage(o, dmg * back / Math.max(awake(c, "attack"), back), c.team, c)) { o.ran = ROLL.gap; fx.push(["splash", o.x | 0, o.y | 0, 40, c.team]); }
  hurtTurrets(c.x, c.y, 30, 200 * DT, c.team, c, true);
  if (star && c.roll <= 0) { c.roll = 0; explode({ blast: DASH.blast * (c.form === 2 ? 1.4 : 1), dab: c.form === 2 ? 104 : 74, power: 0.8, team: c.team, by: c, who: c, z: c.z }, c.x, c.y); }
}

// ---- CPU の道さがし（26ピクセルの升目で、目的地までの歩数を数える）
const NAV = 26, NC = Math.ceil(W / NAV), NR = Math.ceil(H / NAV), walk = SOLO ? new Stage.Big(Math.ceil(NC), Math.ceil(NR), 9) : new Uint8Array(NC * NR), level_ = new Float32Array(SOLO ? 0 : NC * NR);
let homeRoute = [];
const navAt = (x, y) => clamp(y / NAV | 0, 0, NR - 1) * NC + clamp(x / NAV | 0, 0, NC - 1);
// 段の上へは、スロープからしか行けない。とびおりるのはいい
function probe(k) { const was = walk.get(k); if (was !== 9) return was; const x = k % NC * NAV + NAV / 2, y = (k / NC | 0) * NAV + NAV / 2, v = inWall(x, y, 14) || Stage.cliff(x, y, Stage.step(x, y), 14) ? 0 : 1; walk.set(k, v); return v; }
// サバイバルの島は広いので、自分と行き先のまわりだけを調べる。升も、はじめて通るときに調べる（9＝まだ）
function nearRoute(x, y, c) {
  const at = (v, top) => clamp(v / NAV | 0, 0, top - 1), m = 14, x0 = Math.max(0, at(Math.min(x, c.x), NC) - m), y0 = Math.max(0, at(Math.min(y, c.y), NR) - m), x1 = Math.min(NC - 1, at(Math.max(x, c.x), NC) + m), y1 = Math.min(NR - 1, at(Math.max(y, c.y), NR) + m);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, d = new Int16Array(w * h).fill(-1), z = new Float32Array(w * h).fill(-1), high = (q) => z[q] < 0 ? (z[q] = Stage.step((q % w + x0) * NAV + NAV / 2, ((q / w | 0) + y0) * NAV + NAV / 2)) : z[q], key = (q) => ((q / w | 0) + y0) * NC + q % w + x0, queue = [(at(y, NR) - y0) * w + at(x, NC) - x0]; d[queue[0]] = 0;
  for (let q = 0; q < queue.length; q++) { const n = queue[q], i = n % w; for (const o of [i > 0 ? n - 1 : -1, i < w - 1 ? n + 1 : -1, n - w, n + w]) { if (o < 0 || o >= d.length || d[o] >= 0) continue; if (probe(key(o)) && high(n) - high(o) <= 22) { d[o] = d[n] + 1; queue.push(o); } } }
  return { x0, y0, w, h, d };
}
const steps = (r, k) => { if (!r.d) return r[k]; const i = k % NC - r.x0, j = (k / NC | 0) - r.y0; return i < 0 || j < 0 || i >= r.w || j >= r.h ? -1 : r.d[j * r.w + i]; };
// 遠い行き先へは、道の交差点を1つずつたどって行く
function hop(c, [x, y]) {
  const P = Stage.PLOT, far = Math.hypot(x - c.x, y - c.y); if (far < 1000) return [x, y];
  let best = null, top = Infinity; for (let j = Math.floor(c.y / P) - 1; j <= Math.floor(c.y / P) + 2; j++) for (let i = Math.floor(c.x / P) - 1; i <= Math.floor(c.x / P) + 2; i++) { const a = clamp(i * P, 40, W - 40), b = clamp(j * P, 40, H - 40), d = Math.hypot(a - c.x, b - c.y), v = Math.hypot(a - x, b - y) + d * 0.5; if (d > 120 && d < 1250 && v < top && !Stage.outside(a, b, 60)) { top = v; best = [a, b]; } }
  return best || [x, y];
}
function route(x, y, c) {
  if (SOLO) return nearRoute(x, y, c);
  const dist = new Int16Array(NC * NR).fill(-1), queue = [navAt(x, y)];
  dist[queue[0]] = 0;
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q], cx = k % NC;
    for (const n of [cx > 0 ? k - 1 : -1, cx < NC - 1 ? k + 1 : -1, k - NC, k + NC])
      if (n >= 0 && n < walk.length && walk[n] && dist[n] < 0 && level_[k] - level_[n] <= 22) { dist[n] = dist[k] + 1; queue.push(n); }
  }
  return dist;
}
function makeRoutes() {
  if (SOLO) { walk.clear(); homeRoute = [null]; return; }
  for (let k = 0; k < walk.length; k++) { const x = k % NC * NAV + NAV / 2, y = (k / NC | 0) * NAV + NAV / 2; level_[k] = Stage.step(x, y); walk[k] = inWall(x, y, 14) || Stage.cliff(x, y, level_[k], 14) ? 0 : 1; }
  homeRoute = [null, route(BASE[1].x, BASE[1].y), route(BASE[2].x, BASE[2].y)];
}
// 3升先まで見て、まっすぐ行ける中でいちばん目的地に近い升目へ向かう
function follow(c, dist) {
  const at = navAt(c.x, c.y), cx = at % NC, cy = at / NC | 0;
  let best = Infinity, to = null;
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
    const x = cx + i, y = cy + j, k = y * NC + x;
    if (x < 0 || y < 0 || x >= NC || y >= NR || steps(dist, k) < 0) continue;
    const px = x * NAV + NAV / 2, py = y * NAV + NAV / 2, score = steps(dist, k) + Math.hypot(px - c.x, py - c.y) / NAV * 0.5;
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
  for (const team of SOLO ? [1, 2, 3, 4] : [1, 2]) {
    const list = Stage.FOLKS.map((_, i) => i).sort(() => Math.random() - 0.5);
    slots.filter((c) => (SOLO ? kindOf(c.team) : c.team) === team).forEach((c, n) => { const f = Stage.FOLKS[list[n % list.length]]; c.folk = list[n % list.length]; c.knack = f.skill + rand(-0.14, 0.14); const all = Stage.CAST.map((_, i) => i).filter((i) => Stage.CAST[i].kind === kindOf(c.team)); c.mask = all[Math.random() * all.length | 0]; });
  }
}
const mix = (a, b, k) => a + (b - a) * k;
const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
// c から o が見えるか（かべの向こうは見えない）
function sees(c, o) {
  const d = Math.hypot(o.x - c.x, o.y - c.y), n = Math.ceil(SOLO ? Math.max(d / 26, Math.abs(o.z - c.z) / 9) : d / 26);   // 階がちがう相手は、床板を見のがさないように細かく調べる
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
  const sight = Math.max(range + 70, 300) * mix(0.8, 1.35, s) * (SOLO ? 0.8 : 1);
  const rescue = SOLO && solo.on && solo.mates(c).some((o) => o.knock && o.dead <= 0);
  let foe = null, top = Infinity; m.foes = m.pals = 0;
  for (const o of all()) {
    if (o === c || o.dead > 0 || o.hp <= 0) continue;
    const d = Math.hypot(o.x - c.x, o.y - c.y) - (o.big || 0);
    if (o.team === c.team) { if (d < 300) m.pals++; continue; }
    if (o.thing && (o.thing === "car" ? !o.team : d > 420 || c.hp < 60)) continue;   // 空の車はねらわない。ぬしとは、元気なときだけ戦う
    if (rescue && d > 200) continue;                            // ダウンしたなかまを助けるときは、近い敵だけ相手にする
    const dim = (SOLO && o.player && under(o) === o.team ? 0.75 : 1) * (o.b?.hush && under(o) === o.team ? o.b.hush : 1);   // サバイバル：自分の色の上にいる人は、CPUにも見つかりにくい（人の地図にも映らない）
    if (d > sight * dim || (o.dive && under(o) === o.team && d > 45)) continue;
    const front = Math.abs(turnTo(c.aim, Math.atan2(o.y - c.y, o.x - c.x))) < 1.15;
    if (!front && d > 95 && m.foe !== o && !(c.hurtBy === o && tick - c.hurtAt < 25)) continue;   // うしろは、撃たれるまで気づかない
    if (!sees(c, o)) continue;
    m.foes++; brain.note(m, o); if (s > 0.35) tactics.watch(c, o);   // 相手のくせも、見ておぼえる
    let v = d * (o.knock ? 3 : 1) * (o.safe > 0 ? 2.5 : 1) * (m.foe === o ? 0.75 : 1);
    if (s > 0.4) v *= mix(0.55, 1, clamp(o.hp / 100, 0, 1)) * (o.hold ? 0.7 : 1) * (slots.some((q) => q !== c && q.team === c.team && q.mind?.foe === o) ? 0.85 : 1);   // 弱った相手、なかまがねらう相手から
    if (v < top) { top = v; foe = o; }
  }
  if (!foe && s > 0.3) for (const t of [...turrets, ...gear.filter((o) => (o.kit === 3 || o.kit === 4) && frail(o, c.team))]) { const d = Math.hypot(t.x - c.x, t.y - c.y); if (t.team !== c.team && d < range + 40 && d < top && sees(c, t)) { top = d; foe = t; } }
  if (foe && foe !== m.foe) { m.react = mix(0.55, 0.14, s) * rand(0.8, 1.3); m.hide = !m.last && f.sneak > Math.random() && under(c) === c.team ? 2.6 : 0; }
  m.foe = foe;
  if (foe) { m.last = { x: foe.x, y: foe.y }; m.lost = 2.4 * f.bold + 0.4; }
  // にげるか、つづけるか
  const hp = c.hp / fullHp(c), timid = c.plain ? 1.35 - f.bold : 1.5 - 1.15 * f.bold;
  const danger = hp < mix(0.12, 0.42, s) * timid || (s > 0.35 && foe && !c.awake && ((foe.awake && f.bold < 0.85) || m.foes > m.pals + 2) && hp < 0.95 * timid);
  if (!m.flee && danger && c.roll <= 0) { m.flee = true; m.fled = 0; }
  if (m.flee && ((hp > 0.85 && c.tea > 60) || m.fled > 7)) m.flee = false;
}
// CPU：性格とうまさに合わせて、塗る・戦う・にげる・待ちぶせる・なかまと動く、をえらぶ
// CPUが壁を登る：近くの壁の前へ行く → 塗る → 溶けて登る。登っている間は true
function wallPlan(c, m, s) {
  const f = c.wall.f, u = c.wall.u, bx = f.x + f.dx * u, by = f.y + f.dy * u, near = (c.x - bx) * f.nx + (c.y - by) * f.ny, side = Math.abs((c.x - bx) * f.dx + (c.y - by) * f.dy), a = armOf(c);
  if ((c.wall.t -= DT) <= 0 || c.air || c.tea < 12 || (m.foe && !c.climb && c.z < f.top - 10)) { c.wall = null; c.think = 0; return false; }
  if (c.z >= f.top - 8 && c.onFloor) { c.wall = null; c.think = rand(3, 6); c.goal = { x: c.x - f.nx * 60, y: c.y - f.ny * 60 }; c.route = null; m.pause = rand(1.5, 4); return false; }   // 上に着いた。少しの間、見わたす
  let done = true; const col = clamp(u / 16 | 0, 0, f.cols - 1); for (let r = 0; r < f.rows - 1; r++) if (wallAt_(f, r * f.cols + col) !== c.team) { done = false; break; }
  const stand = c.wall.d, gx = done ? bx - f.nx * 9 : bx + f.nx * stand, gy = done ? by - f.ny * 9 : by + f.ny * stand, d = Math.hypot(gx - c.x, gy - c.y) || 1;
  const want = Math.atan2(by - c.y, bx - c.x), off = turnTo(c.aim, want), turn = mix(4, 13, s) * DT; c.aim = turnTo(0, c.aim + clamp(off * 0.4, -turn, turn));
  if (done) { c.dive = near < 60 && side < 26; move(c, (gx - c.x) / d, (gy - c.y) / d); if (!c.dive && near < 20) c.wall.t -= DT * 3; weapon(c, false, true); return true; }
  c.dive = false; c.pitch = clamp(solve(near, (f.top - f.low) * (0.55 + 0.35 * Math.sin(time * 5)) - 18, a.ball), -0.6, 0.9);
  const ready = near < stand + 26 && side < 20 && Math.abs(off) < 0.2, k = d > 12 ? 1 : 0; move(c, (gx - c.x) / d * k, (gy - c.y) / d * k);
  weapon(c, ready && (a.kind !== 2 || c.charge < 0.6), k > 0); return true;
}
function findWall(c) {                                          // 登れそうな、近くの壁をさがす
  let best = null, top = 420;
  for (const f of SOLO ? Stage.facesAround(c.x, c.y) : Stage.faces()) {
    const tall = f.top - f.low, u = clamp((c.x - f.x) * f.dx + (c.y - f.y) * f.dy, 24, f.long - 24); if (f.edge || f.long < 60 || tall < 45 || tall > 230) continue;
    const bx = f.x + f.dx * u, by = f.y + f.dy * u, d = Math.hypot(bx - c.x, by - c.y); if (d > top || (c.x - bx) * f.nx + (c.y - by) * f.ny < 15 || Math.abs(c.z - f.low) > 30) continue;
    const far = armOf(c).reach || armOf(c).wave || armOf(c).drop || armOf(c).kind === 1 ? 34 : 80; let ok = Math.abs(support(bx - f.nx * 20, by - f.ny * 20, f.top) - f.top) < 12;
    for (let k = 16; ok && k <= far; k += 16) if (stuck(c, bx + f.nx * k, by + f.ny * k)) ok = false;
    for (let k = far; ok && k < d; k += 20) { const q = k / d; if (stuck(c, bx + f.nx * far + (c.x - bx - f.nx * far) * q, by + f.ny * far + (c.y - by - f.ny * far) * q)) ok = false; }
    if (ok) { top = d; best = { f, u, d: far, t: 9 }; }
  }
  return best;
}
const brain = makeBrain({ Stage, rand, clamp, blocked: (...a) => blocked(...a), ownerAt: (x, y) => ownerAt(x, y), armOf: (c) => armOf(c), fullHp: (c) => fullHp(c), sight: (a, b) => sees(a, b), shots: () => shots, slots, marks: () => SOLO && solo.on ? solo.marks() : [], now: () => tick });
const tactics = makeTactics({ Stage, slots, rand, clamp, armOf: (c) => armOf(c), fullHp: (c) => fullHp(c), now: () => tick, ground: (x, y) => ground(x, y), ownerAt: (x, y) => ownerAt(x, y), solo: () => SOLO, painting: () => !SOLO && !dango.on && !koshi.on, canGo: (c, x, y) => { const r = route(x, y, c); if (steps(r, navAt(c.x, c.y)) < 0) return false; c.mind.way = r; return true; } });
function cpu(c) {
  const lv = levelOf(c), f = Stage.FOLKS[c.folk], m = c.mind ||= { react: 0, miss: 0, missTo: 0, missT: 0, side: Math.random() < 0.5 ? 1 : -1, sideT: 0, pause: rand(0, 0.7), lost: 0, hide: 0, joy: 0, foe: null, last: null, spot: null, spotT: 0, flee: false, fled: 0, sx: 0, sy: 0, shy: rand(0, 1), foes: 0, pals: 0, burst: 0, n: slots.indexOf(c) };
  const s = clamp(lv.skill + c.knack, 0, 1);
  if (!c.air && Stage.atHome(c.team, c.x, c.y) && c.z > Stage.ground(c.x, c.y) + 60) {   // 台の上：トランポリンで飛び出す
    if ((m.pause -= DT) > 0) { move(c, 0, 0); return; }
    const own = Stage.current.pads.filter(([x, y]) => Stage.atHome(c.team, x, y)), [x, y] = own[c.exit ??= Math.random() * own.length | 0], d = Math.hypot(x - c.x, y - c.y) || 1;
    c.aim = c.team === 1 ? 0 : Math.PI; c.dive = false; move(c, (x - c.x) / d, (y - c.y) / d); return;
  }
  c.exit = undefined;
  c.cool -= DT * Math.max(0, s - 0.7) * 2;
  const a = armOf(c), range = a.range, ball = a.ball, near = a.kind === 1 || a.kind === 5 || !!a.reach || !!a.wave || !!a.drop;
  m.n++; if (m.n % 4 === 0) look(c, m, f, s, range);
  if (m.foe && (m.foe.dead > 0 || m.foe.hp <= 0 || c.bare)) m.foe = null;                // 武器がないうちは、戦わずにさがす
  if (SOLO && solo.on && solo.risky(c) && !m.ran) { m.ran = true; c.think = 0; m.foe = null; c.wall = null; } else if (SOLO && solo.on && !solo.risky(c)) m.ran = false;
  const foe = m.foe, foeD = foe ? Math.hypot(foe.x - c.x, foe.y - c.y) : Infinity;
  m.react -= DT; m.pause -= DT; m.joy -= DT; m.hide -= DT; if (!foe) m.lost -= DT; if (m.flee) m.fled += DT;
  if (m.lost <= 0 && !foe) m.last = null;

  if (c.wall && wallPlan(c, m, s)) return;

  // ---- どこへ行くか
  c.think -= DT;
  let bring = null, job = false;
  // 作戦（tactics.js）：だんごを運ぶ・みこしに乗る・円へ走るなど、ルールの仕事があるときは、そちらが先
  const free = !c.plain && s > 0.2 && !tower.on && !m.busy && !c.bare && !c.air && c.roll <= 0 && !m.flee && !c.resting && !(SOLO && (!solo.on || solo.risky(c) || c.path || c.order || c.ride || solo.mates(c).some((o) => o.knock && !(o.dead > 0))));
  if (m.aim && !c.goal) { tactics.end(c, m, true); m.had = false; }   // たおされた作戦は、しばらくえらばない
  const aim = free ? tactics.plan(c, m, f, s, foe) : null; if (!free && m.aim) tactics.end(c, m, false);
  if (aim) { if (aim.fresh || !c.goal) { c.goal = { x: aim.x, y: aim.y }; c.route = m.way || route(aim.x, aim.y, c); m.way = null; } c.think = Math.max(c.think, 0.5); c.wall = null; } else if (m.had) c.think = 0;
  m.had = !!aim;
  if (tower.on) { if (c.think <= 0 || !c.goal) { const p = tower.errand(c) || [c.x, c.y]; c.goal = { x: p[0], y: p[1] }; c.route = route(p[0], p[1]); c.think = tower.hurry ? 0.4 : 1.2; } }
  if (!aim && SOLO && solo.on && (c.think <= 0 || !c.goal || Math.hypot(c.goal.x - c.x, c.goal.y - c.y) < 34)) {
    const p = hop(c, solo.errand(c)); c.goal = { x: p[0], y: p[1] }; c.route = route(p[0], p[1], c); c.think = c.bare ? rand(4, 6) : rand(5, 9);
    if (!c.bare && !foe && !c.wall && !solo.risky(c) && c.onFloor && c.tea > 60 && a.kind !== 4 && Math.random() < 0.15) c.wall = findWall(c);
  }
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
  m.busy = !!bring || job;
  if (!aim && !tower.on && !SOLO && !bring && !foe && f.pal > m.shy && !m.flee) {             // なかま思い：近くのなかまについて行く
    if (c.think <= 0 || !c.goal) {
      let pal = null, best = MEGA ? 900 : 1100;
      for (const o of slots) if (o !== c && o.team === c.team && o.dead <= 0 && !o.air && !Stage.atHome(o.team, o.x, o.y)) { const d = Math.hypot(o.x - c.x, o.y - c.y) * (o.player ? 0.6 : 1); if (d < best) { best = d; pal = o; } }
      if (pal) { c.goal = { x: pal.x, y: pal.y }; c.route = route(pal.x, pal.y); c.think = rand(1.5, 2.5); }
    }
  }
  if (!aim && !bring && !foe && m.last && m.lost > 0 && !m.flee && f.bold > 0.5 && Math.hypot(m.last.x - c.x, m.last.y - c.y) > 40) { if (!m.hunt) { m.hunt = true; c.goal = m.last; c.route = route(m.last.x, m.last.y, c); c.think = 2; } }   // 見失った所を、見に行く
  else if (m.hunt && !foe) { m.hunt = false; if (!bring) c.think = 0; }
  if (!aim && !tower.on && !SOLO && !bring && (c.think <= 0 || !c.goal || Math.hypot(c.goal.x - c.x, c.goal.y - c.y) < 34)) {
    c.think = rand(5, 9); c.goal = pickGoal(c, f, s); c.route = route(c.goal.x, c.goal.y);
    if (!foe && !c.wall && c.onFloor && c.tea > 60 && a.kind !== 4 && Math.random() < mix(0.12, 0.5, s) * (a.kind === 2 ? 1.6 : 1)) c.wall = findWall(c);   // 高い所からねらえるストローは、よく登る
    if (!foe && Math.random() < (1 - s) * 0.45 * f.lazy) m.pause = rand(0.3, 1.1);   // 次はどこへ行こうかな、と立ちどまる
  }

  // ---- 必殺技とエネルギー
  if (c.gauge >= SP_NEED && c.roll <= 0 && !c.air) {
    const k_ = kindOf(c.team), hot = k_ === 1 || k_ === 3 ? (foe && foeD < (k_ === 3 ? 300 : 220) && m.react <= 0) : k_ === 4 ? (foe && foeD < 150) || c.hp < 50 || slots.some((o) => o !== c && o.team === c.team && !(o.dead > 0) && o.hp < 45 && Math.hypot(o.x - c.x, o.y - c.y) < 120) : (foe && foeD < 230) || (koshi.on && ride);
    if (hot ? Math.random() < DT * (0.5 + 2.5 * s) * (m.foes > 1 || c.hp < 45 ? 2.5 : 1) : Math.random() < DT * (time < 25 ? 0.5 : 0.03)) special(c);
  }
  const low = a.kind === 4 ? a.cost : Math.max(mix(5, 14, s), a.kind === 2 ? 0 : a.cost);
  if (c.tea < low) c.resting = true;
  if (c.tea > (foe ? 45 : 80)) c.resting = false;
  const on = under(c) === c.team;
  // 敵を知っているときは、少し先を予想して、いちばんいい動きをえらぶ（brain.js）。よわいCPUは、あまり先を考えない
  const plan = !c.simple && c.roll <= 0 && !c.air && !c.climb && !(ride && job) && s > 0.2 && !(SOLO && solo.on && c.path) && (SOLO || ((foe || m.flee || c.resting) && !(bring && (c.hold || !foe || foeD > range * 0.7)))) ? brain.think(c, m, s, f.bold, c.goal ? [c.goal.x, c.goal.y] : null, !!bring || !!aim || (SOLO && solo.on && solo.risky(c))) : null;
  const back = plan ? plan.rest : m.flee || c.resting;

  // ---- どう動くか
  let dx = 0, dy = 0, swim = false, still = false;
  const way = (r) => { const w = r && follow(c, r); if (!w) return false; const d = Math.hypot(...w) || 1; dx = w[0] / d; dy = w[1] / d; return true; };
  const toward = (x, y) => { const d = Math.hypot(x - c.x, y - c.y) || 1; dx = (x - c.x) / d; dy = (y - c.y) / d; };
  if (c.roll > 0) { foe ? toward(foe.x, foe.y) : m.last ? toward(m.last.x, m.last.y) : way(c.route) || toward(c.goal.x, c.goal.y); }
  else if (ride && job && !(m.flee && c.hp < 25)) {            // 乗ったら、おりずに守る
    const mx = koshi.x + Math.cos(c.i * 2) * 20 - c.x, my = koshi.y + Math.sin(c.i * 2) * 20 - c.y, d = Math.hypot(mx, my);
    if (d > 8) { dx = mx / d * 0.5; dy = my / d * 0.5; }
  } else if (aim?.here && !foe && !plan?.rest) { still = true; swim = on && aim.k === "ambush";   // 着いた。もぐって待ちぶせるか、高い所から見わたす
  } else if (aim?.k === "flank" && foe && !plan?.rest) { toward(aim.x, aim.y); swim = on && foeD > range && ownerAt(c.x + dx * 45, c.y + dy * 45) === c.team;   // なかまが正面にいる間に、横へ回る
  } else if (plan && (plan.rest || (!foe && !aim) || c.hp < fullHp(c) * 0.3)) {   // 休む・かくれる・にげる。元気に撃ち合う間の足さばきは、下の foe の所
    const d = Math.hypot(plan.x - c.x, plan.y - c.y); if (plan.still || d < 12) still = plan.rest; else toward(plan.x, plan.y);
    swim = on && (plan.rest || (!!foe && foeD > range + 25 && ownerAt(c.x + dx * 45, c.y + dy * 45) === c.team));
    if (foe && c.onFloor && foeD < range && Math.random() < DT * f.hop * mix(0.3, 1.3, s)) c.jump = true;
  } else if (back) {                                           // にげる・ためる：自分の色にもぐって休む
    swim = on;
    if (foe && foeD < range + 160 || !on) { if (tower.on || SOLO) { if (foe) toward(2 * c.x - foe.x, 2 * c.y - foe.y); else way(c.route); } else way(homeRoute[c.team]); if (foe && foeD < 90 && !dx && !dy) toward(2 * c.x - foe.x, 2 * c.y - foe.y); }
    else still = true;
  } else if (foe && !(bring && (c.hold || foeD > range * 0.7))) {
    if (m.hide > 0 && on && foeD > range * 0.6) { swim = still = true; }   // 待ちぶせ：もぐったまま、近くに来るまで待つ
    else {
      toward(foe.x, foe.y); const ux = dx, uy = dy;
      const best = c.plain ? (near ? (a.kind === 1 ? 20 : range * 0.6) : range * mix(0.55, 0.85, 1 - f.bold)) : near ? (a.kind === 1 ? 20 : range * 0.6) : tactics.gap(c, foe, range * mix(0.55, 0.85, 1 - f.bold)), go = clamp((foeD - best) / 70, s > 0.3 ? -1 : -0.2, 1);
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
  const stairs = SOLO && solo.on ? solo.walk(c) : null; if (stairs) { [dx, dy] = stairs; still = swim = false; if (stairs[2]) c.jump = true; }
  if (m.joy > 0 && !foe && c.onFloor) c.jump = true;           // たおして大よろこび

  // ---- どこをねらうか。人の手のように、おくれて向き、少しずれる
  if ((m.missT -= DT) <= 0) { m.missT = rand(0.25, 0.7); m.missTo = rand(-1, 1) * mix(0.34, 0.025, Math.sqrt(s)) * (c.vx * c.vx + c.vy * c.vy > 4000 ? 1 : 0.7); }
  m.miss += (m.missTo - m.miss) * 0.18;
  let want = c.aim, far = 140, tz = null;
  if (foe) {
    const t = ball && s > 0.3 ? foeD / ball.v * Math.min(1, s * 1.3) : 0, x = foe.x + (foe.vx || 0) * t, y = foe.y + (foe.vy || 0) * t;
    const lean = c.plain || s < 0.35 || !t ? 0 : tactics.lean(c, foe) * Math.min(16, t * 45) / Math.max(60, foeD);   // いつもよける方へ、少し先回り
    want = Math.atan2(y - c.y, x - c.x) + m.miss + lean; far = foeD; tz = foe.z + 14;
  } else if (aim?.here && aim.look && !(plan?.watch?.d < 300)) want = Math.atan2(aim.look.y - c.y, aim.look.x - c.x) + Math.sin(time * 1.3 + c.i) * 0.12;   // 通り道を見はる
  else if (aim?.here) want = c.aim + 0.03 * m.side;            // 高い所から、ぐるっと見わたす
  else if (plan?.watch && plan.watch.d < 480 && (SOLO || back)) want = Math.atan2(plan.watch.y - c.y, plan.watch.x - c.x) + m.miss;   // 見えなくても、いそうな方を見はる
  else if (still) want = c.aim + Math.sin(time * 1.7 + c.i) * 0.08;                                  // きょろきょろする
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
  if (!still && !stairs && (dx || dy) && blocked(c.x + dx * 26, c.y + dy * 26, c.z, 13)) { if (Math.random() < 0.06) c.jump = true; if (c.onFloor && !c.jump) [dx, dy] = m.side > 0 ? [-dy, dx] : [dy, -dx]; }
  if (m.n % 24 === 0) {                               // 動きたいのに進めていなければ、道をかえる
    if (!still && !ride && !c.air && Math.hypot(c.x - m.sx, c.y - m.sy) < 14 && (dx || dy)) { if (aim) tactics.end(c, m, true); m.side *= -1; c.jump = true; if (!bring && !foe) c.think = 0; }
    m.sx = c.x; m.sy = c.y;
  }
  // うつかどうか
  const lined = Math.abs(turnTo(c.aim, want)) < (near ? 0.5 : 0.3), reach = near ? range + 15 : range + 25;
  if ((m.burst -= DT) < -mix(1.1, 6, s)) m.burst = mix(0.55, 0.12, s);                                   // ときどき手がとまる。へたなほど長い
  let held = m.burst <= 0 && !still && !swim;
  if (foe) held = held && m.react <= 0 && lined && foeD < reach && !(m.hide > 0 && foeD > range * 0.6);
  else if (plan && SOLO) held = held && !back && !c.resting && lined && plan.watch.d < reach && plan.seen > 0;
  else held = held && !c.resting && (!on || !!m.spot?.open || a.kind === 1);
  if (foe && foeD >= reach && !swim && !on) held = m.burst <= 0 && !c.resting;                                          // 遠ければ、近づく道を塗る
  if (back && !on && c.tea > 12) held = true;                                                             // 足もとを塗って、にげ道を作る
  c.dive = swim && c.roll <= 0;
  if (held || (foe && foeD < range && m.react <= 0 && !back && !(m.hide > 0))) c.dive = c.dive && back;
  const moving = move(c, dx, dy);
  if (c.roll > 0) return rolling(c);
  if (a.slash && foe && lined && foeD < a.slash.reach && m.react <= 0) toss(c, 0);   // 銃剣：近い敵は切る
  if (c.kit === 3 ? c.tea > 56 : !back && c.tea > 70 && m.react <= 0) if (!foe || lined) cpuSub(c, foe, foeD, { fire: mix(0.5, 1.1, s) * f.sub });
  if (a.kind === 2) held = held && c.charge < (foe ? mix(0.6, 0.95, clamp(foeD / range, 0, 1)) : 0.9);   // たまったら撃つ
  if (a.kind === 1 && foe && c.cool <= 0 && foeD < 100) c.held = false;
  weapon(c, held, moving);
}
function cpuSub(c, foe, foeD, lv) {
  if (armOf(c).nosub) return;
  const k = c.kit, now = (n) => Math.random() < DT * n * lv.fire, near = (d) => toss(c, solve(d, -18, Stage.lobOf(k)));
  if (k === 3) { if (c.hp < fullHp(c) * 0.7 && now(0.8)) near(30); }
  else if (k === 7) { if (foe && foeD > 70 && now(0.4)) near(45); }
  else if (k === 11) { if (!foe && now(0.06)) near(60); }
  else if (k === 12) { if (foe && foeD < 260 && !(c.bubble > 0) && now(0.5)) near(30); }
  else if (k === 9) { if (c.fizz <= 0 && now(0.15)) near(70); }
  else if (k === 5) { if (!foe && now(0.1)) near(rand(250, 800)); }
  else if (k === 2 || k === 4 || k === 6) { if (now(foe ? 0.3 : 0.08)) near(foe ? Math.min(foeD, 180) : 90); }
  else if (foe && foeD > 90 && foeD < 230 && now(k ? 1 : 0.12)) toss(c, solve(foeD, foe.z - c.z - 18, LOB));
}

// 大福カーに乗っているCPU：見つけた敵をねらって撃つ
function gunner(c) {
  const m = c.mind; if (!m || c.bare) return; const s = clamp(levelOf(c).skill + c.knack, 0, 1), a = armOf(c); if (++m.n % 4 === 0) look(c, m, Stage.FOLKS[c.folk], s, a.range);
  const foe = m.foe && m.foe.dead <= 0 && m.foe.hp > 0 && m.foe !== c.ride ? m.foe : null; if (!foe) { weapon(c, false, false); return; }
  const d = Math.hypot(foe.x - c.x, foe.y - c.y), off = turnTo(c.aim, Math.atan2(foe.y - c.y, foe.x - c.x)), turn = mix(4, 12, s) * DT; c.aim = turnTo(0, c.aim + clamp(off * 0.4, -turn, turn)); if (a.ball) c.pitch = solve(d, foe.z - c.z - 4, a.ball);
  weapon(c, Math.abs(off) < 0.2 && d < a.range + 60 && (a.kind !== 2 || c.charge < 0.7), false);
}
function human(c, input) {
  c.tilt = input.tilt;
  c.aim = input.aim; c.pitch = input.pitch; c.jump = input.jump;
  c.dive = input.dive && c.roll <= 0;
  if (input.sp) special(c);
  if (input.take) { const no = input.take; input.take = false; solo.swap(c, no); }
  if (input.hand) { solo.pick(c, input.hand - 1); input.hand = 0; }
  if (input.sub) { input.sub = false; toss(c, input.lob); }
  const moving = move(c, input.dx, input.dy);
  if (c.roll > 0) return rolling(c);
  weapon(c, input.shoot, moving);
}

// 覚醒が切れるまでの残り秒数。切れない間は 0
const calmLeft = (c) => c.awake && !tower.on ? Math.max(0.01, AWAKE_TIME - c.calm) : 0;
function update() {
  if (SOLO && !solo.on) return;                                // サバイバルの、待っている間はお休み
  if (intro > 0) {                                             // 登場とカウントダウンの間は、時間も止めておく
    intro -= DT;
    for (const p of clients.values()) if (p.slot >= 0) { slots[p.slot].aim = p.input.aim; p.input.sub = false; }
    return;
  }
  time -= DT;
  if (tower.on) { if (!tower.tick()) return; tower.bangs(); }
  else if (SOLO) { const over = solo.tick(); for (const [team, q] of solo.notes()) tellMates(team, q); if (over || time <= 0) return finish(); }
  else { if (time <= 0 || (dango.on && dango.tick(DT)) || (koshi.on && koshi.tick(DT))) return finish(); updateEvent(); }
  for (const c of slots) {
    if (c.dead > 0) { if (SOLO) { const q = state === "play" && c.player && clients.get(c.player); solo.ghost(c, q ? q.input : null); if (q) q.input.sub = q.input.take = q.input.sp = false; continue; } c.dead -= DT; if (c.dead <= 0) { respawn(c); if (!tower.on) c.back = BACK.time; } continue; }
    // 出てきてから、こうげきするか台をおりるまでは守られている。おりたあとも少しの間だけ
    if (c.fresh) { const p = c.player && clients.get(c.player); if (!c.air && c.safe > 0 && Stage.atHome(c.team, c.x, c.y) && !(p && (p.input.shoot || p.input.sub || p.input.sp))) c.safe = BACK.safe; else c.fresh = false; }
    if (!c.fresh) c.back = Math.max(0, c.back - DT);
    c.fill = Math.min(SP_NEED * 0.2, Math.max(0, c.fill) + SP_NEED / SP_WAIT * c.b.sp * (SOLO ? c.b.spfill || 0 : 1) * DT);
    c.zoom -= DT; c.bubble -= DT; c.start -= DT; c.popped -= DT; if (c.sets.rate) { const on = c.player ? !!clients.get(c.player)?.input.shoot : false; c.heat = clamp((c.heat || 0) + (on && !c.dive ? DT / 2.5 : -DT), 0, 1); }
    c.cool -= DT * awake(c, "rate") * c.b.rate * (1 + 0.2 * (c.heat || 0)); c.throwAt -= DT; if (c.lunge) lunge(c); c.safe -= DT; c.parry -= DT; c.ran -= DT; c.lit -= DT; c.soft -= DT;
    const p = state === "play" && c.player && clients.get(c.player);
    if (c.sky) { solo.fly(c, p ? p.input : null); if (p) p.input.sub = p.input.take = p.input.sp = false; continue; }   // 飛行船に乗っているか、空から落ちている
    if (c.knock) {                                               // ダウン中：ゆっくりはうだけ
      c.dive = c.jump = false; const m = solo.mates(c).filter(solo.up).sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0], q = p ? p.input : null, d = m && Math.hypot(m.x - c.x, m.y - c.y); if (q) { c.aim = q.aim; c.pitch = q.pitch; q.sub = q.take = q.sp = false; q.hand = 0; }
      const l = q ? Math.max(1, Math.hypot(q.dx, q.dy)) : 1; q ? move(c, q.dx / l * 0.3, q.dy / l * 0.3) : d > 40 ? move(c, (m.x - c.x) / d * 0.3, (m.y - c.y) / d * 0.3) : move(c, 0, 0); continue;
    }
    if (c.haul) {                                                // 構造物に乗っている：撃てる（大砲と流砂の中ではうてない）
      const q = p ? p.input : null, gun = solo.haul(c, q); if (q) { q.jump = q.sub = q.take = q.sp = false; if (q.hand) { solo.pick(c, q.hand - 1); q.hand = 0; } if (gun && c.haul) weapon(c, q.shoot, false); } else if (gun && c.haul) gunner(c);
      continue;
    }
    if (c.ride) {                                                // 大福カーに乗っている：運転しない人は、撃てる
      const q = p ? p.input : null, gun = solo.sit(c, q); if (q) { q.sub = q.take = q.sp = false; if (q.hand) { solo.pick(c, q.hand - 1); q.hand = 0; } if (gun) weapon(c, q.shoot, false); } else if (gun) gunner(c);
      continue;
    }
    const ox = c.x, oy = c.y; p ? human(c, p.input) : cpu(c);
    const gone = Math.hypot(c.x - ox, c.y - oy); if (!c.air && gone < 40) add(c, "walk", gone); if (c.dive && under(c) === c.team) add(c, "dive", DT); add(c, "on", DT);
    if (c.awake && !tower.on && (c.calm += DT) >= AWAKE_TIME) { c.awake = false; c.streak = 0; c.calm = 0; c.hp = Math.min(c.hp, fullHp(c)); fx.push(["calm", slots.indexOf(c)]); }
    const f = under(c), soak = c.dive && f === c.team; if (soak) c.soaked = tick; else if (tick - (c.soaked || -99) === 1) c.popped = 1;
    if (c.sets.paint && c.onFloor && !c.dive && gone > 1 && tick % 4 === 0) tread(c, c.x, c.y, 17) || paint(c.x, c.y, 17, c.team, c, true);
    if (soak && c.sets.heal) for (const o of slots) if (o !== c && o.team === c.team && o.dead <= 0 && !o.knock && Math.hypot(o.x - c.x, o.y - c.y) < 150) o.hp = Math.max(o.hp, Math.min(fullHp(o), o.hp + 14 * DT));
    c.tea = eventIs("rain") ? 100 : Math.min(100, c.tea + DT * (soak ? 55 * (c.sets.tea ? 1.6 : 1) : 6 * (SOLO ? c.b.refill || 0.35 : 1)));
    if (c.out) {} else if (f && f !== c.team && c.safe <= 0 && c.roll <= 0) c.hp = c.sets.hp ? c.hp : Math.max(Math.min(c.hp, 25), c.hp - DT * 12);
    else c.hp = Math.min(fullHp(c), c.hp + DT * (soak || eventIs("rain") ? 50 : 15) * c.b.heal * (SOLO ? (c.b.regen || 0) + (kindOf(c.team) === 4 ? SELF : 0) : 1) * (c.back > 0 ? BACK.heal : 1));
  }
  if (SOLO && tick % 30 === 0) turfing(); updateTurrets(); surfing(); updateGear(); dripping();
  falls = falls.filter((m) => {
    m.t -= DT;
    if (m.t > 0) return true;
    explode({ blast: 90, team: m.team, power: m.power, who: m.who }, m.x, m.y);
    return false;
  });
  const born = [];                                             // このとき新しく生まれた弾
  shots = shots.filter((s) => {
    s.t -= DT; const drop = s.hold > 0 ? Math.max(0, DT - s.hold) : DT; s.hold -= DT; s.vz -= s.g * drop;   // はじめは、まっすぐ飛ぶ
    if (s.wave) return flood(s);
    if (s.home) chase(s);
    if (s.back !== undefined) return boomerang(s);
    const px = s.x, py = s.y, pz = s.z;
    s.x += s.vx * DT; s.y += s.vy * DT; s.z += s.vz * DT + s.g * drop * (DT - drop / 2);   // コマの間の落ち方も正しく足して、ねらった所に落とす
    if (s.sub !== 5) { const p = parrier(s.team, (px + s.x) / 2, (py + s.y) / 2, (pz + s.z) / 2, s.vx, s.vy) || parrier(s.team, s.x, s.y, s.z, s.vx, s.vy); if (p) { fling(s, p); return true; } }
    const mx = (px + s.x) / 2, my = (py + s.y) / 2, mz = (pz + s.z) / 2;   // 速い弾がうすい壁や人をすりぬけないように、とちゅうも調べる
    if (s.sub === 5) { for (const q of [0.25, 0.5, 0.75]) { const u = px + (s.x - px) * q, v = py + (s.y - py) * q, w = pz + (s.z - pz) * q; if (!Stage.beyond(u, v) && (blocked(u, v, w) || (s.vz < 0 && Stage.onFloor(u, v) && w <= ground(u, v)))) { s.x = u; s.y = v; s.z = w; break; } } }   // とびうつり玉は特に速いので、もっと細かく
    else if (!Stage.beyond(mx, my) && blocked(mx, my, mz)) { s.x = mx; s.y = my; s.z = mz; }
    const hit = (o, r) => hits(o, s.x, s.y, s.z, r) || hits(o, mx, my, mz, r);
    if (s.z < -500) return false;                              // 床のない所では、ずっと下まで落ちて見えなくなる
    const floor = ground(s.x, s.y), side = Stage.current.plats.length > 0 && s.z < floor - 10 && Stage.step(s.x, s.y) - Stage.step(px, py) > 24;   // side＝段の横に当たった
    const hitWall = side || (!Stage.beyond(s.x, s.y) && blocked(s.x, s.y, s.z) && !(pz >= floor - 4 && homeTop(s.x, s.y)));   // 台の上へ落ちてきた弾は、床に当たったことにする
    const land = hitWall || (s.z <= floor && s.z > floor - 60 && Stage.onFloor(s.x, s.y));
    const shield = gear.length ? wallBetween(s.team, px, py, pz, s.x, s.y, s.z) : null;
    if (shield) { crack(shield, s.sub !== undefined ? 0 : s.blast ? 110 * (s.power || 1) : s.dmg, s.team, s.who); if (s.sub !== undefined) { s.x = px; s.y = py; s.vx = s.vy = 0; } else { if (s.blast) explode(s, px, py); return false; } }
    if (s.sub !== undefined) return flySub(s, px, py, pz, land, hitWall);
    const roof = hitWall && s.team && (s.paint || s.blast) ? Stage.roofAt(s.x, s.y) : null;
    if (land && s.team && s.paint && !s.blast) { const wide = Math.max(17, s.paint * 1.1); if (roof !== null && pz >= roof - 2) douse(s.x, s.y, roof + 3, wide * (s.by?.b.paint || 1), s.team); else if (hitWall) paintWall(px, py, Math.max((pz + s.z) / 2, 4), wide, s.team, s.by); else douse(s.x, s.y, floor + 5, wide, s.team); }   // 屋根の上・横や下・床のすぐそばの物
    const lx = hitWall ? px : s.x, ly = hitWall ? py : s.y;
    if (!land && s.trail && Stage.onFloor(s.x, s.y)) trail(s, px, py, pz);
    const target = all().find((c) => c.team !== s.team && c.dead <= 0 && c.safe <= 0 && hit(c, (c.roll > 0 ? 28 : 13) + s.size));
    const machine = turrets.find((t) => t.team !== s.team && hit(t, 14 + s.size)) || gear.find((o) => frail(o, s.team) && hit(o, 11 + s.size));
    // 味方はすりぬけて、1つの弾で1人1回だけ回復する
    if (s.dmg && s.who) for (const c of slots)
      if (c.team === s.team && c !== s.who && !s.healed?.includes(c) && hit(c, 13 + s.size)) { (s.healed ||= []).push(c); mend(c, s.dmg * MEND * (s.who?.b?.care || 1), s.who); }
    if (s.blast) {
      if (!land && !target && !machine) return true;
      explode(s, lx, ly);
      if (s.rain) for (let i = 0, { n, wide, blast, power } = s.rain; i < n; i++) {   // ほしふらし：落ちた所へ、空から星が順番に落ちてくる
        const t = i * 2.4, r = i ? wide * Math.sqrt(i / (n - 1)) : 0;
        born.push({ ...s, id: shotId++, x: lx + Math.cos(t) * r, y: ly + Math.sin(t) * r, z: Math.max(s.z, floor) + 260 + i * 80, vx: 0, vy: 0, vz: -560, g: 0, hold: 0, blast, power, rain: null, size: 13, healed: null });
      }
      for (let i = 0; i < s.split; i++) {                      // ぶんれつもち砲：小さなもちが四方へ飛んで、もう一度爆発する
        const t = (i + 0.5) / s.split * Math.PI * 2;
        born.push({ ...s, id: shotId++, x: lx, y: ly, z: Math.max(s.z, floor) + 6, vx: Math.cos(t) * 162, vy: Math.sin(t) * 162, vz: 324, blast: 32, dab: 24, power: 0.35, split: 0, hold: 0, size: 10, healed: null });
      }
      return false;
    }
    if (s.burst && (land || target || machine || (s.vz < 0 && s.z - floor < 75 && Stage.onFloor(s.x, s.y)))) {   // はなびづつ：ねらった所の少し上ではじける
      for (let i = 0; i < s.burst; i++) {
        const t = i / s.burst * Math.PI * 2, far = i % 2 ? 320 : 160;
        born.push({ ...s, id: shotId++, x: lx + Math.cos(t) * 30, y: ly + Math.sin(t) * 30, z: Math.max(s.z, floor) + 14, vx: Math.cos(t) * far, vy: Math.sin(t) * far, vz: 122, dmg: s.dmg * 0.5, paint: 25, trail: 9, burst: 0, splash: false, hold: 0, size: 6, healed: null });
      }
      fx.push(["splash", lx | 0, ly | 0, 40, s.team]); s.burst = 0;   // しんは、そのままねらった所へ落ちる
    }
    if (target) { damage(target, s.dmg, s.team, s.who); paint(s.x, s.y, 14, s.team, s.by); return false; }
    if (machine) { (machine.kit === undefined ? hurtTurret : hurtGear)(machine, s.dmg, s.team, s.who); return false; }
    if (!land) return true;
    if (!(SOLO && Stage.parted(lx, ly, s.z + 8, ground(lx, ly)))) paint(lx, ly, s.paint, s.team, s.by);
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
    if (o.team === s.team || o.dead > 0 || o.safe > 0 || melted(o)) continue;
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
  if (!home) { const p = parrier(s.team, s.x, s.y, s.z, s.vx, s.vy); if (p) { s.back = 0; s.struck = null; rang(p, s.x, s.y, s.z); return true; } }   // せんべいは、はじかれて持ち主へもどる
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
  for (const o of gear) if (frail(o, s.team) && once(o)) hurtGear(o, s.dmg, s.team, w);
  return true;
}

// 人のいる組だけの、なわばり。[組, 割合％, Lv, つぎのLvまで]
const turfView = () => [...new Set(slots.filter((c) => c.player).map((c) => c.team))].filter((t) => turfNow[t]).map((t) => [t, +turfNow[t][0].toFixed(3), turfNow[t][1], +turfNow[t][2].toFixed(2)]);
function snapshot() {
  return {
    type: "s", n: tick, state, time, result, intro: +Math.max(0, intro).toFixed(2), best: state === "result" && result ? best : null, ...(state === "result" && result && stars ? { stars } : {}),
    event: event && [event.kind, Math.ceil(event.t), Math.round(event.y || 0), event.done ? 1 : 0],
    chars: slots.map((c) => {
      const p = c.player && clients.get(c.player);
      return [Math.round(c.x), Math.round(c.y), +c.aim.toFixed(2), c.ghost ? 0 : Math.ceil(c.dead),
        melted(c) ? (c.climb ? 2 + c.climb.way : 1) : c.dive && !(c.hop > 0 || (!c.onFloor && Math.abs(c.vz) > 90)) && !c.air && !c.bare && !c.knock && !c.ghost && !c.sky && !c.ride && c.roll <= 0 ? -1 : 0, c.safe > 0 ? 1 : 0, Math.round(c.tea), p ? p.name : "",
        c.bare ? -1 : c.weapon, +c.charge.toFixed(2), armOf(c).kind === 1 && c.held ? 1 : 0, Math.round(c.hp),
        +(c.gauge / SP_NEED).toFixed(2), c.roll > 0 ? dashing(c) ? 2 : 1 : 0, Math.round(c.z), +c.pitch.toFixed(2),
        c.streak, p && p.ready ? 1 + p.mode : 0, Math.round(fullHp(c)), c.kit, Math.round(c.tea * tank(c)), Math.ceil(calmLeft(c)), Math.ceil(c.back), Math.round(100 * tank(c)), c.folk + 100 * (c.cast || 0) + 10000 * (c.shine || 0), (c.tosses || 0) * 10 + (c.acts || 0), ...(SOLO ? [Math.round(solo.armor(c)), c.sky || 0, c.knock ? 1 : c.ghost ? 2 : 0, c.knock ? Math.ceil(c.knock.t) : c.ghost ? Math.ceil(c.ghost.t) : 0, c.knock ? +c.knock.help.toFixed(2) : 0, solo.on ? solo.seatNo(c) : 0] : [])];
    }),
    shots: shots.map((s) => [s.id, Math.round(s.x), Math.round(s.y), Math.round(s.z), s.size, s.team, ...(s.back !== undefined ? [1] : s.skin && s.trail ? [0, 0, s.skin] : s.trail ? [] : s.sub !== undefined ? [0, 1, s.sub] : s.skin ? [0, 1, s.skin] : [0, 1])]).concat(tower.on ? tower.orbs() : []),
    turrets: turrets.map((t) => [Math.round(t.x), Math.round(t.y), +t.aim.toFixed(2), Math.round(t.z), +Math.max(0, t.hp / MACHINE).toFixed(2), ...(SOLO ? [t.team] : [])]),
    gear: gear.map((o) => [o.kit, Math.round(o.x), Math.round(o.y), Math.round(o.z), o.team, +o.t.toFixed(1), ...(o.kit === 7 || o.kit === 10 ? [+o.aim.toFixed(2)] : []), ...(o.kit === 7 ? [+(o.hp / SUBS[7].hp).toFixed(2)] : o.hp > 0 && o.hp < SUBS[o.kit].hp ? [...(o.kit === 10 ? [] : [0]), +(o.hp / SUBS[o.kit].hp).toFixed(2)] : [])]),
    ...(solo.on ? { solo: { ...solo.view(), turf: turfView() } } : {}), tower: tower.view(), dango: dango.view(), koshi: koshi.view(),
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
  const news = solo.on && solo.news(); if (news) broadcast({ type: "loot", ...news });
  if (ops.length || vops.length) { broadcast({ type: "paint", ops, ...(vops.length ? { blots: vops } : {}) }); ops = []; vops = []; }
  if (fx.length) { broadcast({ type: "fx", events: fx }); fx = []; }
  broadcast(snapshot());
}

// want のチーム(1か2)の空き枠に入る。おまかせ(0)なら人数が少ない方。空きがなければもう一方、それもなければ観戦
// 1試合は2チーム。だれかが新しい種類をえらんだら、まだだれもえらんでいない方の種類を入れかえる。2つとも決まっていたら 0（人数の少ない方へ）
const wished = (s, but) => [...clients.values()].some((p) => p !== but && p.slot >= 0 && slots[p.slot].team === s && p.wish === Stage.sides[s - 1]);
function setSide(s, kind) { Stage.sides[s - 1] = kind; }
function sideFor(client, kind) {
  client.wish = [1, 2, 3, 4].includes(kind) ? kind : 0; if (!client.wish) return 0;
  const had = Stage.sides.indexOf(kind) + 1; if (had || SOLO || state === "play" || tower.on) return SOLO ? 0 : had;
  const now = client.slot >= 0 ? slots[client.slot].team : 0, free = [1, 2].filter((s) => !wished(s, client)), s = free.includes(now) ? now : free[0]; if (!s) return 0;
  setSide(s, kind); for (const p of clients.values()) if (p !== client && p.joined) hello(p); return s;
}
// 試合の前に、だれもえらんでいない側の種類を、くじで決める
function drawSides() {
  if (SOLO || !room.hosted) return;
  for (const s of [1, 2].sort(() => Math.random() - 0.5)) if (!wished(s)) { const list = [1, 2, 3, 4].filter((k) => k !== Stage.sides[2 - s]); setSide(s, list[Math.random() * list.length | 0]); }
  for (const p of clients.values()) p.send(JSON.stringify({ type: "sides", sides: Stage.sides }));
}
function takeSlot(id, want) {
  const humans = (t) => slots.filter((c) => c.team === t && c.player).length;
  if (tower.on) {                                              // 塔の途中から入る：仲間の空き枠だけ
    const seat = slots.find((c) => c.team === tower.side && !c.player);
    if (!seat) return -1;
    seat.player = id; seat.gauge = 0; tower.enter(seat);
    return slots.indexOf(seat);
  }
  if (SOLO) {                                                  // サバイバル：空いている所のどれか。試合中なら、生きているCPUと代わる
    let free = slots.filter((c) => !c.player && (!solo.on || (c.dead <= 0 && !c.knock))); if (room.duo) { const pals = (c) => groupOf(groupNo(slots.indexOf(c))), lone = free.filter((c) => pals(c).some((o) => o.player)), full = free.filter((c) => pals(c).length === room.duo); if (lone.length) free = lone.slice(0, 1); else if (full.length) free = full; }   // 2人組・3人組：空きのある組に入る
    const seat = free[Math.random() * free.length | 0]; if (!seat) return -1; seat.player = id; return slots.indexOf(seat);
  }
  const team = want === 1 || want === 2 ? want : humans(1) <= humans(2) ? 1 : 2;
  const slot = slots.find((c) => c.team === team && !c.player) || slots.find((c) => !c.player);
  if (!slot) return -1;
  slot.player = id;
  return slots.indexOf(slot);
}

const letters = (a) => new TextDecoder().decode(a.map((v) => v + 48));   // 升ごとのチームを、1文字ずつにする（0 は "0"、1 は "1"、10 は ":" …）
// 広い島は升が多いので、同じチームが続く分をまとめる：チームの文字、続く数の文字（256 から）、…
// サバイバル：塗られた面だけを [番号, 升] で送る
const runs = (a) => { let s = ""; for (let i = 0; i < a.length;) { let n = i + 1; while (n < a.length && a[n] === a[i] && n - i < 50000) n++; s += String.fromCharCode(a[i] + 48, n - i + 256); i = n; } return s; };
function hello(client) {
  client.send(JSON.stringify({ type: "hello", slot: client.slot, stage: Stage.index, mega: SOLO || MEGA, duo: SOLO ? solo.duo : 0, tower: tower.on ? tower.side : 0, sides: Stage.sides }));
  if (!SOLO || stained) client.send(JSON.stringify({ type: "grid", grid: SOLO ? owner.tiles.flatMap((t, i) => t ? [[i, runs(t)]] : []) : letters(owner), blots: [...blots.values()] }));
  const fell = SOLO && solo.all(); if (fell) client.send(JSON.stringify({ type: "loot", ...fell }));
}

// 組の番号と、その組の枠（あまった枠は、小さい組）
const groupNo = (n) => Math.floor(n / (room.duo || 1)), groupOf = (g) => slots.slice(g * room.duo, (g + 1) * room.duo);
// 対戦の設定と、立てた人（host）。立てた人がぬけたら、次に長くいる人が代わる
// hosted でない部屋（テスト用）では、全員がOKしたら始まる。設定は最後に押した人のもの
const room = { hosted: false, host: null, title: "", duo: 0, mode: 0, stage: -1, level: 1, changed: null };
function setRoom(m) {
  room.mode = SOLO ? 8 : MEGA ? ([4, 5, 6].includes(m.mode) ? m.mode : 4) : [1, 2, 3, 7].includes(m.mode) ? m.mode : 0;   // 4〜6＝メガバトルの ぬりあい・おだんごあつめ・コーンみこし。立てたあとは、ふつうの広さと行き来できない。7＝もちまもり
  room.stage = Number.isInteger(m.stage) && m.stage >= 0 && m.stage < Stage.battle ? m.stage : -1;
  room.level = Math.round(num(m.level ?? 1, 0, LEVELS.length - 1));
  const duo = !SOLO ? 0 : m.duo === true ? 2 : m.duo === 2 || m.duo === 3 ? m.duo : 0; if (duo !== room.duo) { room.duo = duo; if (duo) { const list = [...clients.values()].filter((p) => p.slot >= 0).sort((a, b) => a.slot - b.slot); for (const c of slots) c.player = null; list.forEach((p, n) => { p.slot = n; slots[n].player = p.id; }); } }   // 組の人数：0＝1人ずつ、2、3。変えたら、前から順に組む
}
const okay = () => [...clients.values()].every((p) => p.slot < 0 || p.ready || p.id === room.host);
// 部屋にいる人へ、だれがいて、だれが準備OKかを知らせる
function announce() {
  if (!room.hosted) return;
  const here = [...clients.values()].filter((p) => p.joined);
  if (!here.some((p) => p.id === room.host)) room.host = here[0]?.id ?? null;
  const people = here.map((p) => [p.name, p.slot, p.ready ? 1 : 0, p.id === room.host ? 1 : 0]);
  for (const p of here) p.send(JSON.stringify({ type: "room", title: room.title, duo: room.duo, mode: room.mode, stage: room.stage, level: room.level, host: p.id === room.host, ready: p.ready, ok: okay(), people }));
  room.changed?.();
}
const info = () => ({ title: room.title, mode: room.mode, stage: room.stage, level: room.level, play: state === "play", n: [...clients.values()].filter((p) => p.joined).length, max: room.mode === 1 || room.mode === 7 ? 4 : SIDE * 2, ...(SOLO ? { solo: SOLO, duo: room.duo } : {}) });
function startWhenReady() { if (!room.hosted && state !== "play" && okay()) begin(); }
function begin() {
  if (![...clients.values()].some((p) => p.slot >= 0)) return;
  level = room.level; drawSides();
  if (room.mode === 1 || room.mode === 7) climb(room.mode === 7);
  else { start(room.stage, false, ["", "", "dango", "koshi", "", "dango", "koshi"][room.mode] || ""); intro = SOLO ? 4.5 : INTRO; }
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
        client.slot = takeSlot(id, sideFor(client, m.team));
        if (client.slot >= 0) {
          const c = slots[client.slot];
          client.input.aim = c.aim;
          if (!solo.on) { c.weapon = chosen(client); c.kit = chosenSub(client); } c.charge = 0; c.did = deeds();
        }
        hello(client); announce();
      } else if (m.type === "team") {                              // 試合と試合の間は、チームを変えられる
        if (state === "play" || !client.joined || SOLO) return;
        const old = client.slot, want = sideFor(client, m.team);
        if (!want) return; if (old >= 0 && slots[old].team === want) { hello(client); announce(); return; }
        if (!slots.some((c) => c.team === want && !c.player)) return;   // 満員なら今のまま
        if (old >= 0) slots[old].player = null;
        client.slot = takeSlot(id, want);
        { slots[client.slot].weapon = chosen(client); slots[client.slot].kit = chosenSub(client); }
        hello(client); announce();
      } else if (m.type === "pair") {                              // 2人組・3人組：ほかの組へ移る。n＝組の番号（-1 は、だれもいない組）
        if (state === "play" || !SOLO || !room.duo || !client.joined || client.slot < 0) return;
        const many = Math.ceil(slots.length / room.duo), g = m.n === -1 ? Array.from({ length: many }, (_, k) => k).find((k) => groupOf(k).length === room.duo && !groupOf(k).some((c) => c.player)) : m.n; if (!Number.isInteger(g) || g < 0 || g >= many || g === groupNo(client.slot)) return;
        const to = groupOf(g).map((c) => slots.indexOf(c)).find((k) => !slots[k].player); if (to === undefined) return;
        slots[client.slot].player = null; client.slot = to; slots[to].player = id; slots[to].weapon = chosen(client); slots[to].kit = chosenSub(client); hello(client); announce();
      } else if (m.type === "gear") {                              // サバイバルのバッグ
        const c = slots[client.slot]; if (SOLO && c && client.joined && c.player === id && state === "play") { const note = solo.gear(c, m); if (note) tellMates(c.team, note); }
      } else if (m.type === "login") {
        login(client, id, m.key).catch((e) => { client.key = null; profiles.delete(m.key); console.error("login", e.message); });
      } else if (m.type === "buy" || m.type === "merge" || m.type === "equip") {   // ショップ
        const p = client.profile;
        if (!p) return;
        if (m.type === "buy" ? Up.buy(p, m.kind, m.n) : m.type === "merge" ? Up.merge(p, m.kind, m.lv, m.n) : Up.equip(p, m.list)) save(client);
        for (const c of clients.values()) if (c.profile === p) tell(c);
      } else if (m.type === "own") {                               // キャラ・成長・技カード・改造
        const p = client.profile;
        if (!p) return;
        if (Up.trade(p, m)) save(client);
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
          kit: Math.floor(num(m.kit, 0, SUBS.length - 1)), lob: num(m.lob, -1.4, 1.4), sub: !!m.sub || client.input.sub, take: m.take === true || Math.floor(num(m.take, 0, 1e9)) || client.input.take, hand: Math.floor(num(m.hand, 0, 9)) || client.input.hand || 0, tilt: num(m.tilt, -2, 2), seen: num(m.seen, 0, 1e12) };   // sub は、投げるまで覚えておく
        // 試合中の持ちかえは、次に出てくるときから
        if (state !== "play" && client.slot >= 0) { slots[client.slot].weapon = chosen(client); slots[client.slot].kit = chosenSub(client); }
      }
    },
    leave() {
      { const p = clients.get(id); if (p && p.slot >= 0 && p.profile) early(p); }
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
// メニューの後ろで見せる、CPUだけの試合。サバイバルは、みんなが島におりた所から見せる
function exhibit(goal = "") {
  room.level = level = 2; start(-1, false, goal); intro = 0; if (SOLO) for (let i = 0; i < 3600 && (i < 1200 || slots.some((c) => c.sky && c.dead <= 0)); i++) { tick++; update(); }
  fx = []; ops = []; vops = [];
}
module.exports = { connect, idle, info, host, exhibit, useStore: (s) => { store = s; } };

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
"./survive.js": function (module, require) {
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

},
"./brain.js": function (module, require) {
// CPUの考え方。「HPが減ったら逃げる」のような決まりではなく、行ける場所をいくつも思いうかべて、
// 少し先にそこにいたらどうなるかを予想し、点がいちばん高い動きをえらぶ。点のつけ方 W は、CPUどうしの試合をくり返して見つけた
const W = [1, 1, -0.9, -1.2, 2.2, 0.8, 0.15, -0.15, 0.5, 0.15, 0.4, 0.5, -1, -0.3, -0.1, 0.35];
// 0 当てられる 1 元気なときに当てられる 2 撃たれる 3 弱っているときに撃たれる 4 休んで回復 5 弱っているときにかくれる 6 自分の色 7 相手の色
// 8 行きたい所へ近づく 9 なかまのそば 10 はさみうち 11 きめた動きをつづける 12 とんでくる弾 13 数で負けている 14 遠い 15 横に動く
const MEMORY = 120, STEP = 6, DIRS = 12, FAR = [70, 165];     // おぼえている長さ・何コマごとに考えるか・向きの数・どこまで先を思いうかべるか

module.exports = ({ Stage, rand, clamp, blocked, ownerAt, armOf, fullHp, sight, shots, slots, marks, now }) => {
  const fit = (range, d) => d < range * 0.6 ? 1 : d < range ? 1 - 0.55 * (d / range - 0.6) / 0.4 : Math.max(0, 0.45 * (1 - (d - range) / 70)), reach = (o) => o.bare ? 0 : o.weapon === undefined ? 320 : armOf(o).range + 15;
  // 見た・撃たれた・なかまから聞いた敵を、場所といっしょにおぼえておく
  const note = (m, o, blur = 0) => { const q = { x: o.x + rand(-blur, blur), y: o.y + rand(-blur, blur), z: o.z, vx: blur ? 0 : o.vx || 0, vy: blur ? 0 : o.vy || 0, t: now(), blur }; (m.mem ||= new Map()).set(o, q); };
  function recall(c, m) {
    const list = [], t = now(); if (c.hurtBy && c.hurtBy !== c && t - c.hurtAt < 20 && c.hurtBy.team !== c.team && !(t - (m.mem?.get(c.hurtBy)?.t ?? -99) < 12)) note(m, c.hurtBy, 45);
    for (const o of slots) if (o !== c && o.team === c.team && !o.player && o.mind?.mem && Math.hypot(o.x - c.x, o.y - c.y) < 600) for (const [foe, q] of o.mind.mem) if (!q.blur && t - q.t < 10 && !(t - (m.mem?.get(foe)?.t ?? -99) < 30)) (m.mem ||= new Map()).set(foe, { ...q, blur: 1 });
    if (!m.mem) return list;
    for (const [o, q] of m.mem) {
      const age = t - q.t; if (age > MEMORY || o.dead > 0 || o.hp <= 0 || o.sky || o.team === c.team) { m.mem.delete(o); continue; }
      const lead = Math.min(age / 30 + 0.35, 1.1), x = q.x + q.vx * lead, y = q.y + q.vy * lead, d = Math.hypot(x - c.x, y - c.y); if (d < 650) list.push({ o, x, y, z: q.z, d, sure: 1 - age / MEMORY * 0.7, hp: clamp(o.hp / 100, 0.05, 1.5), range: reach(o) });
    }
    return list.sort((a, b) => a.d - b.d).slice(0, 3);
  }
  // goal＝行きたい向き [x, y]。返すのは { x, y, rest, still, watch } か null（敵のことを知らないとき）
  function think(c, m, s, bold, goal, must) {
    if (m.plan && now() - m.planAt < STEP) return m.plan; m.planAt = now(); const foes = recall(c, m); if (!foes.length || c.bare) return m.plan = null;
    const w = c.wits || W, hp = clamp(c.hp / fullHp(c), 0, 1), weak = 1 - hp, tea = clamp(c.tea / 100, 0, 1), need = Math.max(weak, 1 - tea * 1.6), mine = armOf(c).range, fear = 1.5 - bold, loud = (1 - s) * 0.3; if (!m.taste || now() > m.tasteAt) { m.taste = Array.from({ length: DIRS * FAR.length + 1 }, () => rand(-1, 1)); m.tasteAt = now() + 40; }   // 考えのかたより。へたなほど大きい
    const pals = slots.filter((o) => o !== c && o.team === c.team && !(o.dead > 0) && !o.knock && !o.sky && Math.hypot(o.x - c.x, o.y - c.y) < 420), many = Math.max(0, foes.length - 1 - pals.length), main = foes[0];
    const hot = []; for (const q of shots()) if (q.team !== c.team && Math.abs(q.x - c.x) < 260 && Math.abs(q.y - c.y) < 260 && (c.x - q.x) * q.vx + (c.y - q.y) * q.vy > 0) { const v = Math.hypot(q.vx, q.vy) || 1; hot.push([q.x, q.y, q.vx / v, q.vy / v]); if (hot.length > 5) break; }
    const danger = marks(); let best = null, top = -Infinity;
    for (let n = 0; n <= DIRS * FAR.length; n++) {
      const a = n * Math.PI * 2 / DIRS + (n > DIRS ? 0.26 : 0), far = n ? FAR[(n - 1) / DIRS | 0] : 0, x = c.x + Math.cos(a) * far, y = c.y + Math.sin(a) * far;
      if (n && (Stage.outside(x, y, 16) || !Stage.onFloor(x, y) || blocked(x, y, c.z, 14) || blocked((x + c.x) / 2, (y + c.y) / 2, c.z, 14) || (far > 100 && blocked(c.x + (x - c.x) * 0.25, c.y + (y - c.y) * 0.25, c.z, 14)))) continue;
      const here = { x, y, z: c.z }; let give = 0, take = 0, seen = 0, side = 0;
      for (const f of foes) { const d = Math.hypot(f.x - x, f.y - y); if (d > 560 || !sight(here, f)) continue; seen++; const g = fit(mine, d) * f.sure * (1.5 - f.hp * 0.5); if (g > give) give = g; take += fit(f.range, d) * f.sure / (1 + pals.length * 0.4); }
      if (n) { const u = (main.x - c.x) / (main.d || 1), v = (main.y - c.y) / (main.d || 1); side = Math.abs(-v * Math.cos(a) + u * Math.sin(a)) * (main.d < 330 ? 1 : 0); }
      const ink = ownerAt(x, y), own = ink === c.team, step = Math.min(far, 62), px = c.x + Math.cos(a) * step, py = c.y + Math.sin(a) * step; let shot = 0, near = 0, cross = 0;
      for (const [qx, qy, vx, vy] of hot) { const off = Math.abs((px - qx) * vy - (py - qy) * vx); if (off < 34) shot += 1 - off / 34; } for (const q of danger) if (Math.hypot(q.x - px, q.y - py) < q.r + 12) shot += 2.5;
      for (const p of pals) { const d = Math.hypot(p.x - x, p.y - y); if (d < 45) near -= 0.5; else if (d < 260) near += 1; const t = Math.atan2(p.y - main.y, p.x - main.x) - Math.atan2(y - main.y, x - main.x), q = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); if (q > 0.7 && q < 2.6) cross = 1; }
      const to = goal ? (Math.hypot(goal[0] - c.x, goal[1] - c.y) - Math.hypot(goal[0] - x, goal[1] - y)) / FAR[1] : 0, keep = m.plan ? 1 - Math.min(1, Math.hypot(m.plan.x - x, m.plan.y - y) / 130) : 0;
      const same = w[6] * own + w[7] * (!!ink && !own) + w[8] * to * (must ? 2.5 : 1) + w[9] * Math.min(2, near) + w[11] * keep + w[12] * shot + w[14] * far / FAR[1] + loud * m.taste[n];
      for (const rest of own || !seen ? [0, 1] : [0]) {          // rest＝撃たずに、もぐったりかくれたりして休む
        const hide = rest && own ? 0.4 : n ? 1 : 1.35, g = rest || tea < 0.08 ? 0 : give, t = take * hide;
        const v = same + w[0] * g + w[1] * g * hp + fear * (w[2] * t + w[3] * t * weak + w[13] * t * many) + (rest ? w[4] * need * (own ? 1 : 0.5) : w[10] * cross * g + w[15] * side * (seen ? 1 : 0)) + w[5] * weak * (seen ? 0 : 1);
        if (v > top) { top = v; best = { x, y, rest: !!rest, still: !n, watch: main, seen }; }
      }
    }
    return m.plan = best;
  }
  return { think, note, W };
};

},
"./tactics.js": function (module, require) {
// CPUの作戦。「いま何をしたいか」を1つ決めて、しばらく続ける。うまくいかなければ、しばらくその作戦はえらばない
//   chase 弱った敵を追う / join なかまの所へ助けに行く / high 高い所をとる / ambush 通り道で待ちぶせる / flank なかまが正面で撃つ間に、横へ回る / free 塗る・さがす（ふだんの動き）
// それと、相手のくせ：よく通る所・よけるときの向き・得意な距離。見たり撃たれたりした分だけをおぼえて、チームで教え合う。試合ごとに忘れる
const LOVE = {                                                 // 性格ごとの、すきな作戦
  "あばれんぼう": { chase: 0.75, join: 0.1 }, "ぬりぬり職人": { free: 0.55 }, "待ちぶせ名人": { ambush: 0.85, flank: 0.2 }, "遠くから一発": { high: 0.8, ambush: 0.1 }, "守りのかなめ": { high: 0.3, join: 0.45, ambush: 0.15 },
  "なかま思い": { join: 0.85, flank: 0.1 }, "のんびりや": { free: 0.5, high: 0.15 }, "エース": { chase: 0.35, high: 0.25, flank: 0.35 }, "うら取り": { flank: 0.75, ambush: 0.3 }, "おちょうしもの": { chase: 0.55, high: 0.3 },
};
const LAST = { chase: 6, join: 7, high: 15, ambush: 17, flank: 5, free: 3.5 }, WAIT = { high: [3.5, 7], ambush: [5, 9] };   // つづける秒数・着いてから待つ秒数
const CELL = 150, AGAIN = 8, SOUR = 22;                        // くせを数える升・同じ所に「また来た」と数えるまでの秒・失敗した作戦をえらばない秒

module.exports = ({ Stage, slots, rand, clamp, armOf, fullHp, now, ground, canGo, ownerAt, solo, painting }) => {
  const sec = () => now() / 30, known = new Map(), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), alive = (o) => !(o.dead > 0) && o.hp > 0 && !o.sky && !o.knock;
  const pals = (c, r) => slots.filter((o) => o !== c && o.team === c.team && alive(o) && dist(c, o) < r);
  // ---- 相手のくせ
  const file = (team, foe) => { let t = known.get(team); if (!t) known.set(team, t = new Map()); let q = t.get(foe); if (!q) t.set(foe, q = { cells: new Map(), side: 0, n: 0, far: 0, hits: 0 }); return q; };
  function watch(c, foe) {                                     // 見えている間、少しずつおぼえる
    if (foe.thing || foe.foe || foe.core) return; const q = file(c.team, foe), key = Math.floor(foe.x / CELL) + "," + Math.floor(foe.y / CELL), t = sec(); let v = q.cells.get(key); if (!v) q.cells.set(key, v = { n: 0, at: -99, x: foe.x, y: foe.y });
    if (t - v.at > AGAIN) v.n++; v.at = t; v.x += (foe.x - v.x) * 0.1; v.y += (foe.y - v.y) * 0.1;
    const d = dist(c, foe); if (d > 30 && d < 380) { const k = (-(foe.y - c.y) * (foe.vx || 0) + (foe.x - c.x) * (foe.vy || 0)) / d; if (Math.abs(k) > 50) { q.n++; q.side += (Math.sign(k) - q.side) * 0.04; } }
  }
  function hit(c, by) { if (!by || by === c || by.thing || by.foe || by.team === c.team || by.x === undefined) return; const q = file(c.team, by), d = dist(c, by); q.hits++; q.far += (d - q.far) * (q.hits < 5 ? 1 / q.hits : 0.15); }
  const habit = (c, foe) => known.get(c.team)?.get(foe);
  // いつもよける方へ、少しだけ先回りしてねらう（−1〜1）
  const lean = (c, foe) => { const q = habit(c, foe); return q && q.n > 45 && Math.abs(q.side) > 0.3 && Math.hypot(foe.vx || 0, foe.vy || 0) < 60 ? q.side * 0.6 : 0; };
  // 相手の得意な距離を知っていれば、そこを外して戦う。知らなければ best のまま
  function gap(c, foe, best) { const q = habit(c, foe), range = armOf(c).range; if (!q || q.hits < 4) return best; return range > q.far + 60 && best < q.far + 30 ? Math.min(best * 1.2, range * 0.85) : best; }   // 長くとどくなら、相手がとどきにくい所まで少し下がる
  function spotOf(c) {                                         // 敵が何度も通る所
    let best = null, top = 0; for (const [foe, q] of known.get(c.team) || []) if (alive(foe)) for (const v of q.cells.values()) { const d = dist(c, v); if (v.n < (solo() ? 2 : 3) || d > 900 || d < 60) continue; const k = Math.min(v.n, 6) - d / 400; if (k > top) { top = k; best = { x: v.x, y: v.y, n: v.n, foe }; } } return best;
  }
  // ---- 作戦をえらぶ
  const open = (x, y) => !Stage.outside(x, y, 20) && Stage.onFloor(x, y) && !Stage.inWall(x, y, 18) && !Stage.inPond(x, y) && !Stage.atHome(1, x, y, 20) && !Stage.atHome(2, x, y, 20);
  const around = (c, o, a, b, like, tries = 10) => { let best = null, top = -Infinity; for (let k = 0; k < tries; k++) { const t = rand(0, 6.283), r = rand(a, b), x = o.x + Math.cos(t) * r, y = o.y + Math.sin(t) * r; if (!open(x, y)) continue; const v = like(x, y); if (v > top) { top = v; best = { x, y }; } } return best; };
  function options(c, m, f, foe) {
    const list = [], hp = c.hp / fullHp(c), love = LOVE[f.kind] || {}, kind = armOf(c).kind, t = sec(), add = (k, v, o) => { if (v > 0) list.push({ k, v: v + (love[k] || 0) - ((m.sour?.[k] || 0) > t ? 0.6 : 0) + rand(0, 0.25), ...o }); };
    add("free", 0.3, {});
    let prey = null; for (const [o, q] of m.mem || []) if (!o.thing && alive(o) && o.hp < 65 && now() - q.t < 110 && dist(c, q) < 600 && (!prey || o.hp < prey.o.hp)) prey = { o, x: q.x, y: q.y };
    if (prey && hp > 0.35) add("chase", 0.4 + (65 - prey.o.hp) / 100, { x: prey.x, y: prey.y, foe: prey.o });
    if (foe && !foe.thing) { const pal = pals(c, 800).find((o) => (o.mind?.foe === foe && o.mind.aim?.k !== "flank") || (o.player && dist(o, foe) < 380)); const eyed = foe.player ? c.hurtBy === foe && now() - c.hurtAt < 60 : foe.mind?.foe === c; if (pal && !eyed && hp > 0.6) { const a = Math.atan2(foe.y - pal.y, foe.x - pal.x), d = dist(c, foe); if (d > 80 && d < 520) for (const s of [m.side, -m.side]) { const b = a + s * 1.9, r = Math.min(armOf(c).range * 0.6, 150), x = foe.x + Math.cos(b) * r, y = foe.y + Math.sin(b) * r; if (open(x, y)) { add("flank", 0.5, { x, y, foe, pal }); break; } } } return list; }
    const help = pals(c, solo() ? 1800 : 1100).filter((o) => o.player || o.mind?.foe).map((o) => [o, (o.hp / fullHp(o) < 0.5 ? 0.3 : 0) + (o.mind?.foe ? 0.2 : 0) + (o.player ? 0.1 : 0) - dist(c, o) / 2500]).sort((a, b) => b[1] - a[1])[0];
    if (help && hp > 0.45 && dist(c, help[0]) > 170) add("join", 0.35 + help[1], { pal: help[0], x: help[0].x + rand(-60, 60), y: help[0].y + rand(-60, 60) });
    if (c.onFloor && kind !== 1) { const z = c.z, q = around(c, c, 120, 620, (x, y) => ground(x, y) - Math.hypot(x - c.x, y - c.y) / 12); if (q && ground(q.x, q.y) > z + 38) add("high", 0.2 + (kind === 2 ? 0.3 : kind === 3 ? 0.15 : 0), { ...q, wait: true }); }
    const way = spotOf(c); if (way || love.ambush) { const o = way || (m.last ? m.last : null); if (o) { const r = Math.min(armOf(c).range * 0.75, 170), q = around(c, o, r * 0.55, r, (x, y) => (ownerAt(x, y) === c.team ? 1 : 0) - Math.hypot(x - c.x, y - c.y) / 900 + (Stage.inWall(x, y, 60) ? 0.5 : 0)); const calm = painting() && pals(c, 1e5).some((p) => p.mind?.aim?.k === "ambush" || p.mind?.aim?.k === "high"); if (q && !(painting() && !way) && !calm) add("ambush", (way ? 0.3 + Math.min(way.n, 6) * 0.06 : 0.1), { ...q, wait: true, look: { x: o.x, y: o.y }, learned: !!way }); } }
    return list;
  }
  const end = (c, m, bad) => { const a = m.aim; if (!a) return; if (bad) (m.sour ||= {})[a.k] = sec() + SOUR; m.aim = null; };
  // いまの作戦。{ k, x, y, here＝着いて待っている, fresh＝いま決めたところ } か null（ふだんの動き）
  function plan(c, m, f, s, foe) {
    const t = sec(); let a = m.aim;
    if (a) {
      a.fresh = false; if (a.k === "free" && foe) return m.aim = null; if (c.hp < a.hp - 55) return end(c, m, true), null; if (t > a.until) return end(c, m, false), null;
      if (a.k === "chase") { const q = m.mem?.get(a.foe); if (!alive(a.foe) || !q) return end(c, m, false), null; if (foe === a.foe && Math.hypot(q.x - a.x, q.y - a.y) > 90) { a.x = q.x; a.y = q.y; a.fresh = true; } }
      if (a.k === "join") { if (!alive(a.pal) || dist(c, a.pal) < 130) return end(c, m, false), null; if (Math.hypot(a.pal.x - a.x, a.pal.y - a.y) > 220) { a.x = a.pal.x; a.y = a.pal.y; a.fresh = true; } }
      if (a.k === "flank" && ((c.hurtBy === a.foe && now() - c.hurtAt < 8) || !alive(a.foe) || foe !== a.foe || dist(c, a) < 45)) return end(c, m, false), null;
      if (foe && a.k !== "flank" && a.k !== "chase") { if (a.k !== "join") end(c, m, false); return m.aim; }   // 敵が来たら、待つのをやめて戦う
      if (a.wait && !a.here && dist(c, a) < 36) { a.here = true; a.until = t + rand(...WAIT[a.k]) * (painting() ? 0.55 : 1); }
    } else if (!(m.aimT > t)) {
      m.aimT = t + (foe ? rand(0.2, 0.45) : rand(0.4, 0.9)); const list = options(c, m, f, foe), best = list.reduce((p, q) => q.v > p.v ? q : p); if (foe && best.k === "free") return null;
      if (best.x !== undefined && !canGo(c, best.x, best.y)) { (m.sour ||= {})[best.k] = t + 4; return null; }
      a = m.aim = { ...best, hp: c.hp, at: t, until: t + LAST[best.k] * rand(0.85, 1.2), fresh: true }; if (module.exports.log) module.exports.log(c, a);
    }
    return a && a.k !== "free" ? a : null;
  }
  return { plan, end, watch, hit, lean, gap, habit, reset: () => known.clear() };
};

},
"./surprise.js": function (module, require) {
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

},
"./works.js": function (module, require) {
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

},
"./upgrades.js": function (module, require) {
// 強化とポイント。買う・合体・つけるの計算と、強化の効き目
const { ARMS, SUBS, today, questsOf, CAST, FORM_LV, levelFor, CARDS, HOLD, FUSE, CARD_TOP, deckOf, cardLv, cardWorth, cardCost, TRIO, MODS, MOD_PRICE } = require("./docs/stage.js");
const QUEST = { one: 150, all: 150 };            // 今日のお題：1つできたとき、3つそろったときのポイント
const NEED = 10, SLOTS = 5, PRICE = 100;          // NEED 個で1つ上へ、つけられる数、Lv1 の値段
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

// ---- キャラ・成長・技カード・改造。前からいる人のデータには、どれもない
const hasCast = (p, id) => !!CAST[id] && (!CAST[id].price || !!p?.cast?.includes(id));
const castFor = (p, kind) => { const id = p?.face?.[kind]; return CAST[id]?.kind === kind && hasCast(p, id) ? id : kind - 1; };   // はじめの4人は、番号＝種類−1
const levelOf = (p, id) => levelFor(p?.grow?.[id] || 0);
const formOf = (p, id) => levelOf(p, id) >= FORM_LV ? p.form?.[id] || 0 : 0;
const cardsOf = (p) => (p?.hold || []).filter((id) => p.cards?.includes(id)).slice(0, HOLD);
const modOf = (p, arm) => p?.tools?.includes(arm) ? MODS[p.mods?.[arm]]?.[2] || {} : {};
const trio = (p, kind) => !!p && p.equip.filter((e) => e && e[0] === kind).length >= TRIO;
const shine = (p) => { const n = p ? p.equip.reduce((a, e) => a + (e ? e[1] : 0), 0) : 0; return n >= 11 ? 3 : n >= 8 ? 2 : n >= 5 ? 1 : 0; };   // つけた強化のLvの合計で、体が光る
function raise(p, id, n) { const from = levelOf(p, id), g = p.grow ||= {}; g[id] = (g[id] || 0) + n; return { id, from, to: levelOf(p, id) }; }
const pay = (p, price, box, id) => { if (p.points < price) return false; p.points -= price; (p[box] ||= []).push(id); return true; };
// 買う・えらぶ。変わったら true
const OWN = {
  cast: (p, m) => whole(m.id, 0, CAST.length - 1) && !hasCast(p, m.id) && pay(p, CAST[m.id].price, "cast", m.id) && OWN.face(p, m),
  face: (p, m) => whole(m.id, 0, CAST.length - 1) && hasCast(p, m.id) && !!((p.face ||= {})[CAST[m.id].kind] = m.id, 1),
  form: (p, m) => whole(m.id, 0, CAST.length - 1) && whole(m.n, 0, 2) && levelOf(p, m.id) >= FORM_LV && !!((p.form ||= {})[m.id] = m.n, 1),
  card: (p, m) => {                                            // 同じ技も、いちばん上のLvになる分まで買える
    const n = m.n ?? 1; if (!whole(m.id, 0, CARDS.length - 1) || !whole(n, 1, FUSE) || cardWorth(p, m.id) + n > FUSE ** (CARD_TOP - 1) || p.points < cardCost(p, m.id, n)) return false;
    const had = !!p.cards?.includes(m.id), d = [...deckOf(p, m.id)]; p.points -= cardCost(p, m.id, n); d[0] += n; (p.deck ||= {})[m.id] = d;
    if (!had) { (p.cards ||= []).push(m.id); if (cardsOf(p).length < HOLD) p.hold = [...cardsOf(p), m.id]; } return true;
  },
  fuse: (p, m) => {                                            // 同じ技カードの合体
    if (!whole(m.id, 0, CARDS.length - 1) || !whole(m.lv, 1, CARD_TOP - 1) || deckOf(p, m.id)[m.lv - 1] < FUSE) return false;
    const d = [...deckOf(p, m.id)]; d[m.lv - 1] -= FUSE; d[m.lv]++; (p.deck ||= {})[m.id] = d; return true;
  },
  hold: (p, m) => { if (!Array.isArray(m.list) || m.list.length > HOLD || new Set(m.list).size !== m.list.length || !m.list.every((id) => whole(id, 0, CARDS.length - 1) && p.cards?.includes(id))) return false; p.hold = [...m.list]; return true; },
  tool: (p, m) => whole(m.id, 0, ARMS.length - 1) && canUse(p, m.id) && !p.tools?.includes(m.id) && pay(p, MOD_PRICE, "tools", m.id),
  mod: (p, m) => whole(m.id, 0, ARMS.length - 1) && whole(m.n, 0, MODS.length - 1) && !!p.tools?.includes(m.id) && !!((p.mods ||= {})[m.id] = m.n, 1),
};
const trade = (p, m) => own(OWN, m.what) && !!OWN[m.what](p, m);

// 変わったら true
function buy(p, kind, n) {
  if (!own(KINDS, kind) || !whole(n, 1, 1000) || p.points < PRICE * n) return false;
  p.points -= PRICE * n;
  (p.items[kind] ||= [0])[0] += n;
  return true;
}
function merge(p, kind, lv, n = 1) {                          // n＝何回分まとめて合体するか
  if (!own(KINDS, kind) || !own(p.items, kind) || !whole(n, 1, 1e5) || !whole(lv, 1, p.items[kind].length) || count(p, kind, lv) < NEED * n) return false;
  p.items[kind][lv - 1] -= NEED * n;
  p.items[kind][lv] = (p.items[kind][lv] || 0) + n;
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
const have = (list, box) => (p, id) => !!list[id] && !list[id].legend && (!list[id].price || !!p?.[box]?.includes(id));
const buyFrom = (list, box) => (p, id) => {
  if (!whole(id, 0, list.length - 1) || !list[id].price || have(list, box)(p, id) || p.points < list[id].price) return false;
  p.points -= list[id].price;
  (p[box] ||= []).push(id);
  return true;
};
const canUse = have(ARMS, "arms"), buyArm = buyFrom(ARMS, "arms"), canSub = have(SUBS, "subs"), buySub = buyFrom(SUBS, "subs");
// 試合が終わったときに、お題と記録をつける。できたお題のポイントもたす。end＝{ win, solo（人数）, place, half（半分より上か）, paint（ぬりのポイント） }
function tally(p, did, end, day = today()) {
  const d = p.day?.d === day ? p.day : p.day = { d: day, n: {}, got: [] }, put = (k, n) => { if (n > 0) d.n[k] = Math.round((d.n[k] || 0) + n); };
  put("play", 1); put("ko", did.ko); put("paint", end.paint); put("win", end.win ? 1 : 0); put("half", end.half ? 1 : 0); put("box", did.box); put("gift", did.gift); put("drive", did.drive); put("lord", did.lord); put("saved", (did.help || 0) + (did.bell || 0)); d.n.chain = Math.max(d.n.chain || 0, did.chain || 0);
  const r = p.rec ||= { games: 0, wins: 0, ko: 0, most: 0, chain: 0, solo: 0, place: {} }; r.games++; r.wins += end.win ? 1 : 0; r.ko += did.ko; r.most = Math.max(r.most, did.ko); r.chain = Math.max(r.chain, did.chain || 0);
  if (end.solo) { r.solo++; r.place[end.solo] = Math.min(r.place[end.solo] || 99, end.place); }
  const done = []; let bonus = 0; questsOf(day).forEach(([k, need, text], i) => { if (!d.got.includes(i) && (d.n[k] || 0) >= need) { d.got.push(i); done.push(text); bonus += QUEST.one; if (d.got.length === 3) bonus += QUEST.all; } });
  p.points += bonus; return { done, bonus, left: 3 - d.got.length };
}
module.exports = { cardLv, trade, castFor, levelOf, formOf, cardsOf, modOf, trio, shine, raise, tally, QUEST, canUse, buyArm, canSub, buySub, blank, boosts, buy, merge, equip, KINDS, NEED, SLOTS, PRICE };

},
"./docs/stage.js": function (module, require) {
// ステージと弾道のデータ。サーバーと画面の両方がこのファイルを使う
// half に左半分を書くと、右半分は点対称で自動的に作られる（どちらのチームも同じ条件になる）
//   floor ステージの形。{c:[x,y,半径]} 円 / {r:[x,y,幅,奥行]} 四角 / {p:[[x,y],...]} 多角形（時計まわり）/ {road:[x1,y1,x2,y2,幅]} 道 を重ねる
//   holes [x, y, 半径] 床にあいた穴。床のない所には入れないが、弾は飛びこえる
//   walls [x, y, 幅, 奥行] とびのれる低い壁 / builds [x, y, 幅, 奥行, 高さ] のぼれない高い建物。向こうが見えない
//   zones [x, y, 幅, 奥行, 高さ, 坂の長さ] その場所の床を、まるごと高くする（ほかの地形はこの上にのる）
//   plats [x, y, 幅, 奥行, 高さ] / {c:[x, y, 半径, 高さ]} がけのある、はっきりした段。上は歩けて塗れる / ramps [x, y, 幅, 奥行, はじめの高さ, 終わりの高さ, のびる向き 0右 1下 2左 3上] まっすぐなスロープ
//   decks [x, y, 幅, 奥行, 高さ, 坂の長さ] 上が平らな高台。まわりは坂で、歩いてのぼれて塗れる / hills [x, y, 半径, 高さ] / ponds [x, y, 半径] / pads [x, y, 着地x, 着地y]
(function (root) {
// mega＝メガバトル用の、広さ3倍のステージ
// kind＝false ふつう / true メガバトル / 10・20・30・40 その人数のサバイバル
const build = (kind) => {
  // キャラの種類：1 もちたぴ / 2 こーん / 3 ほし / 4 ウーパー。1試合は2チームで、sides がそれぞれの種類（試合ごとに変わる）
  // サバイバルでは、1人（1組）ずつ順番。メニューの絵などでは、種類をそのまま負の数でわたす
  const sides = [1, 2], kindOf = (team) => team < 0 ? -team : solo ? (team - 1) % 4 + 1 : sides[team - 1] || 1;
  const CELLS = { 10: [64, 60], 20: [90, 82], 30: [110, 100], 40: [126, 116] }, PLOT = 832;
  const solo = kind > 1 ? kind : 0, mega = kind === true, [NX, NY] = CELLS[solo] || [];
  const W = solo ? NX * PLOT : mega ? 5408 : 3120, H = solo ? NY * PLOT : mega ? 3640 : 2080, WALL_H = 45, PAD = 34;
  // 下の表は、もとの広さ（2080×1352）で書いてある。対戦のステージは BIG 倍に広げ、塔の広間は大きさを変えずに真ん中へ置く
  const BIG = mega ? 2.6 : 1.5, OLD = [1040, 676];
  // 出てくる場所：敵が登れない高い台。[左, 上, 幅, 奥行]。trip＝台のトランポリンで飛んでいく先（もとの広さで [上, 中, 下]）
  const HOME = [60, H / 2 - 110, 240, 220], HIGH = 150, HIGH_LOW = 240, DOCK = 400;
  const list = [
    // コーン畑：背の高いコーンの列が道になる。真ん中の丘に大きな風車
    { name: "コーン畑", note: "背の高いコーンの間を進む。真ん中の風車を取り合う", look: "farm",
      sky: "#cfeaff", floor: "#d8c08f", dot: "#c4a974", wall: "#d9b04c", edge: "#8a6a3f", pond: "#5aa7d8",
      half: {
        floor: [{ r: [20, 90, 2040, 1172] }],
        trip: [[330, 330], [450, 676], [330, 1030]],
        walls: [[500, 430, 60, 44], [700, 700, 50, 50], [760, 860, 60, 44], [330, 860, 50, 60], [970, 440, 50, 50], [860, 1130, 60, 44]],
        builds: [[420, 180, 260, 44, 120, "corn"], [420, 290, 260, 44, 120, "corn"], [780, 150, 44, 200, 120, "corn"], [420, 1010, 44, 200, 120, "corn"], [530, 1010, 44, 200, 120, "corn"], [640, 1010, 44, 200, 120, "corn"], [600, 480, 44, 126, 120, "corn"], [560, 800, 44, 120, 120, "corn"], [860, 900, 44, 150, 120, "corn"],
          [900, 150, 160, 120, 150, "barn"], [1070, 160, 84, 84, 230, "silo"], [1005, 641, 70, 70, 260, "windmill"]],
        plats: [[720, 440, 180, 90, 80], { c: [1040, 676, 140, 60] }],
        ramps: [[720, 530, 76, 110, 80, 0, 1], [830, 636, 80, 80, 0, 60, 0]],
        hills: [], ponds: [[750, 1130, 55]], pads: [[540, 690, 820, 485]] } },
    // みなと：海にうかぶ大きな船を取り合う。コンテナの山とクレーン
    { name: "みなと", note: "まん中の大きな船を取り合う。コンテナの上からもねらえる", look: "port", sea: "#2f7fae",
      sky: "#bfe4ff", floor: "#c3c6c4", dot: "#aeb2b0", wall: "#d99a3d", edge: "#59636a", pond: "#2f7fae",
      half: {
        floor: [{ r: [20, 66, 760, 1220] }, { p: [[920, 200], [1040, 90], [1160, 200], [1160, 1152], [1040, 1262], [920, 1152]] }, { r: [770, 300, 160, 90] }, { r: [770, 631, 160, 90] }, { r: [770, 980, 160, 90] }],
        trip: [[330, 330], [400, 676], [310, 1080]],
        walls: [[300, 480, 50, 50], [560, 420, 46, 46], [330, 800, 50, 44], [720, 880, 44, 60], [700, 760, 46, 46], [620, 330, 46, 46]],
        builds: [[430, 170, 160, 64, 85, "container"], [470, 234, 160, 64, 170, "container"], [380, 900, 64, 160, 85, "container"], [444, 940, 64, 160, 170, "container"], [640, 500, 64, 130, 85, "container"], [580, 1100, 150, 64, 85, "container"], [610, 800, 64, 120, 170, "container"],
          [985, 400, 110, 110, 130, "cabin"], [700, 130, 30, 30, 330, "crane"], [700, 235, 30, 30, 330, "crane"]],
        plats: [[930, 230, 220, 892, 55], [500, 560, 70, 232, 85]],
        ramps: [[770, 300, 160, 90, 0, 55, 0], [770, 631, 160, 90, 0, 55, 0], [770, 980, 160, 90, 0, 55, 0], [500, 792, 70, 120, 85, 0, 1]],
        hills: [], ponds: [], pads: [[735, 560, 960, 560]] } },
    // 学校：教室と中庭と屋上。まん中に時計台
    { name: "コーン学校", note: "教室をぬけて中庭の時計台へ。屋上からもねらえる", look: "school",
      sky: "#d6efff", floor: "#e7dcc3", dot: "#d6c8aa", wall: "#c98f55", edge: "#7d6a55", pond: "#5aa7d8",
      half: {
        floor: [{ r: [20, 76, 2040, 1200] }],
        trip: [[390, 300], [420, 676], [390, 1050]],
        walls: [[560, 180, 40, 30], [640, 180, 40, 30], [720, 180, 40, 30], [560, 280, 40, 30], [640, 280, 40, 30], [720, 280, 40, 30], [560, 1010, 40, 30], [640, 1010, 40, 30], [560, 1100, 40, 30], [640, 1100, 40, 30], [330, 500, 36, 60], [860, 560, 50, 36]],
        builds: [[480, 120, 20, 110, 110, "room"], [480, 310, 20, 110, 110, "room"], [500, 400, 120, 20, 110, "room"], [700, 400, 140, 20, 110, "room"], [820, 120, 20, 90, 110, "room"], [820, 300, 20, 100, 110, "room"],
          [480, 930, 20, 100, 110, "room"], [480, 1120, 20, 110, 110, "room"], [500, 930, 130, 20, 110, "room"], [710, 930, 130, 20, 110, "room"], [820, 950, 20, 90, 110, "room"],
          [580, 540, 180, 40, 110, "locker"], [580, 780, 180, 40, 110, "locker"], [1000, 636, 80, 80, 270, "clock"]],
        plats: [[910, 100, 260, 230, 95], { c: [1040, 676, 130, 50] }],
        ramps: [[940, 330, 90, 140, 95, 0, 1], [1170, 150, 160, 90, 95, 0, 0], [830, 630, 90, 92, 0, 50, 0]],
        hills: [], ponds: [], pads: [[890, 480, 990, 180]] } },
    // スキー場：上と下に大きなゲレンデ。まん中はジャンプ台
    { name: "スキー場", note: "つるつるすべる。長いゲレンデの上を取ると強い", ice: true, look: "ski",
      sky: "#d9efff", floor: "#f3f8fb", dot: "#dce8ef", wall: "#dfeef6", edge: "#7fa3b8", pond: "#5aa7c9",
      half: {
        floor: [{ p: [[20, 480], [300, 66], [1780, 66], [2060, 480], [2060, 872], [1780, 1286], [300, 1286], [20, 872]] }],
        trip: [[420, 260], [440, 676], [470, 1040]],
        walls: [[640, 640, 40, 90], [860, 420, 90, 36], [820, 1010, 90, 36], [390, 850, 50, 44], [330, 480, 44, 50]],
        builds: [[420, 400, 150, 100, 130, "lodge"], [560, 850, 140, 100, 130, "lodge"], [760, 300, 26, 26, 250, "pylon"], [320, 240, 26, 26, 250, "pylon"],
          [650, 350, 36, 36, 210, "pine"], [770, 540, 36, 36, 210, "pine"], [540, 730, 36, 36, 210, "pine"], [760, 760, 36, 36, 210, "pine"], [840, 900, 36, 36, 210, "pine"], [380, 1000, 36, 36, 210, "pine"], [500, 1180, 36, 36, 210, "pine"]],
        plats: [[880, 90, 320, 150, 160], [980, 616, 120, 120, 60]],
        ramps: [[620, 90, 260, 150, 0, 160, 0], [1200, 90, 260, 150, 160, 0, 0], [850, 616, 130, 120, 0, 60, 0]],
        hills: [], ponds: [], pads: [[600, 560, 960, 170]] } },
    // 夏祭りの神社：鳥居をくぐって、石段の上のやぐらへ。上と下は屋台の道
    { name: "夏祭りの神社", note: "鳥居をくぐって、石段の上のやぐらを取り合う", look: "shrine",
      sky: "#262a57", floor: "#b9b1a6", dot: "#a39b90", wall: "#8f8a86", edge: "#3f3a4c", pond: "#4a78a8",
      half: {
        floor: [{ r: [20, 280, 2040, 792] }, { r: [320, 90, 1440, 1172] }],
        trip: [[430, 330], [440, 676], [440, 1020]],
        walls: [[400, 540, 50, 36], [700, 510, 36, 60], [690, 780, 50, 36], [890, 980, 70, 36], [900, 330, 36, 66], [400, 780, 36, 50]],
        builds: [[460, 150, 110, 60, 95, "stall"], [630, 150, 110, 60, 95, "stall"], [800, 150, 110, 60, 95, "stall"], [545, 340, 110, 60, 95, "stall"], [715, 340, 110, 60, 95, "stall"],
          [560, 584, 28, 28, 240, "torii"], [560, 740, 28, 28, 240, "torii"], [620, 1000, 180, 100, 150, "hall"], [990, 626, 100, 100, 230, "yagura"],
          [360, 170, 40, 40, 240, "tree"], [360, 1140, 40, 40, 240, "tree"], [930, 1130, 40, 40, 240, "tree"], [270, 960, 40, 40, 240, "tree"], [480, 1110, 40, 40, 240, "tree"]],
        plats: [[880, 546, 320, 260, 75], [550, 940, 320, 210, 55]],
        ramps: [[770, 616, 110, 120, 0, 75, 0], [980, 436, 120, 110, 0, 75, 1], [660, 840, 110, 100, 0, 55, 1]],
        hills: [], ponds: [], pads: [[420, 880, 920, 770]] } },
    // ショッピングモール：まん中はふきぬけ。エスカレーターで2階へ
    { name: "ショッピングモール", note: "まん中はふきぬけ。エスカレーターで2階へ上がれる", look: "mall",
      sky: "#5b6b8c", floor: "#efe6da", dot: "#ddd0bf", wall: "#c98f55", edge: "#8a7a6a", pond: "#5aa7d8",
      half: {
        floor: [{ r: [14, 66, 2052, 1220] }], holes: [[1040, 676, 150]],
        trip: [[430, 330], [430, 676], [430, 1030]],
        walls: [[430, 440, 60, 36], [430, 900, 60, 36], [780, 560, 40, 80], [560, 700, 50, 50], [680, 640, 50, 50], [330, 540, 40, 40], [620, 440, 60, 36]],
        builds: [[420, 100, 150, 70, 130, "shop"], [600, 100, 150, 70, 130, "shop"], [780, 100, 150, 70, 130, "shop"], [960, 100, 160, 70, 130, "shop"], [1150, 100, 150, 70, 130, "shop"], [1330, 100, 150, 70, 130, "shop"], [1510, 100, 150, 70, 130, "shop"],
          [540, 530, 90, 66, 105, "kiosk"], [660, 800, 90, 66, 105, "kiosk"], [14, 36, 2052, 30, 240, "wall"], [-16, 36, 30, 1280, 240, "wall"]],
        plats: [[720, 300, 640, 90, 95]], ramps: [[540, 300, 180, 90, 0, 95, 0], [1360, 300, 180, 90, 95, 0, 0]],
        hills: [], ponds: [], pads: [[860, 480, 1240, 860]], belts: [[540, 300, 180, 90, 70, 0], [1360, 300, 180, 90, -70, 0]] } },
    // もち工場：お米をむして、大きなうすでついて、ベルトで運ぶ。上の通路から工場を見下ろせる
    { name: "もち工場", note: "大きなうすの取り合い。上の通路から見下ろせる", look: "factory",
      sky: "#31414f", floor: "#c4cbd0", dot: "#aab4ba", wall: "#8d9aa3", edge: "#46565e", pond: "#ff9db8",
      half: {
        floor: [{ r: [14, 66, 2052, 1220] }],
        trip: [[475, 425], [360, 676], [470, 1010]],
        walls: [[300, 860, 56, 56], [356, 884, 44, 44], [800, 1010, 56, 56], [856, 1010, 44, 44], [905, 250, 90, 50], [250, 500, 60, 44], [780, 800, 50, 50]],
        builds: [[240, 270, 96, 96, 210, "tank"], [240, 380, 96, 96, 210, "tank"], [560, 930, 170, 96, 130, "cutter"], [640, 560, 60, 230, 120, "press"], [1000, 486, 80, 36, 400, "leg"],
          [14, 36, 2052, 30, 270, "wall"], [-16, 36, 30, 1280, 270, "wall"]],
        plats: [[430, 380, 90, 330, 95], [520, 380, 520, 90, 95], [470, 290, 90, 90, 95], [700, 290, 130, 90, 170], { c: [1040, 676, 150, 65] }],
        ramps: [[430, 710, 90, 150, 95, 0, 1], [560, 290, 140, 90, 95, 170, 0], [1040, 380, 150, 90, 95, 0, 0], [765, 640, 140, 72, 0, 65, 0]],
        hills: [], ponds: [], pads: [[620, 850, 640, 425]],
        belts: [[330, 110, 960, 84, 140, 0]] } },
    // 月の基地：発射台のロケットを取り合う
    { name: "月の基地", note: "重力が弱くて高くとべる。発射台のロケットを取り合う", low: true, look: "moon",
      sky: "#0f1430", floor: "#c9c6bd", dot: "#b3afa5", wall: "#8c86a8", edge: "#5b5674", pond: "#5b5674",
      half: {
        floor: [{ c: [1040, 676, 600] }, { c: [250, 676, 230] }, { c: [640, 330, 260] }, { c: [640, 1022, 260] }],
        holes: [[770, 500, 70], [640, 1000, 65]],
        trip: [[470, 330], [440, 676], [470, 980]],
        walls: [[740, 740, 70, 40], [860, 980, 70, 40], [960, 450, 70, 40], [480, 440, 40, 70], [760, 380, 60, 40]],
        builds: [[560, 210, 130, 130, 150, "dome"], [470, 800, 120, 120, 140, "dome"], [880, 250, 180, 80, 120, "module"], [740, 850, 80, 170, 120, "module"], [1000, 636, 80, 80, 420, "rocket"]],
        plats: [[560, 590, 100, 140, 85], { c: [1040, 676, 170, 70] }], ramps: [[560, 730, 100, 90, 85, 0, 1], [800, 630, 90, 92, 0, 70, 0]],
        hills: [], ponds: [], pads: [[640, 470, 940, 590]] } },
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
    // もちまもり：まん中の巨大な鏡もちを守る広場。4つの道から敵が来る
    { name: "かがみもち広場", tower: 130, sky: "#3b3a66", floor: "#efe6da", dot: "#d2c4b0", wall: "#b86a5a", edge: "#7a4038", pond: "#7a4038",
      half: { floor: [{ c: [1040, 676, 400] }, { road: [1040, 676, 440, 676, 190] }, { road: [1040, 676, 1040, 110, 190] }], walls: [[820, 812, 70, 40]], builds: [[1130, 390, 70, 60, 130]], decks: [[800, 470, 90, 80, 60, 65]], hills: [[1040, 676, 150, 14]], ponds: [], pads: [[760, 676, 930, 560]] } },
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
    const tall = mega ? 1.7 : 1;                               // メガは広いので、高さも少し足す
    h.walls.push(...(h.builds || []).map(([x, y, w, d, top, look = 1]) => [...rect([x, y, w, d]), Math.round(top * tall), look]));   // 6つ目は「建物」のしるしと、見た目の種類
    for (const name of ["decks", "zones"]) h[name] = (h[name] || []).map(([x, y, w, d, z, run]) => [...rect([x, y, w, d]), Math.round(z * (mega ? 1.4 : 1)), k(run)]);
    const up = (z) => Math.round(z * (mega ? 1.4 : 1));
    h.plats = (h.plats || []).map((q) => q.c ? { c: [X(q.c[0]), Y(q.c[1]), k(q.c[2]), up(q.c[3])] } : [...rect(q.slice(0, 4)), up(q[4])]);
    h.ramps = (h.ramps || []).map(([x, y, w, d, a, b, way]) => [...rect([x, y, w, d]), up(a), up(b), way]);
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
    for (const name of ["decks", "zones"]) s[name] = mirrored(s.half[name] || [], ([x, y, w, h, ...z]) => [W - x - w, H - y - h, w, h, ...z]);
    s.plats = [...mirrored(s.half.plats.filter((q) => !q.c), ([x, y, w, h, z]) => [W - x - w, H - y - h, w, h, z]), ...mirrored(s.half.plats.filter((q) => q.c).map((q) => q.c), ([x, y, r, z]) => [W - x, H - y, r, z]).map((c) => ({ c }))];
    s.ramps = mirrored(s.half.ramps, ([x, y, w, h, a, b, way]) => [W - x - w, H - y - h, w, h, a, b, (way + 2) % 4]);
    s.ponds = mirrored(s.half.ponds, ([x, y, r]) => [W - x, H - y, r]);
    s.belts = mirrored(s.half.belts || [], ([x, y, w, h, vx, vy]) => [W - x - w, H - y - h, w, h, -vx, -vy]);   // 動く床：四角と、運ぶ速さ
    s.pads = mirrored(s.half.pads, ([x, y, tx, ty]) => [W - x, H - y, W - tx, H - ty]);
  }

  // ---------- サバイバルの島 ----------
  // 624 四方の区画をならべて作る。区画ごとに、建物の組み合わせ（PLOTS）を1つえらぶ。くじ（種）が同じなら、サーバーと画面で同じ島になる
  // PLOTS の数字は、区画の中の場所（0〜494）。chests＝宝箱
  // サバイバルの島：海にかこまれた、自然の島。区画（PLOT 四方）ごとに、木・岩・丘・池・高台か、たまに小屋を置く
  // エリア：[名前, 草の色, もようの色, 置く数（木 モミの木 岩）, 割合（丘 高台 池）, 2つ目の名前, 花の色]
  const AREAS = [["もちもち草原", "#a5cb82", "#b3d592", [4, 0, 1], [0.24, 0.06, 0.08], "だんご草原", "#ffffff"], ["しらたま雪原", "#eef4f7", "#dce9ef", [0, 7, 2], [0.26, 0.08, 0.05], "かきごおり高原", "#bcd6e4"], ["コーンの野原", "#d8c978", "#cbbb68", [2, 0, 1], [0.2, 0.05, 0.07], "ポップコーンの丘", "#ff9f5a"], ["きなこ砂丘", "#e6d3a0", "#dbc68f", [1, 0, 4], [0.34, 0.07, 0.03], "はちみつ砂丘", "#8fb56a"], ["よもぎの森", "#86b56e", "#78a661", [12, 0, 1], [0.1, 0.05, 0.08], "まっちゃの森", "#f2e36b"], ["せんべい岩山", "#b9b7a3", "#aba994", [1, 2, 7], [0.3, 0.18, 0.02], "おこし岩山", "#d98f5f"], ["みつまめ湖", "#9fcb98", "#8fbf8c", [5, 0, 1], [0.06, 0.04, 0.42], "ラムネ湖", "#ff9fc0"]];
  // 地域の★（いい物の出やすさ 1〜3）。UPS_＝くじの上のせ、TALLS＝何階かある建物の割合。★2と★3には、目立つ場所（MARKS）が1つずつある
  const UPS_ = [0, 0, 0.06, 0.14], TALLS = [0, 0.05, 0.08, 0.12], MARKS = { castle: "もち城", works: "おもち工場", shrine: "コーン神社" }, SITES = { arena: "もち大闘技場", fort: "水上とりで", steps: "だんだん工場" };   // SITES＝区画4つ（2×2）を使う、ステージみたいに大きな場所。★1の地域の目印
  const HUTS = 0.1;                               // 小屋のある区画・何階かある建物のある区画の割合
  // 何階かある建物。A×B の大きさで、1つの階の高さは FLOOR。階段は左右に交互にあり、屋上まで行ける。[x, y] は左上のかど
  const A_ = 300, B_ = 270, FLOOR = 132, SLAB = 12, DOOR = 104;
  function houseBits(bits, x, y, floors, flip) {
    const fx = (a, w = 0) => x + (flip ? A_ - a - w : a), wall = (a, b, w, h, lo, top, look = "brick") => bits.walls.push([fx(a, w), y + b, w, h, top, look, lo]), top = floors * FLOOR;
    wall(0, 0, 14, B_, 0, top, "side"); wall(A_ - 14, 0, 14, B_, 0, top, "side");   // 左右のかべは、塗って屋上まで登れる
    for (const b of [0, B_ - 14]) for (let f = 0; f < floors; f++) {
      const z = f * FLOOR, parts = f ? [[14, 26], [120, 60], [260, 26]] : [[14, 91], [195, 91]], holes = f ? [[40, 80], [180, 80]] : [[105, 90]];
      for (const [a, w] of parts) wall(a, b, w, 14, z, z + FLOOR); for (const [a, w] of holes) { if (f) wall(a, b, w, 14, z, z + 40); wall(a, b, w, 14, z + DOOR, z + FLOOR); }   // 1階は出入り口、上の階は窓（とびこえられる）
    }
    bits.slabs = []; bits.flights = []; const slab = (a, b, w, h, z) => bits.slabs.push([fx(a, w), y + b, w, h, z]);
    for (let f = 1; f <= floors; f++) { const z = f * FLOOR, a = (f - 1) % 2 ? 226 : 14, out = f === floors ? 0 : 14; slab(a === 14 ? 74 : out, out, 226 - out, B_ - out * 2, z); slab(a === 14 ? out : 226, out, 74 - out, 40 - out, z); slab(a === 14 ? out : 226, 226, 74 - out, 44 - out, z); if (!out) slab(a === 14 ? 0 : 286, 40, 14, 186, z); bits.flights.push([fx(a, 60), y + 40, 60, 186, z - FLOOR, z]); }
    bits.house = { x, y, w: A_, h: B_, floors, flip };
    for (let f = 0; f <= floors; f++) bits.chests.push([x + 150, y + 105, f * FLOOR]);
  }
  // 目立つ場所。どれも1つの区画に収まる。[横, 縦, 幅, 奥行き, 高さ, 見た目]。宝箱は、建物の分と合わせて8こまで
  function landmark(bits, kind, ox, oy) {
    const walls = (list) => { for (const [x, y, w, h, top, look] of list) bits.walls.push([ox + x, oy + y, w, h, top, look]); }, chests = (list) => { for (const [x, y] of list) bits.chests.push([ox + x, oy + y]); };
    if (kind === "castle") {                                     // もち城：門が4つの城へきにかこまれた、4階だて
      houseBits(bits, ox + 266, oy + 266, 4, false); for (const [x, y] of [[84, 84], [658, 84], [84, 658], [658, 658]]) walls([[x, y, 90, 90, 250, "turret"]]);
      for (const y of [117, 691]) walls([[174, y, 162, 24, 96, "rampart"], [496, y, 162, 24, 96, "rampart"]]); for (const x of [117, 691]) walls([[x, 174, 24, 162, 96, "rampart"], [x, 496, 24, 162, 96, "rampart"]]);
      chests([[215, 215], [617, 215], [617, 617]]); bits.gusts.push([ox + 208, oy + 401, 4 * FLOOR + 190]);
    } else if (kind === "works") {                               // おもち工場：3階だてと、えんとつ・タンク・倉庫
      houseBits(bits, ox + 440, oy + 250, 3, true); walls([[120, 150, 230, 150, 120, "shed"], [120, 540, 230, 150, 120, "shed"], [130, 380, 84, 84, 330, "stack"], [250, 380, 84, 84, 290, "stack"], [480, 620, 100, 70, 62, "crates"], [640, 620, 70, 70, 88, "crates"]]);
      chests([[235, 340], [235, 740], [610, 590], [400, 190]]); bits.gusts.push([ox + 388, oy + 385, 3 * FLOOR + 190]);
    } else {                                                     // コーン神社：2階だてと、大きな鳥居・とうろう
      houseBits(bits, ox + 266, oy + 240, 2, false); walls([[250, 700, 34, 34, 210, "gatepost"], [548, 700, 34, 34, 210, "gatepost"], ...[[130, 130], [130, 340], [130, 550], [660, 130], [660, 340], [660, 550]].map(([x, y]) => [x, y, 42, 42, 92, "lantern"])]);
      chests([[200, 200], [632, 200], [200, 620], [632, 620]]); bits.gusts.push([ox + 626, oy + 375, 2 * FLOOR + 190]);
    }
  }
  // 大きな場所の、4分の1。u, v は外のかどから真ん中（832, 832）へ向かってはかり、qx, qy が 1 なら裏返す。となりの区画の段と、ぴったりつながる
  // plats [u, v, 幅, 奥行き, 高さ]、ramps [u, v, 幅, 奥行き, はじめの高さ, 終わりの高さ, 0＝u の向き 1＝v の向き]。坂は、高さの1.5倍より長くする（CPUも歩ける）
  const SITE = {
    arena: { plats: [[430, 430, 402, 402, 80], [692, 692, 140, 140, 150], [120, 120, 170, 170, 120], [560, 470, 70, 46, 122], [470, 560, 46, 70, 122], [330, 560, 54, 110, 44], [560, 330, 110, 54, 44]], ramps: [[300, 740, 130, 92, 0, 80, 0], [740, 300, 92, 130, 0, 80, 1], [580, 770, 112, 62, 80, 150, 0], [770, 580, 62, 112, 80, 150, 1], [290, 160, 190, 90, 120, 0, 0]], chests: [[205, 205], [480, 480], [725, 725], [360, 300]], gusts: [[250, 430, 260]] },
    fort: { plats: [[190, 760, 430, 72, 70], [760, 190, 72, 430, 70], [620, 620, 212, 212, 110], [470, 470, 100, 100, 170], [700, 640, 60, 40, 150]], ramps: [[70, 760, 120, 72, 0, 70, 0], [760, 70, 72, 120, 0, 70, 1], [550, 770, 70, 62, 70, 110, 0], [770, 550, 62, 70, 70, 110, 1]], ponds: [[290, 290, 165], [520, 250, 90], [250, 520, 90]], chests: [[530, 410], [725, 725], [420, 796], [150, 560]], gusts: [[430, 610, 330]] },
    steps: { plats: [[250, 250, 582, 582, 45], [430, 430, 402, 402, 90], [610, 610, 222, 222, 140], [290, 560, 60, 60, 92], [480, 700, 54, 54, 134], [700, 480, 54, 54, 134], [560, 290, 60, 60, 92]], ramps: [[170, 320, 80, 120, 0, 45, 0], [320, 170, 120, 80, 0, 45, 1], [480, 355, 120, 75, 45, 90, 1], [355, 480, 75, 120, 45, 90, 0], [530, 620, 80, 60, 90, 140, 0], [620, 530, 60, 80, 90, 140, 1]], chests: [[330, 330], [500, 620], [725, 725], [180, 180]], gusts: [[140, 600, 300]] },
  };
  function site(bits, kind, qx, qy, ox, oy) {
    const q = SITE[kind], at = (u, w, back) => back ? PLOT - u - w : u, put = ([u, v, w, h, ...rest]) => [ox + at(u, w, qx), oy + at(v, h, qy), w, h, ...rest];
    for (const o of q.plats) bits.plats.push(put(o)); for (const o of q.ramps) { const p = put(o); if (o[6] ? qy : qx) [p[4], p[5]] = [p[5], p[4]]; bits.ramps.push(p); }
    for (const [u, v, r] of q.ponds || []) bits.ponds.push([ox + at(u, 0, qx), oy + at(v, 0, qy), r]); for (const [u, v] of q.chests) bits.chests.push([ox + at(u, 0, qx), oy + at(v, 0, qy)]); for (const [u, v, up] of q.gusts) bits.gusts.push([ox + at(u, 0, qx), oy + at(v, 0, qy), up]);
  }
  // 建物の中の道（CPU 用）：入り口から、その階の宝箱まで
  const houseWay = ({ x, y, flip }, f) => { const at = (a, b) => [x + (flip ? A_ - a : a), y + b], list = [at(150, 300), at(150, 241)]; for (let i = 0; i < f; i++) { const s = i % 2 ? 256 : 44, in_ = i % 2 ? 200 : 100; list.push(at(s, 241), at(s, 27), at(in_, 27), at(150, i + 1 < f ? 241 : 105)); } if (!f) list.push(at(150, 105)); return list; };
  const houseExit = ({ x, y, flip, floors }, z) => { const at = (a, b, j) => [x + (flip ? A_ - a : a), y + b, j], f = Math.round(z / FLOOR); return f >= floors ? [at(150, 340)] : [at(150, 180), at(92, 212), at(92, 330, true)]; };
  // 海岸まで、あとどのくらいか（マイナスは海の中）。島は、まるを波うたせた形
  const brim = (c, a) => 0.86 + 0.06 * Math.sin(2 * a + c[0]) + 0.045 * Math.sin(3 * a + c[1]) + 0.028 * Math.sin(5 * a + c[2]) + 0.012 * Math.sin(11 * a + c[3]), SHORT = Math.min(W, H) / 2;
  const shoreOf = (c, x, y) => { const u = (x - W / 2) / (W / 2), v = (y - H / 2) / (H / 2); return (brim(c, Math.atan2(v, u)) - Math.hypot(u, v)) * SHORT; };
  const coastOf = (c, off = 0, n = 360) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, d = brim(c, a) - off / SHORT; return [W / 2 + Math.cos(a) * d * W / 2, H / 2 + Math.sin(a) * d * H / 2]; });
  // 使える構造物。地域ごとに2しゅるい。big＝区画を4つ（2×2）使う。動きは Stage.RIDES、しくみは works.js
  // 乗り物の道。at(構造物, 何番目, 時計) → [x, y, 足の高さ, 向き]。board＝今、乗り場にいるか。exit＝着いたか
  const CART = { half: 640, r: 210, speed: 430 }, lap = CART.half * 8 - 8 * CART.r + 2 * Math.PI * CART.r;
  const railAt = (g, s) => { const { half: h, r } = CART, a = h - r, arc = r * Math.PI / 2, side = 2 * a + arc; s = ((s % lap) + lap) % lap; const k = Math.floor(s / side), q = s - k * side, t = k * Math.PI / 2; let u, v, d; if (q < 2 * a) { u = -a + q; v = -h; d = 0; } else { d = (q - 2 * a) / r; u = a + Math.sin(d) * r; v = -a - Math.cos(d) * r; } const c = Math.cos(t), n = Math.sin(t); return [g.cx + u * c - v * n, g.cy + u * n + v * c, 12, t + d]; };
  const ease = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
  const RIDES = {
    lift: { n: 8, at(g, n, t) { const L = 620, s = (((t * 115 + n * L / 4) % (L * 2)) + L * 2) % (L * 2), up = s < L, k = up ? s / L : 2 - s / L, x = g.cx - 770 + k * 620; return [x, g.cy - 190 + (up ? -32 : 32), Math.max(0, Math.min(210, (x - g.cx + 672) / 440 * 210)) + 20, up ? 0 : Math.PI, up ? k : -1]; }, board(g, n, t) { const k = RIDES.lift.at(g, n, t)[4]; return k > 0.03 && k < 0.1; }, exit(g, n, t) { const k = RIDES.lift.at(g, n, t)[4]; return k > 0.955 || k < 0; } },
    mill: { n: 4, turn: 0.5, at(g, n, t) { const a = t * 0.5 + n * Math.PI / 2; return [g.cx + Math.sin(a) * 245, g.cy + 100, 262 - Math.cos(a) * 245, Math.PI / 2]; }, board(g, n, t) { const a = (t * 0.5 + n * Math.PI / 2) % (Math.PI * 2); return a < 0.12; }, exit(g, n, t) { const a = (t * 0.5 + n * Math.PI / 2) % (Math.PI * 2); return a > Math.PI * 0.97 && a < Math.PI * 1.5; } },
    cart: { n: 4, railAt, lap, at: (g, n, t) => railAt(g, t * CART.speed + n * lap / 4), board(g, n, t) { const [x, y] = RIDES.cart.at(g, n, t); return Math.abs(y - g.cy) < 24 && Math.abs(x - g.cx) > 400; } },
    ferry: { n: 2, at(g, n, t) { const p = (((t / 24 + n / 2) % 1) + 1) % 1, k = p < 0.14 ? 0 : p < 0.5 ? ease((p - 0.14) / 0.36) : p < 0.64 ? 1 : 1 - ease((p - 0.64) / 0.36), s = n ? 1 : -1; return [g.cx + s * (640 - k * 480), g.cy, 14, 0]; } },
    crane: { all: 20, at(g, n, d) { const [x0, y0, y1] = [g.cx, g.cy + 70, g.cy - 26]; if (d === null || d < 0) return [x0, y0, 8, 0]; const up = ease(d / 4.5) - ease((d - 15.5) / 4.5), over = ease((d - 4.5) / 2.5) - ease((d - 12.5) / 2.5); return [x0, y0 + (y1 - y0) * over, 8 + 224 * up, 0]; } },
  };
  const WORKS = { tower: "見はり塔", mill: "大風車", lift: "巨大ゲレンデ", ball: "雪玉ころがし", cannon: "ポップコーン大砲", maze: "巨大迷路", bath: "砂むし温泉", sink: "流砂の地下道", plant: "巨大工場", tree: "木の上の村", cart: "トロッコ鉱山", crane: "クレーン", ferry: "渡し船", gate: "水門" };
  const LAND_OF = [["tower", "mill"], ["lift", "ball"], ["cannon", "maze"], ["bath", "sink"], ["plant", "tree"], ["cart", "crane"], ["ferry", "gate"]], BIGS = ["lift", "cart", "ferry"], OFTEN = 0.011;   // OFTEN＝地域の区画のうち、1しゅるいの構造物がある割合（たまに見かける程度）
  const GATE = { fall: 3, all: 32 }, BATH_R = 128, SINK_R = 62;
  // 1つの区画の分。ox, oy は区画の左上。q は大きい物の4分の1（0〜3）
  function craft(bits, kind, q, ox, oy, dice, no) {
    const wall = (x, y, w, h, top, look, low) => bits.walls.push(low === undefined ? [ox + x, oy + y, w, h, top, look] : [ox + x, oy + y, w, h, top, look, low]), chest = (x, y, z, wet) => bits.chests.push(wet ? [ox + x, oy + y, undefined, no] : z === undefined ? [ox + x, oy + y] : [ox + x, oy + y, z]);
    if (kind === "tower") { wall(366, 366, 100, 100, 300, "lookout"); bits.gusts.push([ox + 290, oy + 416, 430]); chest(416, 416, 300); chest(560, 470); }
    else if (kind === "mill") { wall(341, 330, 150, 130, 300, "mill"); chest(416, 395, 300); chest(260, 330); }
    else if (kind === "ball") { bits.plats.push([ox + 300, oy + 240, 232, 232, 110]); bits.ramps.push([ox + 532, oy + 270, 180, 172, 110, 0, 0], [ox + 120, oy + 270, 180, 172, 0, 110, 0]); wall(640, 620, 90, 74, 52, "rock"); wall(110, 600, 84, 90, 56, "rock"); chest(416, 290, 110); }
    else if (kind === "cannon") { wall(386, 386, 60, 60, 34, "cannon"); wall(560, 300, 74, 60, 56, "crates"); wall(230, 500, 60, 74, 56, "crates"); chest(600, 430); }
    else if (kind === "maze") {
      const N = 7, S = 82, X0 = 129, T = 14, open = new Set(), been = new Set([24]), road = [24], key = (a, b) => Math.min(a, b) + "-" + Math.max(a, b); while (road.length) { const k = road.at(-1), i = k % N, j = k / N | 0, next = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !been.has(b * N + a)); if (!next.length) { road.pop(); continue; } const [a, b] = next[dice() * next.length | 0], n = b * N + a; open.add(key(k, n)); been.add(n); road.push(n); }
      bits.veils = []; const shut = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; if (i < N - 1 && !open.has(key(k, k + 1))) shut.push([i + 1, j, 1]); if (j < N - 1 && !open.has(key(k, k + N))) shut.push([i, j + 1, 0]); }
      for (let n = 0; n < 4 && shut.length; n++) { const near = shut.map((q, k) => [Math.hypot(q[0] - 3.5, q[1] - 3.5), k]).filter((q) => q[0] < 2.6), k = (near.length ? near[dice() * near.length | 0] : [0, 0])[1], [[i, j, up]] = shut.splice(k, 1), o = up ? [X0 + i * S - T / 2, X0 + j * S - T / 2, T, S + T] : [X0 + i * S - T / 2, X0 + j * S - T / 2, S + T, T]; bits.veils.push([ox + o[0], oy + o[1], o[2], o[3], 128, "hedge"]); }   // かくし通路：見た目はかべ。通りぬけられる
      const runs = []; for (const up of [0, 1]) for (let b = 0; b < N + 1; b++) { let from = -1; for (let a = 0; a <= N; a++) { const on = shut.some(([i, j, u]) => u === up && (up ? i === b && j === a : j === b && i === a)); if (on && from < 0) from = a; if (!on && from >= 0) { runs.push([from, a, b, up]); from = -1; } } }
      for (const [a, c, b, up] of runs) { const l = (c - a) * S + T, u = X0 + a * S - T / 2, v = X0 + b * S - T / 2; up ? wall(v, u, T, l, 128, "hedge") : wall(u, v, l, T, 128, "hedge"); }
      for (const v of [X0 - T / 2, X0 + N * S - T / 2]) { wall(X0 - T / 2, v, S * 3 + T, T, 128, "hedge"); wall(X0 + S * 4 - T / 2, v, S * 3 + T, T, 128, "hedge"); wall(v, X0 - T / 2, T, S * N + T, 128, "hedge"); }   // まわり。上と下に入り口
      chest(416, 400); chest(416, 436); chest(170, 170); chest(662, 662);
    }
    else if (kind === "bath") { bits.bath = [ox + 416, oy + 416, BATH_R]; for (const [x, y] of [[232, 232], [558, 232], [232, 558], [558, 558]]) wall(x, y, 42, 42, 92, "lantern"); chest(640, 416); }
    else if (kind === "sink") { bits.sink = [ox + 416, oy + 416, SINK_R]; for (const [x, y] of [[250, 300], [540, 510]]) wall(x, y, 60, 52, 44, "rock"); if (dice() < 0.6) chest(540, 330); }
    else if (kind === "plant") { wall(84, 120, 236, 592, 190, "factory"); wall(512, 120, 236, 592, 190, "factory"); wall(320, 200, 192, 432, 204, "roof", 190); wall(372, 380, 88, 56, 62, "machine"); wall(340, 90, 46, 46, 54, "crates"); chest(416, 250); chest(416, 580); chest(200, 416, 190); chest(630, 416, 190); bits.gusts.push([ox + 416, oy + 680, 350]); }
    else if (kind === "tree") {
      for (const [x, y] of [[200, 200], [520, 200], [200, 520], [520, 520]]) wall(x, y, 112, 112, 160, "trunk"); for (const o of [[312, 236, 208, 40], [312, 556, 208, 40], [236, 312, 40, 208], [556, 312, 40, 208]]) wall(...o, 160, "plank", 148);
      bits.gusts.push([ox + 416, oy + 416, 300]); chest(256, 220, 160); chest(576, 612, 160); chest(416, 120);
    }
    else if (kind === "crane") { wall(346, 190, 140, 130, 230, "container"); wall(560, 200, 56, 56, 430, "mast"); wall(200, 540, 110, 64, 66, "crates"); chest(390, 250, 230); chest(445, 250, 230); }
    else if (kind === "gate") { bits.ponds.push([ox + 416, oy + 416, 270, no]); wall(700, 384, 40, 64, 84, "sluice"); chest(330, 330, 0, 1); chest(505, 340, 0, 1); chest(416, 520, 0, 1); chest(416, 400, 0, 1); }
    else {                                                     // 4つの区画。u, v は外のかどから真ん中（832, 832）へ向かってはかる
      const qx = q & 1, qy = q >> 1, at = (u, w, back) => back ? PLOT - u - w : u, plat = (u, v, w, h, z) => bits.plats.push([ox + at(u, w, qx), oy + at(v, h, qy), w, h, z]), ramp = (u, v, w, h, a, b, way) => { const turn_ = way ? qy : qx; bits.ramps.push([ox + at(u, w, qx), oy + at(v, h, qy), w, h, turn_ ? b : a, turn_ ? a : b, way]); }, box = (u, v, z) => chest(at(u, 0, qx), at(v, 0, qy), z), block_ = (u, v, w, h, top, look) => wall(at(u, w, qx), at(v, h, qy), w, h, top, look);
      if (kind === "lift") { plat(600, 600, 232, 232, 210); ramp(160, 600, 440, 232, 0, 210, 0); ramp(600, 160, 232, 440, 0, 210, 1); box(700, 700, 210); block_(300, 300, 46, 46, 210, "pine"); block_(430, 210, 46, 46, 190, "pine"); block_(200, 440, 46, 46, 220, "pine"); }
      else if (kind === "cart") { plat(560, 560, 272, 272, 120); ramp(370, 660, 190, 172, 0, 120, 0); box(640, 640, 120); box(420, 420); block_(330, 480, 84, 70, 60, "rock"); block_(520, 330, 70, 84, 66, "rock"); if (q === 3) block_(80, 80, 70, 60, 50, "crates"); }
      else if (kind === "ferry") { bits.ponds.push([ox + (qx ? 0 : PLOT), oy + (qy ? 0 : PLOT), 600]); plat(742, 742, 90, 90, 30); box(790, 790, 30); block_(120, 120, 50, 50, 230, "tree"); box(200, 330); }
    }
  }
  function island(seed, name, sky, sea, nx, ny) {
    const first = seed, dice = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, of = (a, b) => Math.round(a + dice() * (b - a));
    const coast = [dice() * 7, dice() * 7, dice() * 7, dice() * 7];
    const st = { name, note: "", look: "island", sky, sea, coast, floor: "#a5cb82", dot: "#97b875", wall: "#c9a27a", edge: "#dcc993", pond: "#5aa7d8", homes: [], pieces: [{ p: coastOf(coast) }], holes: [], walls: [], hills: [], decks: [], zones: [], plats: { length: 1 }, ramps: [], ponds: [], belts: [], pads: [], made: [], count: nx * ny, areas: [] };
    const many = nx * ny > 2400 ? 14 : 7, order = Array.from({ length: many }, (_, n) => [dice(), n]).sort((a, b) => a[0] - b[0]).map((q) => q[1]), turn = dice() * 7;
    order.forEach((n, k) => { const inner = k < many / 3.4, m = inner ? Math.ceil(many / 3.4) : many - Math.ceil(many / 3.4), a = turn + (inner ? k : k - Math.ceil(many / 3.4)) / m * Math.PI * 2, d = (inner ? (m > 1 ? 0.3 : 0) : 0.64) * (0.9 + dice() * 0.2); st.areas.push({ i: nx / 2 + Math.cos(a) * d * nx / 2, j: ny / 2 + Math.sin(a) * d * ny / 2, no: n % 7, name: AREAS[n % 7][n < 7 ? 0 : 5] }); });
    const areaAt = (i, j) => { const a = i + 0.5 + Math.sin(j * 0.9 + coast[0]) * 0.9, b = j + 0.5 + Math.sin(i * 0.8 + coast[1]) * 0.9; let best = 0, top = Infinity; st.areas.forEach((q, n) => { const d = Math.hypot(q.i - a, q.j - b); if (d < top) { top = d; best = n; } }); return best; };
    const inside = (i, j) => shoreOf(coast, i * PLOT + PLOT / 2, j * PLOT + PLOT / 2);
    [...st.areas.keys()].sort((a, b) => st.areas[a].i * 7.13 % 1 - st.areas[b].i * 7.13 % 1).forEach((n, k) => { st.areas[n].star = k < many / 7 ? 3 : k < many * 3 / 7 ? 2 : 1; });
    st.marks = {}; st.areas.filter((q) => q.star > 1).sort((a, b) => b.star - a.star).forEach((q, n) => {   // 目立つ場所は、その地域の真ん中にいちばん近い、海から遠い区画
      let best = -1, top = Infinity; for (let j = Math.max(1, Math.floor(q.j) - 5); j < Math.min(ny - 1, q.j + 5); j++) for (let i = Math.max(1, Math.floor(q.i) - 5); i < Math.min(nx - 1, q.i + 5); i++) { const d = Math.hypot(i + 0.5 - q.i, j + 0.5 - q.j), k = j * nx + i; if (d < top && inside(i, j) > 1100 && !st.marks[k] && !(i === nx >> 1 && j === ny >> 1) && st.areas[areaAt(i, j)] === q) { top = d; best = k; } }
      if (best >= 0) { st.marks[best] = Object.keys(MARKS)[n % 3]; q.mark = { k: best, name: MARKS[st.marks[best]], x: best % nx * PLOT + PLOT / 2, y: (best / nx | 0) * PLOT + PLOT / 2 }; }
    });
    st.areas.filter((q) => q.star === 1).slice(0, 3).forEach((q, n) => {   // ★1の地域には、ステージみたいに大きな場所。4つの区画がぜんぶ空いている、海から遠い所
      let best = -1, top = Infinity; for (let j = 1; j < ny - 2; j++) for (let i = 1; i < nx - 2; i++) { const d = Math.hypot(i + 1 - q.i, j + 1 - q.j), four = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]; if (d < top && d < 5 && st.areas[areaAt(i, j)] === q && four.every(([a, b]) => inside(a, b) > 900 && !st.marks[b * nx + a] && !(a === nx >> 1 && b === ny >> 1))) { top = d; best = j * nx + i; } }
      if (best >= 0) { const kind = Object.keys(SITES)[(n + first) % 3], i = best % nx, j = best / nx | 0; for (let c = 0; c < 4; c++) st.marks[best + (c & 1) + (c >> 1) * nx] = kind + c; q.mark = { k: best, name: SITES[kind], x: (i + 1) * PLOT, y: (j + 1) * PLOT }; }
    });
    {                                                          // 使える構造物の場所
      let roll = first * 7919 + 13; const lot = () => { roll = (roll + 0x6D2B79F5) | 0; let t = Math.imul(roll ^ (roll >>> 15), 1 | roll); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const mine = st.areas.map(() => []), hub = (ny >> 1) * nx + (nx >> 1); st.works = []; for (let j = 1; j < ny - 2; j++) for (let i = 1; i < nx - 2; i++) if (inside(i, j) > 1000) mine[st.areas.indexOf(st.areas[areaAt(i, j)])].push([i, j]); const land_ = (i, j) => inside(i, j) > 800 && !st.marks[j * nx + i] && j * nx + i !== hub;
      st.areas.forEach((area, a) => { for (const kind of LAND_OF[area.no]) { const big = BIGS.includes(kind), most = Math.max(kind === "sink" ? 3 : 1, Math.round(mine[a].length * OFTEN * (big ? 0.7 : 1))), had = []; for (let n = 0, tries = 0; n < most && tries < 400 && mine[a].length; tries++) {
        const [i, j] = mine[a][lot() * mine[a].length | 0], spots = big ? [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]] : [[i, j]]; if (!spots.every(([u, v]) => land_(u, v)) || (tries < 250 && st.works.some((o) => Math.hypot(o.cx / PLOT - i - 0.5, o.cy / PLOT - j - 0.5) < (o.kind === kind ? 5 : 2.5)))) continue;
        const no = st.works.length; spots.forEach(([u, v], q) => { st.marks[v * nx + u] = "#" + no + ":" + q; }); st.works.push({ no, kind, name: WORKS[kind], area: a, cx: (i + (big ? 1 : 0.5)) * PLOT, cy: (j + (big ? 1 : 0.5)) * PLOT }); had.push(no); n++;
      } } });
    }
    st.make = (k) => {                                         // k 番目の区画。[左, 上, 種類, エリア, あるもの]
      const i = k % nx, j = k / nx | 0; seed = Math.imul(k + 1, 0x9E3779B1) ^ Math.imul(first + 77, 0x85EBCA6B);
      const ox = i * PLOT, oy = j * PLOT, land = shoreOf(coast, ox + PLOT / 2, oy + PLOT / 2), area = areaAt(i, j), [, , , [trees, pines, rocks], [hill, mesa, lake]] = AREAS[st.areas[area].no];
      const bits = { walls: [], plats: [], ramps: [], ponds: [], belts: [], chests: [], hills: [], gusts: [] }, used = [], star = st.areas[area].star, TALL = TALLS[star], mark = st.marks[k]; let kind = land < 0 ? "sea" : "shore";
      const clear = (x, y, a, b, gap) => x >= 62 && y >= 62 && x + a <= PLOT - 62 && y + b <= PLOT - 62 && !used.some(([c, d, e, f]) => x < c + e + gap && x + a > c - gap && y < d + f + gap && y + b > d - gap);
      const put = (a, b, gap, top, look) => { for (let k = 0; k < 8; k++) { const x = of(62, PLOT - 62 - a), y = of(62, PLOT - 62 - b); if (!clear(x, y, a, b, gap)) continue; used.push([x, y, a, b]); if (look) bits.walls.push([ox + x, oy + y, a, b, top, look]); return [x, y]; } return null; };
      const chest = (x, y) => bits.chests.push([ox + x, oy + y]);
      if (mark && mark[0] === "#") { const [no, q] = mark.slice(1).split(":").map(Number); bits.work = no; bits.part = q; kind = st.works[no].kind; craft(bits, kind, q, ox, oy, dice, no); }
      else if (mark && SITES[mark.slice(0, -1)]) { kind = mark.slice(0, -1); const c = +mark.at(-1); site(bits, kind, c & 1, c >> 1, ox, oy); }
      else if (mark) { kind = mark; landmark(bits, mark, ox, oy); }
      else if (land > 640) {
        const r = dice(), mid = i === nx >> 1 && j === ny >> 1; kind = "wild";
        if (r < HUTS && !mid) {                                 // 小屋。まわりに宝箱が3つ
          kind = "hut"; const red = AREAS[st.areas[area].no][0] === "コーンの野原" || dice() < 0.22, [a, b] = red ? [190, 170] : dice() < 0.5 ? [210, 150] : [150, 210], x = of(210, PLOT - 210 - a), y = of(210, PLOT - 210 - b); used.push([x - 70, y - 70, a + 140, b + 140]); bits.walls.push([ox + x, oy + y, a, b, red ? 150 : 130, red ? "barn" : "lodge"]);
          [[x + a / 2, y + b + 52], [x - 52, y + b * 0.4], [x + a + 52, y + b * 0.6]].forEach(([u, v]) => chest(Math.round(u), Math.round(v)));
          if (dice() < 0.6) bits.walls.push([ox + x + a + 14, oy + y - 62, 46, 46]);
        } else if (r < HUTS + TALL && !mid) {                    // 2〜4階だての建物
          kind = "house"; const x = of(190, PLOT - 190 - A_), y = of(190, PLOT - 190 - B_), q = dice(); used.push([x - 70, y - 70, A_ + 140, B_ + 140]); houseBits(bits, ox + x, oy + y, q < 0.45 ? 2 : q < 0.8 ? 3 : 4, dice() < 0.5); bits.gusts.push([ox + x - 48, oy + y + 135, bits.house.floors * FLOOR + 190]);
        } else if (r < HUTS + TALL + hill || mid) {                     // 丘
          kind = "hill"; const q = mid ? 350 : of(210, 340), x = of(q + 64, PLOT - 64 - q), y = of(q + 64, PLOT - 64 - q); bits.hills.push([ox + x, oy + y, q, Math.round(q * (0.26 + dice() * 0.16))]); used.push([x - q * 0.8, y - q * 0.8, q * 1.6, q * 1.6]); if (mid || dice() < 0.3) chest(x, y);
        } else if (r < HUTS + TALL + hill + mesa) {                     // 岩の高台。スロープからも、壁を塗っても登れる
          kind = "mesa"; const a = of(200, 300), b = of(200, 300), z = of(60, 105), long = Math.round(z * 1.5), way = of(0, 3), side = way % 2, x = of(190, PLOT - 190 - a), y = of(190, PLOT - 190 - b), c = 110; bits.plats.push([ox + x, oy + y, a, b, z]);
          bits.ramps.push(way === 0 ? [ox + x + a, oy + y + (b - c >> 1), long, c, z, 0, 0] : way === 2 ? [ox + x - long, oy + y + (b - c >> 1), long, c, 0, z, 0] : way === 1 ? [ox + x + (a - c >> 1), oy + y + b, c, long, z, 0, 1] : [ox + x + (a - c >> 1), oy + y - long, c, long, 0, z, 1]);
          used.push([x - (side ? 20 : 170), y - (side ? 170 : 20), a + (side ? 40 : 340), b + (side ? 340 : 40)]); chest(x + (a >> 1), y + (b >> 1));
        } else if (r < HUTS + TALL + hill + mesa + lake) { kind = "lake"; const q = of(80, 190), x = of(q + 70, PLOT - 70 - q), y = of(q + 70, PLOT - 70 - q); bits.ponds.push([ox + x, oy + y, q]); used.push([x - q - 15, y - q - 15, q * 2 + 30, q * 2 + 30]); }
        if (kind === "wild" && dice() < 0.16) { const q = put(210, 210, 0); if (q) bits.gusts.push([ox + q[0] + 105, oy + q[1] + 105, 1250]); }   // 野原のジャンプ台
        for (let k = of(rocks * 0.5, rocks * 1.3); k > 0; k--) { const a = of(50, 120); put(a, Math.round(a * (0.8 + dice() * 0.4)), 46, of(38, 40 + a * 0.5), "rock"); }
        for (let k = of(trees * 0.6, trees * 1.3); k > 0; k--) put(50, 50, 52, of(190, 270), "tree"); for (let k = of(pines * 0.6, pines * 1.3); k > 0; k--) put(46, 46, 50, of(180, 250), "pine");
        if (kind === "wild" && dice() < 0.07) { const q = put(50, 50, 30); if (q) chest(q[0] + 25, q[1] + 25); }
      }
      bits.high = bits.plats.length ? [...bits.plats, ...bits.ramps] : null; if (bits.high && (kind === "mesa" || bits.work !== undefined)) for (const o of bits.high) o.land = st.areas[area].no;   // 台は、地域の色になる
      bits.chests.from = k * 8; bits.walls.from = k * 16;   // 宝箱の番号は、区画の番号 × 8 ＋ 何こ目か
      return [ox, oy, kind, area, bits];
    };
    return st;
  }
  if (solo) { list.length = 0; [[31, 7, "もちもち島 あさ", "#cfeaff", "#3f94bd"], [57, 3, "もちもち島 ゆうがた", "#ffd2a8", "#b86f5e"], [91, 5, "もちもち島 よる", "#262a57", "#1d3357"]].forEach(([a, b, name, sky, sea], n) => { let made = null; Object.defineProperty(list, n, { enumerable: true, get: () => made ||= island(solo * a + b, name, sky, sea, NX, NY) }); }); }   // とても広いので、使う島だけ、使うときに作る

  const near = ([wx, wy, ww, wh], x, y, r) => x > wx - r && x < wx + ww + r && y > wy - r && y < wy + wh + r;
  // 上が平らで、まわりが坂の地形の高さ。重なる所は、高い方
  const rise = (list, x, y) => {
    let deck = 0;
    for (const [dx, dy, w, h, top, run] of list) {
      const ax = dx - x > 0 ? dx - x : x - dx - w > 0 ? x - dx - w : 0, ay = dy - y > 0 ? dy - y : y - dy - h > 0 ? y - dy - h : 0;
      if (ax >= run || ay >= run) continue;
      const t = 1 - Math.sqrt(ax * ax + ay * ay) / run;
      if (t > 0) deck = Math.max(deck, top * t * t * (3 - 2 * t));
    }
    return deck;
  };
  // サバイバルでは、建物も段も区画のふちからはなれているので、その区画だけを調べればいい
  const plotNo = (st, k) => st.made[k] ||= st.make(k), plotIn = (st, x, y) => plotNo(st, Math.max(0, Math.min(NY - 1, Math.floor(y / PLOT) || 0)) * NX + Math.max(0, Math.min(NX - 1, Math.floor(x / PLOT) || 0)));
  // 建物の中の床と階段。区画に建物がなければ null
  const indoors = (x, y) => { if (!solo) return null; const b = plotIn(Stage.current, x, y)[4], h = b.house; return h && x > h.x - 20 && x < h.x + h.w + 20 && y > h.y - 20 && y < h.y + h.h + 20 ? b : null; };
  const inRect = (q, x, y, r = 0) => x > q[0] - r && x < q[0] + q[2] + r && y > q[1] - r && y < q[1] + q[3] + r, stair = (q, y) => q[4] + (q[5] - q[4]) * Math.max(0, Math.min(1, (q[1] + q[3] - y) / q[3]));   // 階段は、y が小さい方へのぼる
  // 床板や階段にぶつかるか。r があるのは人（階段の横や、うら側から入れない）、0 は弾
  const boards = (x, y, z, r) => { const b = indoors(x, y); return !!b && (b.flights.some((q) => inRect(q, x, y) && z > q[4] - (r ? 10 : 0) && z < stair(q, y) - (r ? 18 : 2)) || (!r && b.slabs.some((q) => inRect(q, x, y) && z < q[4] && z > q[4] - SLAB))); };
  // はっきりした段とスロープの高さ。何もなければ 0
  // 近くに段のない所が多いので、床を 64 ごとの升に分けて、升の中（まわり 32 まで）にある段だけを調べる
  const PART = 64, PX = Math.ceil(W / PART), PY = Math.ceil(H / PART), parts = (all) => {
    const out = Array.from({ length: PX * PY }, () => null);
    for (const q of all) { const [x, y, w, h] = q.c ? [q.c[0] - q.c[2], q.c[1] - q.c[2], q.c[2] * 2, q.c[2] * 2] : q; for (let j = Math.max(0, Math.floor((y - 32) / PART)); j <= Math.min(PY - 1, Math.floor((y + h + 32) / PART)); j++) for (let i = Math.max(0, Math.floor((x - 32) / PART)); i <= Math.min(PX - 1, Math.floor((x + w + 32) / PART)); i++) (out[j * PX + i] ||= []).push(q); }
    return out;
  };
  const partAt = (st, x, y) => solo ? (x < 0 || y < 0 || x >= W || y >= H ? null : plotIn(st, x, y)[4].high) : x < 0 || y < 0 || x >= W || y >= H ? null : (st.parts ||= parts([...st.plats, ...st.ramps]))[(y / PART | 0) * PX + (x / PART | 0)];
  const step = (st, x, y) => {
    const list = st.plats.length ? partAt(st, x, y) : null; if (!list) return 0;
    let z = 0;
    for (const q of list) {
      if (q.c) { const [cx, cy, r, top] = q.c; if (top > z && (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) z = top; continue; }
      const rx = q[0], ry = q[1], w = q[2], h = q[3]; if (x < rx || x > rx + w || y < ry || y > ry + h) continue;
      if (q.length < 7) { if (q[4] > z) z = q[4]; continue; }
      const way = q[6], t = way === 0 ? (x - rx) / w : way === 1 ? (y - ry) / h : way === 2 ? 1 - (x - rx) / w : 1 - (y - ry) / h, top = q[4] + (q[5] - q[4]) * t; if (top > z) z = top;
    }
    return z;
  };
  const RING = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  // 高さ z で、がけにぶつかるか。r は体の半径
  const cliff = (x, y, z, r) => Stage.current.plats.length > 0 && partAt(Stage.current, x, y) !== null && (step(Stage.current, x, y) > z + 14 || (r > 0 && RING.some(([i, j]) => step(Stage.current, x + i * r, y + j * r) > z + 14)));
  // 壁をさがすのを速くする：床を 64 ごとの升に分けて、升の近く（REACH まで）にある壁だけを覚えておく
  const BOX = 64, REACH = 48, BX = Math.ceil(W / BOX), none = [];
  let boxes = [], tops = new Map();
  const wallsAt = (x, y, r) => solo ? plotIn(Stage.current, x, y)[4].walls : r > REACH ? Stage.current.walls : boxes[Math.floor(y / BOX) * BX + Math.floor(x / BOX)] || (x < 0 || y < 0 || x > W || y > H ? Stage.current.walls : none);
  const topOf = (w) => { let t = tops.get(w); if (t === undefined) tops.set(w, t = Stage.wallTop(w)); return t; };
  function sortWalls() {
    boxes = []; tops = new Map(); if (solo) return;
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
  // rain＝落ちた所へ空からふる星（n＝数、wide＝ちらばる広さ）。wave＝床を走る波（n＝つぶの数、half＝開く角度、far＝走る長さ、push＝敵を押す長さ）
  // parry＝ふってからこの秒数の間、とどく所に来た弾をはね返す
  const ARMS = [
    { kind: 0, name: "バシャバシャ", about: "連射しやすい基本の武器", ball: fast(1.5, { v: 660, g: 900, hold: 0.42 }), cost: 3, cool: 0.11, spread: 0.07, dmg: 24, paint: 22, trail: 9, size: 6, fan: [0], range: 190 },
    { kind: 1, name: "めんぼう", about: "ころがして太く塗る。ふりおろしも", ball: fast(1.5, { v: 480, g: 900, hold: 0.6, rise: 56, ahead: 14, far: 180 }), cost: 8, cool: 0.55, spread: 0.04, dmg: 34, paint: 15, trail: 4.5, size: 5, fan: [-0.4, -0.2, 0, 0.2, 0.4], wide: [-13, 0, 13], touch: 28, press: 250, crush: 62, eat: 9, run: 205, range: 110 },
    { kind: 2, name: "ストロー鉄砲", about: "長押しでためて、遠くを撃つ", ball: null, len: [180, 340], power: [38, 72], speed: 1.15, thrift: 0.75, range: 380 },
    { kind: 3, name: "おたま", about: "山なりに飛ぶ大つぶを3つ。落ちた所でもはねる", ball: splash, cost: 6, cool: 0.6, spread: 0.03, dmg: 52, paint: 34, trail: 8, size: 9, fan: [-0.15, 0, 0.15], range: 170 },
    { kind: 4, name: "専用武器", about: "もちたぴ：大爆発のもちもち砲／こーん：広い計算ふで。来た弾をはね返す／ほし：投げた所に、空から星がふってくるステッキ／ウーパー：床を走る波で、敵を押し流すポンプ", by: [null,
      { name: "もちもち砲", ball: { ...cannon, blast: 80 }, cost: 35, cool: 1.35, range: 230 },
      { name: "計算ふで", ball: null, reach: 105, half: 0.9, dmg: 42, cost: 12, cool: 0.55, range: 105, parry: 0.25 },
      { name: "ほしふらしステッキ", ball: { ...cannon, blast: 32 }, rain: { n: 3, wide: 30, blast: 46, power: 0.6 }, cost: 28, cool: 1.05, range: 230 },
      { name: "ざぶざぶポンプ", ball: null, wave: { n: 5, half: 0.22, far: 170, v: 300, push: 45 }, dmg: 42, cost: 14, cool: 0.75, range: 150 }] },
    { kind: 2, price: 2000, name: "スコープストロー", about: "ためると画面が拡大。射程がとても長いけど、ためるのはゆっくり", from: "ストロー鉄砲", ball: null, len: [280, 760], power: [30, 80], speed: 0.85, scope: true, range: 700 },
    { kind: 0, price: 1000, name: "シャワーバシャ", about: "こまかい弾をまきちらして、すごい速さで塗る。1発は弱い", from: "バシャバシャ", ball: fast(1.5, { v: 580, g: 900, hold: 0.38 }), cost: 1.5, cool: 0.07, spread: 0.2, dmg: 13, paint: 20, trail: 9, size: 5, fan: [0], range: 150 },
    { kind: 0, price: 1500, name: "みつまたバシャ", about: "3方向に同時に撃つ。近くで全部当てると強い", from: "バシャバシャ", ball: fast(1.5, { v: 620, g: 900, hold: 0.36 }), cost: 7, cool: 0.32, spread: 0.02, dmg: 22, paint: 20, trail: 8, size: 6, fan: [-0.16, 0, 0.16], range: 150 },
    { kind: 1, price: 1500, name: "でかめんぼう", about: "塗るはばが約2倍。でも足がおそく、ふりおろしもゆっくり", from: "めんぼう", ball: fast(1.5, { v: 500, g: 900, hold: 0.6, rise: 56, ahead: 14, far: 195 }), cost: 12, cool: 0.85, spread: 0.04, dmg: 44, paint: 17, trail: 5, size: 7, fan: [-0.5, -0.25, 0, 0.25, 0.5], wide: [-30, -15, 0, 15, 30], touch: 42, press: 300, crush: 62, eat: 13, run: 165, range: 110 },
    { kind: 3, price: 2000, name: "ぴょんぴょんおたま", about: "床で何回でもはねて、塗りながら進む。何かに当たるか、落ちると止まる", from: "おたま", ball: fast(1.35, { v: 300, g: 620, high: false }), cost: 8, cool: 0.45, spread: 0.03, dmg: 46, paint: 30, size: 9, fan: [0], bounce: true, range: 150 },
    { kind: 4, price: 3000, name: "専用武器・改", about: "もちたぴ：分裂するもち砲／こーん：まわり全部をなぎはらうふで／ほし：7つの星が、広くふりそそぐステッキ／ウーパー：まわり全部へ広がる大波。ふでは、来た弾もはね返す", from: "専用武器", by: [null,
      { name: "ぶんれつもち砲", ball: { ...cannon, blast: 58 }, split: 3, cost: 38, cool: 1.35, range: 230 },
      { name: "ぐるぐる計算ふで", ball: null, reach: 82, half: Math.PI, dmg: 38, cost: 14, cool: 0.6, range: 78, parry: 0.25 },
      { name: "りゅうせいぐんステッキ", ball: { ...cannon, blast: 32 }, rain: { n: 7, wide: 82, blast: 42, power: 0.45 }, cost: 36, cool: 1.3, range: 230 },
      { name: "ぐるぐる大波", ball: null, wave: { n: 16, half: Math.PI, far: 82, v: 260, push: 45 }, dmg: 36, cost: 15, cool: 0.85, range: 74 }] },
    // back＝もどり始めるまでの秒 / spin＝撃ち続けると速くなる / home＝敵の方へ曲がる速さ / burst＝空ではじける数 / pound＝たたく広さ
    { kind: 2, price: 1800, name: "はやうちストロー", about: "すぐにたまるストロー。遠くへは届かないけど、つぎつぎ撃てる", from: "ストロー鉄砲", ball: null, len: [150, 150], power: [26, 34], speed: 2.6, thrift: 0.5, range: 260 },
    { kind: 0, price: 2500, name: "せんべいブーメラン", about: "まっすぐ飛んで、手元にもどってくる。行きと帰りの2回当たり、敵をつらぬく", ball: fast(2, { v: 400, g: 0 }), back: 0.25, len: [200, 0], cost: 8, cool: 0.62, spread: 0.01, dmg: 40, paint: 26, trail: 34, size: 9, fan: [0], range: 170 },
    { kind: 0, price: 2500, name: "ぽんぽんガトリング", about: "撃ち続けると、どんどん連射が速くなる。撃っている間は足がおそい", ball: fast(1.5, { v: 680, g: 900, hold: 0.42 }), spin: 1.3, cost: 1.7, cool: 0.065, spread: 0.1, dmg: 15, paint: 20, trail: 9, size: 6, fan: [0], range: 200 },
    { kind: 0, price: 3000, name: "おっかけだんご", about: "近くの敵の方へ曲がって飛ぶ。1発は弱い", ball: fast(1.5, { v: 340, g: 500, hold: 0.6 }), home: 3, cost: 5, cool: 0.24, spread: 0.05, dmg: 31, paint: 27, trail: 12, size: 8, fan: [0], range: 200 },
    { kind: 3, price: 3000, name: "はなびづつ", about: "ねらった所の空ではじけて、まわりに火花がふりそそぐ。広く塗れる", ball: fast(1.35, { v: 400, g: 600, high: true }), burst: 9, cost: 16, cool: 1, spread: 0.02, dmg: 75, paint: 32, size: 11, fan: [0], range: 230 },
    { kind: 5, price: 2000, name: "もちつききね", about: "目の前をドスンとたたく。とても強く、前の床に塗れるひびが走る。ふるのはおそい", ball: null, pound: 54, ahead: 72, wave: 215, reach: 124, half: 0.5, dmg: 85, cost: 13, cool: 0.8, range: 104 },
    { kind: 5, price: 2000, name: "だんごぐし", about: "細長くつく。ふでより遠くまで届くけど、はばはせまい", ball: null, reach: 165, half: 0.15, dmg: 36, cost: 7, cool: 0.34, wide: 9, range: 145 },
    { kind: 0, price: 2500, name: "さくらふぶき", about: "花びらを7まい、広くまきちらす。遠くへは届かないけど、近くで全部当てると強い", ball: fast(1.5, { v: 430, g: 500, hold: 0.3 }), cost: 9, cool: 0.42, spread: 0.06, dmg: 14, paint: 17, trail: 6, size: 5, fan: [-0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45], range: 125 },
    { kind: 3, price: 2500, name: "ポップコーンポン", about: "ポップコーンを3つぶ飛ばす。床ではねまわって、塗りながら進む", ball: fast(1.35, { v: 330, g: 620, high: false }), cost: 12, cool: 0.62, spread: 0.04, dmg: 32, paint: 23, size: 7, fan: [-0.22, 0, 0.22], bounce: true, range: 150 },
    { kind: 0, price: 3000, name: "すいせいペン", about: "ほうき星がまっすぐ飛んで、通った所に太い線をひく", ball: fast(1.5, { v: 700, g: 900, hold: 0.55 }), cost: 11, cool: 0.55, spread: 0.01, dmg: 48, paint: 27, trail: 22, size: 9, fan: [0], range: 240 },
    { kind: 0, price: 2500, name: "しゃぼんガン", about: "大きなあわが、ふわふわゆっくり飛ぶ。道をふさぐのが得意", ball: { v: 250, g: 70, hold: 0.45 }, cost: 6, cool: 0.3, spread: 0.06, dmg: 36, paint: 36, trail: 9, size: 12, fan: [0], range: 150 },
    // 伝説の武器（legend）：サバイバルの箱からだけ出る。nosub＝サブ武器を持てない / slash＝左クリックで切る / drop＝自分の上から落ちる / fly＝飛ぶ斬撃 / lunge＝ふみこむ長さ
    { kind: 0, legend: true, name: "銃剣", about: "右クリックで弾、左クリックで切る。サブ武器は持てない", ball: fast(1.5, { v: 700, g: 900, hold: 0.45 }), cost: 3.5, cool: 0.13, spread: 0.03, dmg: 32, paint: 22, trail: 9, size: 7, fan: [0], range: 220, nosub: true, slash: { reach: 88, half: 0.75, dmg: 70, cost: 6, cool: 0.5 } },
    { kind: 5, legend: true, name: "大餅", about: "右クリックで、自分のいる所に大きな餅を落とす。サブ武器は持てない", ball: null, drop: { blast: 130, power: 1.3, high: 300, v: 620 }, cost: 30, cool: 1.3, range: 95, nosub: true },
    { kind: 5, legend: true, name: "刀", about: "右クリックで、ふみこんで切る。床を塗りながら斬撃が飛ぶ", ball: null, reach: 92, half: 0.9, dmg: 55, lunge: 48, fly: { ...fast(1.5, { v: 560, g: 900, hold: 0.45 }), spread: 0.01, dmg: 45, paint: 30, trail: 20, size: 14, skin: 93 }, cost: 10, cool: 0.55, range: 130 },
  ], LEGENDS = ARMS.map((_, i) => i).filter((i) => ARMS[i].legend), LEGEND = { box: 0.02, prize: 0.6 };   // 伝説の武器が出る割合：ふつうの宝箱 / 特別な箱と大物のごほうび
  // サブ武器の表。0 はみんなが最初から持っている。cost＝エネルギー、life＝床に出ている秒、max＝1人が同時に置ける数、near＝効く広さ
  // サブ武器の表。hp＝敵にこわされるまでの強さ（ないものは、こわせない）
  const SUBS = [
    { name: "もち爆弾", about: "投げて、床に落ちて少しすると爆発", cost: 50, life: 0.7, max: 9, near: 0 },
    { name: "ころころ爆弾", price: 1000, about: "まっすぐ転がって塗り、敵や壁に当たると爆発", cost: 45, life: 2.4, max: 9, near: 28, hp: 30 },
    { name: "ねばねばトラップ", price: 1200, about: "床にしかける。敵がふむと爆発し、しばらく足がおそくなる", cost: 40, life: 30, max: 2, near: 36, hp: 40 },
    { name: "かいふくポット", price: 1500, about: "置いた近くにいる味方と自分のHPが回復する", cost: 55, life: 7, max: 1, near: 80, hp: 70 },
    { name: "くるくるシャワー", price: 1500, about: "置くと、まわりを塗り続ける。近い敵には少しダメージ", cost: 55, life: 8, max: 1, near: 78, hp: 70 },
    { name: "とびうつり玉", price: 2500, about: "遠くまで飛ぶ。落ちた場所に、一瞬で移動する", cost: 60, life: 0, max: 1, near: 0, ball: { v: 1061, g: 1125 } },
    { name: "はじけるコーン", price: 1500, about: "置くとポンポンはじけて、まわりにポップコーンをまきちらす。広く塗れる", cost: 45, life: 1.8, max: 2, near: 90, hp: 60 },
    { name: "せんべいバリア", price: 2000, about: "大きなせんべいの壁を立てて、敵の弾をふせぐ。味方の弾は通る。撃たれ続けるとわれる", cost: 50, life: 8, max: 1, near: 44, hp: 260 },
    { name: "すいこみもち", price: 2500, about: "広いはんいの敵を、逃げられない強さで引きよせてから、小さく爆発する", cost: 60, life: 1.7, max: 1, near: 500, hp: 50 },
    { name: "ぴゅんぴゅんソーダ", price: 1200, about: "ソーダの水たまりを作る。ふんだ味方と自分は、しばらく足が速くなる", cost: 45, life: 10, max: 1, near: 55, hp: 40 },
    { name: "おいかけひよこ", price: 2000, about: "もちのひよこが、床を塗りながら近くの敵を追いかけて爆発する", cost: 50, life: 4.5, max: 2, near: 26, hp: 30 },
    { name: "ぴょんぴょん台", price: 2000, about: "置いた台に自分やなかまがのると、高くとび上がる。高い所へ行ける", cost: 45, life: 14, max: 1, near: 30, hp: 70 },
    { name: "あわのまもり", price: 2000, about: "あわのドームの中にいる自分となかまは、受けるダメージが4割へる", cost: 55, life: 7, max: 1, near: 82, hp: 80 },
  ];
  // CPU の人たち。name＝もちたぴ / こーん / ほし / ウーパーの名前、kind＝どんな人か
  // skill＝うまさの足し引き、bold＝強気、deep＝よく行く深さ（0＝自分の陣地 1＝相手の陣地）、pal＝なかまについて行く、sneak＝待ちぶせ
  // hop＝よくとぶ、push＝みこしに乗りたがる、sub＝サブ武器ずき、lazy＝ぼーっとする、joy＝よろこぶ、arm＝いつもの武器
  const FOLKS = [
    { name: ["もちごろう", "コーンたろう", "ほしごろう", "ウパたろう"], kind: "あばれんぼう", skill: 0.02, bold: 1, deep: 0.65, pal: 0, sneak: 0, hop: 0.8, push: 0.7, sub: 0.8, lazy: 0.4, joy: 0.7, arm: 0 },
    { name: ["もちぬり", "コーンぬり", "ほしぬり", "ウパぬり"], kind: "ぬりぬり職人", skill: 0, bold: 0.35, deep: 0.42, pal: 0, sneak: 0, hop: 0.2, push: 0.2, sub: 0.7, lazy: 0.5, joy: 0.1, arm: 1 },
    { name: ["しのびもち", "かげコーン", "しのびぼし", "かげウーパー"], kind: "待ちぶせ名人", skill: 0.08, bold: 0.6, deep: 0.6, pal: 0, sneak: 0.85, hop: 0.3, push: 0.1, sub: 1, lazy: 0.3, joy: 0, arm: 4 },
    { name: ["もちすな", "とおうちコーン", "とおぼし", "とおうちウパ"], kind: "遠くから一発", skill: 0.08, bold: 0.25, deep: 0.45, pal: 0.2, sneak: 0.15, hop: 0.1, push: 0.15, sub: 0.7, lazy: 0.4, joy: 0.2, arm: 2 },
    { name: ["もちまもり", "コーンのたて", "ほしまもり", "ウパのたて"], kind: "守りのかなめ", skill: 0.03, bold: 0.5, deep: 0.28, pal: 0.2, sneak: 0.2, hop: 0.3, push: 0.95, sub: 1.2, lazy: 0.4, joy: 0.2, arm: 3 },
    { name: ["もちまる", "コーンまる", "ほしまる", "ウパまる"], kind: "なかま思い", skill: 0, bold: 0.6, deep: 0.5, pal: 0.95, sneak: 0, hop: 0.4, push: 0.9, sub: 1.2, lazy: 0.4, joy: 0.5, arm: 0 },
    { name: ["もちのすけ", "のんびりコーン", "ほしのすけ", "のんびりウパ"], kind: "のんびりや", skill: -0.18, bold: 0.45, deep: 0.38, pal: 0.3, sneak: 0, hop: 0.2, push: 0.4, sub: 0.5, lazy: 2, joy: 0.4, arm: 3 },
    { name: ["もちキング", "キングコーン", "スターキング", "キングウーパー"], kind: "エース", skill: 0.2, bold: 0.8, deep: 0.55, pal: 0, sneak: 0.2, hop: 1, push: 0.5, sub: 1.3, lazy: 0, joy: 0.3, arm: 0 },
    { name: ["うらもち", "うらコーン", "うらぼし", "うらウーパー"], kind: "うら取り", skill: 0.04, bold: 0.55, deep: 0.82, pal: 0, sneak: 0.35, hop: 0.4, push: 0.05, sub: 0.8, lazy: 0.3, joy: 0.2, arm: 1 },
    { name: ["もちぴょん", "はねコーン", "ほしぴょん", "はねウーパー"], kind: "おちょうしもの", skill: -0.06, bold: 0.85, deep: 0.55, pal: 0.3, sneak: 0, hop: 2.6, push: 0.6, sub: 1.6, lazy: 1, joy: 1, arm: 4 },
  ];
  // サバイバルのアイテム。番号＝種類 × 4 ＋ レベル（0〜2 は Lv1〜3、3 は最強クラス。最強には大きな弱点がある）
  // lv＝効き目の倍率。種類は upgrades.js の KINDS のほか、blur＝ブレ guard＝受けるダメージ regen・spfill・refill＝自然回復・SP・エネルギーのもどり
  // fit(武器)＝その武器につけられるか。1つの武器に、1種類につき1つ。body＝体につける物
  const EXTRAS = [
    { name: "ブレどめグリップ", about: "弾がブレにくくなる", color: "#39c0ff", fit: (a) => a.spread >= 0.03, lv: [{ blur: 0.7 }, { blur: 0.5 }, { blur: 0.3 }, { blur: 0, speed: 0.78 }], top: "まったくブレない！ でも足がおそい" },
    { name: "れんしゃバネ", about: "連射やためるのが速くなる", color: "#ffb02e", fit: (a) => !a.pound, lv: [{ rate: 1.1 }, { rate: 1.18 }, { rate: 1.27 }, { rate: 1.55, attack: 0.72, blur: 1.8 }], top: "ものすごい連射！ でもダメージがへって、ブレる" },
    { name: "げきからパワー", about: "ダメージが上がる", color: "#ff5a4e", fit: () => true, lv: [{ attack: 1.1 }, { attack: 1.18 }, { attack: 1.27 }, { attack: 1.6, rate: 0.68 }], top: "ものすごいダメージ！ でも連射がおそい" },
    { name: "ひろびろノズル", about: "塗りが広くなる", color: "#b98bff", fit: (a) => a.kind !== 2 && a.kind !== 5, lv: [{ paint: 1.12 }, { paint: 1.22 }, { paint: 1.35 }, { paint: 1.7, attack: 0.7 }], top: "ものすごく広く塗れる！ でもダメージがへる" },
    { name: "おおきなタンク", about: "エネルギーがたくさん入る", color: "#4fd08a", fit: () => true, lv: [{ tea: 1.25 }, { tea: 1.5 }, { tea: 1.8 }, { tea: 2.6, speed: 0.82 }], top: "ものすごく入る！ でも重くて足がおそい" },
    { name: "かるわざベルト", about: "足が速くなる。近くで戦う武器だけ", color: "#ff8fc0", fit: (a) => a.kind === 1 || !!a.reach || !!a.wave, lv: [{ speed: 1.05 }, { speed: 1.09 }, { speed: 1.14 }, { speed: 1.3, guard: 1.4 }], top: "ものすごく速い！ でも受けるダメージがふえる" },
    { body: true, name: "しぜんかいふくバッジ", about: "HPが自然にもどるようになる", color: "#ff6f91", lv: [{ regen: 0.3 }, { regen: 0.5 }, { regen: 0.8 }, { regen: 1.8, hp: 0.75 }], top: "すごい速さでもどる！ でも最大HPがへる" },
    { body: true, name: "SPチャージバッジ", about: "SPがたまるようになる", color: "#ffd23f", lv: [{ spfill: 0.7 }, { spfill: 1 }, { spfill: 1.3 }, { spfill: 2.2, attack: 0.8 }], top: "ものすごくたまる！ でもダメージがへる" },
    { body: true, name: "エネルギーバッジ", about: "エネルギーがふつうにもどるようになる", color: "#35d0c0", lv: [{ refill: 1 }, { refill: 1.5 }, { refill: 2.1 }, { refill: 4, tea: 0.6 }], top: "ものすごく速くもどる！ でも入る量がへる" },
    { body: true, name: "タフもちバッジ", about: "最大HPが上がる", color: "#ff9f5a", lv: [{ hp: 1.12 }, { hp: 1.22 }, { hp: 1.35 }, { hp: 1.8, speed: 0.8 }], top: "ものすごくタフ！ でも足がおそい" },
    { body: true, armor: [50, 75, 100, 150], name: "アーマー", about: "HPより先にへる、青いバーがつく。自然には直らない", color: "#5b8cff", lv: [{}, {}, {}, { speed: 0.84 }], top: "とてもかたい！ でも重くて足がおそい" },
  ];
  // 使うアイテム。番号は 50 から。time＝使うのにかかる秒、stack＝1つのわくに重ねられる数、odds＝出やすさ
  const USES = [
    { name: "ばんそうこう", about: "HPが35もどる", color: "#ffc9a3", time: 1.4, stack: 5, odds: 5, hp: 35 },
    { name: "医療キット", about: "HPが全部もどる。使うのに時間がかかる", color: "#ff4d5e", time: 4, stack: 2, odds: 2, hp: 9999 },
    { name: "エナジーおしるこ", about: "エネルギーが満タンになって、少しの間 足が速くなる", color: "#8a4b3a", time: 1.6, stack: 3, odds: 2, tea: 100, fizz: 10 },
    { name: "アーマーのり", about: "アーマーが50直る", color: "#5b8cff", time: 2, stack: 4, odds: 3, armor: 50 },
  ];
  const itemOf = (id) => id >= 50 ? USES[id - 50] : EXTRAS[id >> 2], itemName = (id) => id >= 50 ? USES[id - 50].name : EXTRAS[id >> 2].name + (id % 4 === 3 ? " 最強" : " Lv" + (id % 4 + 1));
  const fits = (id, weapon, team) => id < 24 && EXTRAS[id >> 2].fit(Stage.arm(weapon, team));
  // サバイバルの「なわばり」：島の中の、自分（の組）の色の割合が多いほど Lv が上がって、遠くの敵まで地図に映るようになる（回復は、バッジの役目なので入れない）
  // need＝いちばん小さい島（10人）で、そのLvになる割合（％）。広い島ほど・組の人数が少ないほど、少なくてよい。see＝Lvごとの、敵が地図に映る遠さ（10＝1m。0番はだれでも）
  const TURF = { base: 1.55e9, size: [1, 0.45, 0.75, 1], need: [0, 0.1, 0.3, 0.6, 1, 1.5], see: [1500, 2500, 4000, 6000, 9000, 14000], call: 0.12, most: 0.8, near: [600, 1800] };   // call＝Lv1つごとの、島のイベントを自分たちの近くへ呼ぶ確率（全部の組を足して most まで）。near＝どのくらい近くか
  const ROUND = ["leg", "tank", "tree", "pine", "corn", "silo", "windmill", "dome", "rocket", "stack", "lantern"];   // 見た目が丸い物
  const SLICK = ["wall", "leg", "tank", "tree", "pine", "corn", "silo", "windmill", "clock", "crane", "pylon", "torii", "yagura", "dome", "rocket", "rock", "brick", "turret", "stack", "gatepost", "lantern", "mast", "hedge", "cannon", "machine", "sluice"];
  class Big { constructor(cols, rows, none = 0) { Object.assign(this, { cols, none, wide: Math.ceil(cols / 64), tiles: [] }); } tile(k) { return ((k / this.cols | 0) >> 6) * this.wide + (k % this.cols >> 6); } get(k) { const t = this.tiles[this.tile(k)]; return t ? t[((k / this.cols | 0) & 63) << 6 | k % this.cols & 63] : this.none; } set(k, v) { (this.tiles[this.tile(k)] ||= new Uint8Array(4096).fill(this.none))[((k / this.cols | 0) & 63) << 6 | k % this.cols & 63] = v; } clear() { this.tiles = []; } }   // 広い島の升目。64×64 ずつに分けて、使った所だけ覚える
  // 今日のお題。毎日、日本の0時に変わって、みんな同じ3つ。k＝数えるもの（upgrades.js の tally）
  const QUESTS = [
    [["play", 2, "対戦を2回さいごまで遊ぶ"], ["paint", 60, "ぬりで60ポイントかせぐ"], ["ko", 5, "5人たおす"]],
    [["win", 1, "どのルールでもいいから1回勝つ"], ["chain", 2, "やられずに、続けて2人たおす"], ["ko", 10, "10人たおす"]],
    [["box", 8, "サバイバルで、宝箱を8こ開ける"], ["drive", 300, "サバイバルで、大福カーで300m走る"], ["half", 1, "サバイバルで、半分より上まで残る"], ["gift", 1, "サバイバルで、空からの箱を開ける"], ["lord", 150, "島のぬしに、150ダメージあたえる"], ["saved", 1, "サバイバルの組で、なかまを助け起こすか、鐘で呼びもどす"]],
  ], today = (t = Date.now()) => Math.floor((t + 9 * 3600e3) / 86400e3), questsOf = (day) => { const out = []; QUESTS.forEach((list, n) => { let i = (day * 7 + n * 3 + Math.floor(day / list.length)) % list.length; while (out.some((q) => q[0] === list[i][0])) i = (i + 1) % list.length; out.push(list[i]); }); return out; };   // 同じ種類は、1日に2つ出さない
  // キャラ。price がないものは、はじめから使える。up＝能力の倍率（game.js の c.b にかける）。並びの番号がそのままセーブに入るので、とちゅうに足さない
  const CAST = [
    { name: "もちたぴ", kind: 1, about: "体力が多い", up: {} }, { name: "こーん", kind: 2, about: "連射が速い", up: {} },
    { name: "ほし", kind: 3, about: "高くジャンプできる", up: {} }, { name: "ウーパー", kind: 4, about: "HPのもどりが早い", up: {} },
    { name: "よもぎん", kind: 1, price: 2000, look: "緑の草もち", about: "なかまに弾を当てたときの回復が1.6倍", up: { care: 1.6 } },
    { name: "きなこん", kind: 1, price: 2000, look: "きな粉まみれのおもち", about: "足が8%速い。体力は10%少ない", up: { speed: 1.08, hp: 0.9 } },
    { name: "さくらん", kind: 1, price: 2500, look: "葉っぱのマントの桜もち", about: "自分の色にもぐると18%速く泳げて、CPUに気づかれにくい", up: { swim: 1.18, hush: 0.6 } },
    { name: "ポップん", kind: 2, price: 3000, look: "はじけたポップコーン", about: "空中で、もう1回ジャンプできる", up: { hops: 2 } },
    { name: "やきとん", kind: 2, price: 2500, look: "こんがり焼きもろこし", about: "近くの敵へのダメージが15%多い。足は5%おそい", up: { close: 1.15, speed: 0.95 } },
    { name: "ひげろう", kind: 2, price: 2000, look: "長いひげのおじいさんコーン", about: "エネルギーが30%多い。連射は6%おそい", up: { tea: 1.3, rate: 0.94 } },
    { name: "ながれん", kind: 3, price: 2500, look: "しっぽのある流れ星", about: "空中にいる間、25%速く動ける", up: { air: 1.25 } },
    { name: "つきみん", kind: 3, price: 2000, look: "月のかざりのねむそうな星", about: "ふわふわと、ゆっくり落ちる", up: { float: 0.4 } },
    { name: "たいよん", kind: 3, price: 2500, look: "めらめらした太陽の星", about: "SPが15%早くたまる", up: { sp: 1.15 } },
    { name: "くろっぱ", kind: 4, price: 2000, look: "夜の色のウーパー", about: "敵の色の上でも、あまりおそくならない", up: { mire: 1.5 } },
    { name: "きんうぱ", kind: 4, price: 3000, look: "金ピカのウーパー", about: "試合でもらえるポイントが10%多い", up: { coin: 0.1 } },
    { name: "ねばうぱ", kind: 4, price: 3000, look: "ねばねばをかぶったウーパー", about: "やられそうな攻撃を、1回だけHP1でこらえる", up: { grit: 1 } },
  ];
  // 育つとえらべるSPの形。[名前, 説明]
  const FORMS = [null, [["長くころがる", "ころころの時間が1.35倍"], ["どっしり", "ころころで塗る幅が1.4倍"]], [["長持ち", "機械が1.4倍長く動く"], ["ふたごの機械", "機械を2台まで置ける"]],
    [["おかわり", "使ったあと、ゲージが35%のこる"], ["大爆発", "最後の爆発が1.4倍広い"]], [["大波", "波が4回になる。最後の波がいちばん広い"], ["いやしの波", "なかまの回復が1.7倍"]]];
  const FORM_LV = 3, TOP_LV = 10, needFor = (lv) => 150 * lv * (lv - 1), levelFor = (xp) => { let n = 1; while (n < TOP_LV && xp >= needFor(n + 1)) n++; return n; };   // 経験は、試合でもらったポイントと同じだけふえる
  // 技カード。2まいまでつけられる
  const CARDS = [
    { name: "いきおい", ups: ["敵をたおすと、5.2秒間、足が25%速くなる", "敵をたおすと、6.4秒間、足が25%速くなる"], price: 800, about: "敵をたおすと、4秒間、足が25%速くなる" }, { name: "どすん着地", ups: ["ジャンプから着地すると、まわりを塗る（広さ1.3倍）", "ジャンプから着地すると、まわりを塗る（広さ1.6倍）"], price: 800, about: "ジャンプから着地すると、まわりを塗る" },
    { name: "ひとくち休み", ups: ["敵をたおすと、HPが52もどる", "敵をたおすと、HPが64もどる"], price: 1000, about: "敵をたおすと、HPが40もどる" }, { name: "まんたん", ups: ["敵をたおすと、エネルギーが満タンになって、HPも12もどる", "敵をたおすと、エネルギーが満タンになって、HPも24もどる"], price: 800, about: "敵をたおすと、エネルギーが満タンになる" },
    { name: "火事場のもち力", ups: ["HPが30%より少ない間、足が39%速くなる", "HPが30%より少ない間、足が48%速くなる"], price: 800, about: "HPが30%より少ない間、足が30%速くなる" }, { name: "おきみやげ", ups: ["やられると、その場で爆発して大きく塗る（広さ1.3倍）", "やられると、その場で爆発して大きく塗る（広さ1.6倍）"], price: 1000, about: "やられると、その場で爆発して大きく塗る" },
    { name: "とびだし", ups: ["もぐった所から出て1秒間、ダメージが26%多い", "もぐった所から出て1秒間、ダメージが32%多い"], price: 1000, about: "もぐった所から出て1秒間、ダメージが20%多い" }, { name: "出だし好調", ups: ["出てきてから8秒間、受けるダメージが39%少ない", "出てきてから8秒間、受けるダメージが48%少ない"], price: 800, about: "出てきてから8秒間、受けるダメージが30%少ない" },
  ], HOLD = 2, FUSE = 10, CARD_TOP = 3, CARD_POW = [0, 1, 1.3, 1.6];   // 同じ技カード FUSE まいで1つ上へ。CARD_POW＝Lvごとの効き目の倍率（ups＝Lv2・Lv3 の説明）
  const deckOf = (p, id) => p?.deck?.[id] || [p?.cards?.includes(id) ? 1 : 0, 0, 0], cardLv = (p, id) => deckOf(p, id).findLastIndex((n) => n > 0) + 1, cardWorth = (p, id) => deckOf(p, id).reduce((a, n, i) => a + n * FUSE ** i, 0);   // 持っている枚数（Lv1〜3）・いちばん上のLv・Lv1で数えた枚数
  const CARD_MORE = 0.5, cardCost = (p, id, n = 1) => Math.round(CARDS[id].price * (cardWorth(p, id) ? n * CARD_MORE : 1 + (n - 1) * CARD_MORE));   // n枚買うねだん。同じ技は、2まい目から CARD_MORE 倍
  // 同じ種類の強化を3つつけると出るおまけ
  const SETS = { attack: "敵をたおすと、そこに色がどばっと広がる", hp: "敵の色の上でも、HPがへらない", heal: "もぐっている間、近くのなかまも回復する", sp: "出てくるとき、SPが30%たまっている", speed: "ジャンプが3割高くなる", rate: "うち続けると、連射がだんだん速くなる（最大20%）", tea: "もぐったときの、エネルギーのもどりが1.6倍", paint: "歩いた所も、少しずつ塗れる" }, TRIO = 3;
  // 武器の改造。武器ごとに、いちど道具を買えば、えらび直しは自由
  const MODS = [["改造なし", "もとのまま", {}], ["はやうち", "連射＋12%・ダメージ−10%", { rate: 1.12, attack: 0.9 }], ["ずっしり", "ダメージ＋12%・連射−10%", { attack: 1.12, rate: 0.9 }], ["ひろぬり", "塗り＋12%・ダメージ−8%", { paint: 1.12, attack: 0.92 }], ["しょうエネ", "エネルギー＋25%・連射−5%", { tea: 1.25, rate: 0.95 }]], MOD_PRICE = 600;
  const Stage = { QUESTS, today, questsOf, CAST, FORMS, FORM_LV, TOP_LV, needFor, levelFor, CARDS, HOLD, FUSE, CARD_TOP, CARD_POW, deckOf, cardLv, cardWorth, CARD_MORE, cardCost, SETS, TRIO, MODS, MOD_PRICE,
    Big, EXTRAS, USES, itemOf, itemName, fits,
    FOLKS, mega, solo, PLOT, AREAS, coastOf: (off, n) => coastOf(Stage.current.coast, off, n), shore: (x, y) => shoreOf(Stage.current.coast, x, y), SUBS, LOB: { v: 500, g: 1125 }, lobOf: (k) => SUBS[k]?.ball || Stage.LOB,               // LOB＝サブを投げる速さと重力
    W, H, PAD, list, battle: list.filter((s) => !s.tower).length,   // battle＝対戦で使うステージの数（はじめの方にならんでいる）
    index: 0, current: list[0],
    set(i) { Stage.index = i; Stage.current = list[i]; sortWalls(); },
    ground(x, y) {                               // その場所の地面の高さ
      let z = 0; if (solo && !(x >= 0 && y >= 0 && x < W && y < H)) return 0;
      for (const [hx, hy, r, h] of solo ? Stage.plotOf(x, y)[4].hills : Stage.current.hills) {
        const k = 1 - ((x - hx) ** 2 + (y - hy) ** 2) / (r * r);
        if (k > 0) z += h * k * k;
      }
      return z + rise(Stage.current.decks, x, y) + rise(Stage.current.zones, x, y) + step(Stage.current, x, y);
    },
    step: (x, y) => step(Stage.current, x, y), cliff,
    // 四角い物の、4つの横の面を list に足す。take(n)＝塗りの升を n 個もらって、最初の番号を返す
    faceMaker: (list, take) => (x, y, w, h, top, out, only) => {                // only＝その番号の面だけ（建物の外がわ）
        for (const [ax, ay, dx, dy, long, no] of [[x + w, y, 0, 1, h, 0], [x + w, y + h, -1, 0, w, 1], [x, y + h, 0, -1, h, 2], [x, y, 1, 0, w, 3]]) {
          if (only !== undefined && no !== only) continue;
          const nx = dy, ny = -dx; let low = Infinity; for (let k = 0; k <= 1; k += 0.1) low = Math.min(low, Stage.ground(ax + dx * long * k + nx * 16, ay + dy * long * k + ny * 16));
          if (top - low < 24) continue;
          const cols = Math.ceil(long / 16), rows = Math.ceil((top - low) / 16); list.push({ id: list.length, x: ax, y: ay, dx, dy, nx, ny, long, low, top, cols, rows, at: take(cols * rows), out, way: nx ? (nx > 0 ? 0 : 2) : ny > 0 ? 1 : 3 });
        }
    },
    // 坂の横の面（三角）。edge＝面の両はしの、上の高さ
    sideMaker: (list, take) => ([x, y, w, h, , , way]) => {
      for (const [ax, ay, dx, dy, long] of way % 2 ? [[x + w, y, 0, 1, h], [x, y + h, 0, -1, h]] : [[x + w, y + h, -1, 0, w], [x, y, 1, 0, w]]) {
        const nx = dy, ny = -dx, up = (k) => Stage.ground(ax + dx * k - nx, ay + dy * k - ny); let low = Infinity, tall = 0; for (let k = 0; k <= 1; k += 0.1) { const q = Stage.ground(ax + dx * long * k + nx * 16, ay + dy * long * k + ny * 16); low = Math.min(low, q); tall = Math.max(tall, up(1 + (long - 2) * k) - q); }
        const edge = [up(1), up(long - 1)], top = Math.max(...edge); if (tall < 24) continue;
        const cols = Math.ceil(long / 16), rows = Math.ceil((top - low) / 16); list.push({ id: list.length, x: ax, y: ay, dx, dy, nx, ny, long, low, top, edge, cols, rows, at: take(cols * rows), out: 3.4, way: nx ? (nx > 0 ? 0 : 2) : ny > 0 ? 1 : 3 });
      }
    },
    // (x, y, z) の近く（30 まで）にある建物や丸い台の、表面の点。丸い物（タンク・木・塔など）は、軸の方へ寄せる。なければ null
    skin(x, y, z) {
      let best = null, far = 30;
      for (const w of wallsAt(x, y, 30)) {
        const top = Stage.wallTop(w); if (z > top + 30 || (w[6] > 40 && z < w[6] - 30)) continue;
        const a = Math.max(w[0], Math.min(w[0] + w[2], x)), b = Math.max(w[1], Math.min(w[1] + w[3], y)), d = Math.hypot(x - a, y - b); if (d > far) continue; far = d;
        if (!ROUND.includes(w[5])) { best = [a, b, Math.min(z, top)]; continue; }
        const cx = w[0] + w[2] / 2, cy = w[1] + w[3] / 2, r = Math.min(w[2], w[3]) * 0.46, q = Math.hypot(a - cx, b - cy) || 1, k = Math.min(1, r / q); best = [cx + (a - cx) * k, cy + (b - cy) * k, Math.min(z, top)];
      }
      if (!solo) for (const { c } of Stage.current.plats) if (c && z < c[3]) { const q = Math.hypot(x - c[0], y - c[1]) || 1, d = Math.abs(q - c[2]); if (d < far) { far = d; best = [c[0] + (x - c[0]) / q * (c[2] + 1), c[1] + (y - c[1]) / q * (c[2] + 1), z]; } }
      return best;
    },
    TURF,
    landSize() { const st = Stage.current; if (st.landSize) return st.landSize; let n = 0; const d = 600; for (let y = d / 2; y < H; y += d) for (let x = d / 2; x < W; x += d) if (!Stage.outside(x, y)) n++; return st.landSize = n * d * d; },   // 島の陸の広さ
    // 塗った広さ area（升の数ではなく、本当の広さ）と組の人数から、[割合％, Lv, つぎのLvまで 0〜1]
    turf(area, size) {
      const land = Stage.landSize(), part = area / land * 100, k = Math.min(1, TURF.base / land) * TURF.size[Math.max(1, Math.min(3, size || 1))]; let lv = 0; while (lv < 5 && part >= TURF.need[lv + 1] * k) lv++;
      return [part, lv, lv > 4 ? 1 : (part - TURF.need[lv] * k) / ((TURF.need[lv + 1] - TURF.need[lv]) * k)];
    },
    // (x, y, z) から r までにある物の、表面の点ぜんぶ（上・横・下・床板）。近い順に [x, y, z, 向き, 遠さ, 面, 面の中の横]。向き：0 右 1 下 2 左 3 上（横の面）、4 上の面、5 下の面、-1 丸い物など
    touches(x, y, z, r) {
      const out = [], put = (a, b, c, way, d, f, u) => { if (d < r) out.push([a, b, c, way, d, f, u]); };
      for (const w of wallsAt(x, y, r)) {
        const low = w[6] > 40 ? w[6] : 0, top = topOf(w); if (!near(w, x, y, r) || z - r > top || (low && z + r < low)) continue;
        const a = Math.max(w[0], Math.min(w[0] + w[2], x)), b = Math.max(w[1], Math.min(w[1] + w[3], y)), d = Math.hypot(x - a, y - b), round = ROUND.includes(w[5]);
        if (z >= top - 4) put(a, b, top, low ? 4 : -1, Math.hypot(d, z - top));   // 下があいていない物は、屋根の形にそって全部つく
        if (low && z <= low + 4) put(a, b, low, 5, Math.hypot(d, low - z));
        if (z >= top + 8 || (low && z < low - 8) || (d < 0.01 && !round)) continue; const h = Math.max(low + 2, Math.min(z, top));
        if (round) { const cx = w[0] + w[2] / 2, cy = w[1] + w[3] / 2, q = Math.hypot(a - cx, b - cy) || 1, k = Math.min(1, Math.min(w[2], w[3]) * 0.46 / q); const u = cx + (a - cx) * k, v = cy + (b - cy) * k; put(u, v, h, -1, Math.hypot(x - u, y - v, z - h)); }
        else if (w[5] === "side" || SLICK.includes(w[5]) || Stage.current.homes?.includes(w)) put(a, b, h, Math.min(w[2], w[3]) > 30 ? -1 : Math.abs(x - a) > Math.abs(y - b) ? (x > a ? 0 : 2) : y > b ? 1 : 3, Math.hypot(d, z - h));
      }
      for (const f of solo || r <= 50 ? Stage.facesNear(x, y) : Stage.faces()) {
        const px = x - f.x, py = y - f.y, d = px * f.nx + py * f.ny; if (d < -6 || d > r) continue; const u = px * f.dx + py * f.dy, v = Math.max(0, Math.min(f.long, u)); if (Math.abs(u - v) > r) continue;
        const h = Math.max(f.low, Math.min(Stage.edgeTop(f, v), z)); put(f.x + f.dx * v, f.y + f.dy * v, h, f.way, Math.hypot(d, u - v, z - h), f, v);
      }
      if (!solo) { for (const { c } of Stage.current.plats) if (c && z < c[3] + r) { const q = Math.hypot(x - c[0], y - c[1]) || 1, h = Math.min(z, c[3]); if (q > c[2] - 6) put(c[0] + (x - c[0]) / q * (c[2] + 1), c[1] + (y - c[1]) / q * (c[2] + 1), h, -1, Math.hypot(q - c[2], z - h)); } }
      else { const b = indoors(x, y); if (b) { for (const q of b.slabs) { if (!inRect(q, x, y, r)) continue; const u = Math.max(q[0], Math.min(q[0] + q[2], x)), v = Math.max(q[1], Math.min(q[1] + q[3], y)), d = Math.hypot(x - u, y - v), up = z >= q[4] - SLAB / 2, h = up ? q[4] : q[4] - SLAB; put(u, v, h, up ? 4 : 5, Math.hypot(d, z - h)); } for (const q of b.flights) if (inRect(q, x, y)) { const h = stair(q, y); put(x, y, h, -1, Math.abs(z - h)); } } }
      return out.sort((a, b) => a[4] - b[4]);
    },
    // (x, y, z) の横にある、いちばん近い物。[表面の x, y, 外向きの x, y, 上の高さ, 物]
    solid(x, y, z, far) {
      let best = null, top = far;
      for (const w of wallsAt(x, y, far)) {
        if (!near(w, x, y, far) || z > topOf(w) + 4 || (w[6] && z < w[6] - 20)) continue;
        const a = Math.max(w[0], Math.min(w[0] + w[2], x)), b = Math.max(w[1], Math.min(w[1] + w[3], y)), d = Math.hypot(x - a, y - b); if (d >= top || d < 0.01) continue; top = d;
        const cx = w[0] + w[2] / 2, cy = w[1] + w[3] / 2, q = Math.hypot(a - cx, b - cy) || 1, k = ROUND.includes(w[5]) ? Math.min(1, Math.min(w[2], w[3]) * 0.46 / q) : 1;
        best = [cx + (a - cx) * k, cy + (b - cy) * k, (x - a) / d, (y - b) / d, topOf(w), w];
      }
      if (!solo) for (const { c } of Stage.current.plats) if (c && z < c[3] + 4) { const q = Math.hypot(x - c[0], y - c[1]) || 1, d = q - c[2]; if (d > 0 && d < top) { top = d; const nx = (x - c[0]) / q, ny = (y - c[1]) / q; best = [c[0] + nx * c[2], c[1] + ny * c[2], nx, ny, c[3] + Stage.ground(c[0], c[1]) - step(Stage.current, c[0], c[1]), null]; } }
      return best;
    },
    roofAt: (x, y) => { let top = null; for (const w of wallsAt(x, y, 0)) if (inRect(w, x, y)) top = Math.max(top ?? -1, Stage.wallTop(w)); return top; },   // (x, y) にある建物の、上の高さ
    edgeTop: (f, u) => f.edge ? f.edge[0] + (f.edge[1] - f.edge[0]) * Math.max(0, Math.min(1, u / f.long)) : f.top,   // 面の、その場所の上の高さ
    // 床のインクが広がる所：(x, y) から、同じ高さの床つづきで行ける升だけ。かべの向こうや、段の上・下には広がらない。じゃまな物が近くになければ null（丸ごと塗ってよい）
    spill(x, y, r, size) {
      const st = Stage.current, lot = solo ? plotIn(st, x, y)[4] : st, touch = (q) => q.c ? Math.hypot(x - q.c[0], y - q.c[1]) < q.c[2] + r : inRect(q, x, y, r);
      const walls = wallsAt(x, y, r).filter((w) => near(w, x, y, r) && !(w[6] > 40) && !st.homes.includes(w)), homes = st.homes.filter((w) => w && near(w, x, y, r)), steps = [...lot.plats.length ? lot.plats : [], ...lot.ramps].filter(touch); if (!walls.length && !homes.length && !steps.length) return null;
      const level = (a, b) => { for (const w of homes) if (inRect(w, a, b)) return 9999; for (const w of walls) if (inRect(w, a, b)) return NaN; return steps.length ? step(st, a, b) : 0; };
      let base = level(x, y); if (Number.isNaN(base)) for (const [i, j] of RING) { base = level(x + i * 7, y + j * 7); if (!Number.isNaN(base)) break; } if (Number.isNaN(base)) return null;   // かべの上で はじけたときは、まわりへこぼれる
      const i0 = Math.floor((x - r) / size), j0 = Math.floor((y - r) / size), w = Math.floor((x + r) / size) - i0 + 1, h = Math.floor((y + r) / size) - j0 + 1, ok = new Uint8Array(w * h), high = new Float32Array(w * h), edge = [];
      for (let k = 0; k < high.length; k++) high[k] = level((i0 + k % w + 0.5) * size, (j0 + (k / w | 0) + 0.5) * size);
      const ci = Math.floor(x / size) - i0, cj = Math.floor(y / size) - j0; for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) { const k = j * w + i; if (i >= 0 && j >= 0 && i < w && j < h && Math.abs(high[k] - base) <= 16) { ok[k] = 1; edge.push(k); } }
      while (edge.length) { const k = edge.pop(), i = k % w, j = k / w | 0; for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { const q = b * w + a; if (a >= 0 && b >= 0 && a < w && b < h && !ok[q] && Math.abs(high[q] - high[k]) <= 16) { ok[q] = 1; edge.push(q); } } }
      // ふちの升（半分だけ同じ高さの床）も塗る。塗り残しの線を作らないため。ここから先へは広がらない
      const rim = [], m = size * 0.45; for (let k = 0; k < ok.length; k++) { if (ok[k]) continue; const i = k % w, j = k / w | 0, side = [i ? k - 1 : -1, i < w - 1 ? k + 1 : -1, j ? k - w : -1, j < h - 1 ? k + w : -1].find((q) => q >= 0 && ok[q]); if (side === undefined) continue; const cx = (i0 + i + 0.5) * size, cy = (j0 + j + 0.5) * size; if ([[m, 0], [-m, 0], [0, m], [0, -m]].some(([u, v]) => Math.abs(level(cx + u, cy + v) - high[side]) <= 16)) rim.push(k); } for (const k of rim) ok[k] = 1;
      return { i0, j0, w, h, ok, size, has: (a, b) => { const i = Math.floor(a / size) - i0, j = Math.floor(b / size) - j0; return i >= 0 && j >= 0 && i < w && j < h && !!ok[j * w + i]; } };
    },
    // 塗って登れる面の一覧。1つの面は、左はしの点(x, y)・横の向き(dx, dy)・外の向き(nx, ny)・長さ・下と上の高さ。升は 16 ごと、at はその面の最初の升の番号
    // 相手の陣地の台・工場の外かべ・丸いタンクなど（SLICK）は登れない
    faces() {
      const st = Stage.current; if (st.faceList) return st.faceList;
      const list = []; let at = 0;
      const add = Stage.faceMaker(list, (n) => { const was = at; at += n; return was; });
      for (const w of st.walls) if (!st.homes.includes(w) && !SLICK.includes(w[5])) add(w[0], w[1], w[2], w[3], Stage.wallTop(w), 3.4);
      for (const q of st.plats) if (!q.c) add(q[0], q[1], q[2], q[3], q[4] + Stage.ground(q[0] + 1, q[1] + 1) - step(st, q[0] + 1, q[1] + 1), 7.6);
      const side = Stage.sideMaker(list, (n) => { const was = at; at += n; return was; }); for (const q of st.ramps) side(q);
      list.cells = at; return st.faceList = list;
    },
    // 面が多いステージでもおそくならないように、128 ごとの升に、近く（50 まで）の面だけを覚えておく
    lot(k) {                                     // k 番目の区画にある面
      const st = Stage.current, all = st.lots ||= [], q = k >= 0 && k < st.count ? plotNo(st, k) : null; if (!q) return none; if (all[k]) return all[k]; const list = all[k] = [], add = Stage.faceMaker(list, (n) => { const was = st.cells || 0; st.cells = was + n; return was; });
      for (const w of q[4].walls) if (!SLICK.includes(w[5])) add(w[0], w[1], w[2], w[3], Stage.wallTop(w), 3.4, w[5] === "side" ? (w[0] > q[4].house.x + 9 ? 0 : 2) : undefined); for (const p of q[4].plats) if (!p.c) add(p[0], p[1], p[2], p[3], p[4], 7.6); list.forEach((f) => { f.id += k * 64; }); return list;
    },
    lotOf: (x, y) => { const i = Math.floor(x / PLOT), j = Math.floor(y / PLOT); return i < 0 || j < 0 || i >= NX || j >= NY ? none : Stage.lot(j * NX + i); },
    faceNo: (id) => solo ? Stage.lot(id >> 6)[id & 63] : Stage.faces()[id],
    facesAround(x, y) { const out = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) out.push(...Stage.lotOf(x + i * PLOT, y + j * PLOT)); return out; },
    facesNear(x, y) {
      if (solo) return Stage.lotOf(x, y);
      const st = Stage.current, list = Stage.faces();
      if (!st.faceBox) { st.faceBox = new Map(); for (const f of list) { const ax = Math.min(f.x, f.x + f.dx * f.long) - 50, bx = Math.max(f.x, f.x + f.dx * f.long) + 50, ay = Math.min(f.y, f.y + f.dy * f.long) - 50, by = Math.max(f.y, f.y + f.dy * f.long) + 50; for (let j = Math.floor(ay / 128); j <= Math.floor(by / 128); j++) for (let i = Math.floor(ax / 128); i <= Math.floor(bx / 128); i++) { const k = j * 999 + i; if (!st.faceBox.has(k)) st.faceBox.set(k, []); st.faceBox.get(k).push(f); } } }
      return st.faceBox.get(Math.floor(y / 128) * 999 + Math.floor(x / 128)) || none;
    },
    // (x, y) からいちばん近い、高さ z の面。far（50 まで）より遠ければ null
    faceAt(x, y, z, far) {
      let best = null, near_ = far;
      for (const f of Stage.facesNear(x, y)) {
        const px = x - f.x, py = y - f.y, d = px * f.nx + py * f.ny; if (d < -20 || d > near_ || z > f.top + 4 || z < f.low - 20) continue;
        const u = px * f.dx + py * f.dy; if (u < -3 || u > f.long + 3 || (f.edge && z > Stage.edgeTop(f, u) + 4)) continue;
        if (Math.abs(d) <= near_) { near_ = Math.abs(d); best = f; }
      }
      return best;
    },
    wallTop: ([x, y, w, h, top = WALL_H]) => Stage.ground(x + w / 2, y + h / 2) + top,
    DOCK: [null, { x: DOCK, y: H / 2 }, { x: W - DOCK, y: H / 2 }],   // 台の下の、陣地の入口
    // team の台の上か（r は体の半径）
    atHome: (team, x, y, r = 0) => { const h = Stage.current.homes[team]; return !!h && near(h, x, y, r); },
    plotOf: (x, y) => plotIn(Stage.current, x, y),   // サバイバルの、その場所の区画
    inPond: (x, y) => solo ? Stage.plotOf(x, y)[4].ponds.some(([px, py, r, no]) => (x - px) ** 2 + (y - py) ** 2 < r * r && !(no !== undefined && Stage.dry?.has(no)) && !step(Stage.current, x, y)) : Stage.current.ponds.some(([px, py, r]) => (x - px) ** 2 + (y - py) ** 2 < r * r),
    // ---- 使える構造物（画面とサーバーで、同じ計算）
    WORKS, GATE, BATH_R, SINK_R, dry: null, workAt: (x, y) => { if (!solo || Stage.beyond(x, y)) return null; const n = Stage.plotOf(x, y)[4].work; return n === undefined ? null : Stage.current.works[n]; },
    snowballs: (g) => [[g.cx, g.cy - 60], [g.cx, g.cy + 210]],
    ropes: ({ cx, cy }) => [[cx + 160, cy - 160, 236, cx + 290, cy + 290, 62], [cx - 160, cy + 160, 236, cx - 290, cy - 290, 62]],   // 木の上の村：[はじめ x, y, 高さ, 終わり x, y, 高さ]
    // R キーで使える所：[x, y, 半径, 高さ, 番号]
    stations(g) {
      const { kind, cx, cy } = g; return kind === "lift" ? [[cx - 730, cy - 222, 80, 0]] : kind === "mill" ? [[cx, cy + 95, 85, 0]] : kind === "cart" ? [[cx - 585, cy, 85, 0], [cx + 585, cy, 85, 0]] : kind === "cannon" ? [[cx, cy + 62, 95, 0]] : kind === "plant" ? [[cx, cy + 58, 75, 0]] : kind === "gate" ? [[cx + 304, cy + 62, 80, 0]] : kind === "crane" ? [[cx - 120, cy + 90, 70, 0], ...[RIDES.crane.at(g, 0, null)].map(([x, y, z]) => [x, y, 60, z])]
        : kind === "tree" ? Stage.ropes(g).map(([x, y], n) => [x, y, 62, 160, n]) : kind === "sink" ? [[cx, cy, SINK_R, 0]] : [];
    },
    get RIDES() { return RIDES; },
    // 呼びもどしの鐘。島に同じくらいの間かくでならぶ（計算と画面で、同じ場所になる）。[[x, y]]
    bells() {
      const st = Stage.current; if (st.bells) return st.bells; st.bells = []; const gap = Math.max(3, Math.round(NX / 5));
      for (let j = gap >> 1; j < NY; j += gap) for (let i = gap >> 1; i < NX; i += gap) {
        const cx = (i + 0.5) * PLOT, cy = (j + 0.5) * PLOT; for (let k = 0; k < 260; k++) { const a = k * 2.4, d = Math.sqrt(k) * 46, x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d), b = plotIn(st, x, y)[4]; if (shoreOf(st.coast, x, y) < 500 || indoors(x, y) || Stage.inWall(x, y, 130) || b.ponds.some(([u, v, r]) => Math.hypot(x - u, y - v) < r + 60) || b.chests.some(([u, v]) => Math.hypot(x - u, y - v) < 100) || b.gusts.some(([u, v]) => Math.hypot(x - u, y - v) < 130)) continue; st.bells.push([x, y]); break; }
      }
      return st.bells;
    },
    UPS_, MARKS, areaOf: (x, y) => Stage.current.areas[Stage.plotOf(x, y)[3]],   // サバイバルの、その場所の地域（名前・★）
    gustAt: (x, y) => Stage.plotOf(x, y)[4].gusts.find(([a, b]) => Math.hypot(a - x, b - y) < 40),   // ふき上げる風（ジャンプ台と、建物の横）。[x, y, 上がる高さ]
    indoors, houseWay, houseExit, plotNo: (k) => plotNo(Stage.current, k), FLOOR,
    // 高さ a と b の間に、床板があるか（爆発や、たれるしぶきが、下の階へ通りぬけないように）
    parted: (x, y, a, b) => !!solo && !!indoors(x, y)?.slabs.some((q) => inRect(q, x, y) && q[4] - 6 > Math.min(a, b) && q[4] - 6 < Math.max(a, b)),
    beyond: (x, y) => x < 0 || y < 0 || x > W || y > H,
    onFloor: (x, y) => solo ? !Stage.outside(x, y) : Stage.current.pieces.some(({ c, p }) => c ? (x - c[0]) ** 2 + (y - c[1]) ** 2 <= c[2] ** 2 : inPoly(p, x, y))
      && !Stage.current.holes.some(([hx, hy, r]) => (x - hx) ** 2 + (y - hy) ** 2 < r * r),
    // 床の外か。r は体の半径（まわり8か所で調べる）
    outside(x, y, r = 0) {
      if (solo) return !(x > 0 && y > 0 && x < W && y < H) || (Stage.plotOf(x, y)[2] === "shore" || Stage.plotOf(x, y)[2] === "sea" ? shoreOf(Stage.current.coast, x, y) < r : false);
      if (!Stage.onFloor(x, y)) return true;
      if (r) for (let i = 0; i < 8; i++) if (!Stage.onFloor(x + Math.cos(i * Math.PI / 4) * r, y + Math.sin(i * Math.PI / 4) * r)) return true;
      return false;
    },
    inWall: (x, y, r = 0) => Stage.outside(x, y, r) || wallsAt(x, y, r).some((w) => near(w, x, y, r) && !(w[6] > 40)) || (!!solo && !!indoors(x, y)?.flights.some((q) => !q[4] && inRect(q, x, y, r))),   // w[6]＝かべの下の高さ（出入り口や窓の上など）
    // 高さ z にいるとき、壁にぶつかるか（壁より上にいれば通れる）。弾(r=0)は床のない所も飛べる
    blocked: (x, y, z, r = 0) => (r ? Stage.outside(x, y, r) : Stage.beyond(x, y)) || wallsAt(x, y, r).some((w) => near(w, x, y, r) && z < topOf(w) - 4 && !(z + (r ? 38 : 0) < w[6])) || cliff(x, y, z, r) || (!!solo && boards(x, y, z, r)),
    // 高さ z の点が、壁や建物の中にあるか（床があるかは見ない）
    wallAt: (x, y, z, r = 0, thru = false) => wallsAt(x, y, r).some((w) => !(thru && (w[5] === "tree" || w[5] === "pine")) && near(w, x, y, r) && z < topOf(w) && !(z < w[6])) || (!!solo && boards(x, y, z, 0)) || (Stage.current.plats.length > 0 && step(Stage.current, x, y) > z),
    // 足をつける高さ（地面か、壁の上）
    support(x, y, z, r = 13) {
      let b = Stage.ground(x, y);
      if (Stage.current.plats.length && partAt(Stage.current, x, y)) for (const [i, j] of RING) { const h = step(Stage.current, x + i * r, y + j * r); if (h > b + 14 && z >= h - 4) b = h; }   // 段のはしに、体が少しでものっている
      for (const w of wallsAt(x, y, r)) if (near(w, x, y, r) && z >= topOf(w) - 4) b = Math.max(b, topOf(w));
      const h = solo && indoors(x, y); if (h) { for (const q of h.slabs) if (q[4] > b && z >= q[4] - 14 && inRect(q, x, y, 4)) b = q[4]; for (const q of h.flights) if (inRect(q, x, y)) { const t = stair(q, y); if (t > b && z >= t - 16) b = t; } }
      return b;
    },
    // コーンみこしの道：左の陣地から右の陣地まで、壁とトランポリンから離れて歩ける道。{ p: [[x, y], ...], long: 長さ }
    road() {
      const st = Stage.current; if (st.track) return st.track;
      const N = 26, C = W / N, R = H / N, mid = (k) => [k % C * N + 13, (k / C | 0) * N + 13], [from, to] = [1, 2].map((t) => (Stage.DOCK[t].y / N | 0) * C + (Stage.DOCK[t].x / N | 0));
      let best = null;                                         // すきまが広い道がいい。ただし、せまい道より2割以上遠回りになるならやめる
      for (const gap of [34, 46, 58, 70]) {
        const ok = new Uint8Array(C * R);
        for (let k = 0; k < ok.length; k++) { const [x, y] = mid(k); ok[k] = k === from || k === to || (!Stage.inWall(x, y, gap) && !cliff(x, y, Stage.step(x, y) + (st.plats.length ? 12 : 0), 30) && !Stage.inPond(x, y) && !st.pads.some(([px, py]) => Math.hypot(px - x, py - y) < 60)) ? 1 : 0; }
        const cost = new Float64Array(C * R).fill(Infinity), prev = new Int32Array(C * R).fill(-1); let edge = [from]; cost[from] = 0;
        while (edge.length) {                                  // 近い升から順に広げる（よくなる升がなくなるまで）
          const next = new Set();
          for (const k of edge) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
            const x = k % C + i, y = (k / C | 0) + j, n = y * C + x; if ((!i && !j) || x < 0 || y < 0 || x >= C || y >= R || !ok[n] || (st.plats.length && Math.abs(Stage.step(...mid(n)) - Stage.step(...mid(k))) > 24)) continue;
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
    // 武器ごとの弾の速さ v と重力 g。hold はまっすぐ飛ぶ秒数、rise と ahead はふりおろす弾が出る高さと前へのずれ（far より遠くへは飛ばない）、high は山なり。null はずっとまっすぐ
    BALL: { tip: { v: 420, g: 600 } },            // tip＝ストローの先から落ちる弾
    ARMS, LEGENDS, LEGEND,
    // 専用武器はチームでちがう（by の番号＝キャラの種類）
    sides, kindOf,
    arm: (id, team) => ARMS[id].by ? { ...ARMS[id], ...ARMS[id].by[kindOf(team)] } : ARMS[id],
    // 水平距離 d、高さの差 dz に当てるための上下の角度
    solve(d, dz, ball) {
      d = Math.max(d, 1);
      if (!ball?.g) return Math.atan2(dz, d);    // まっすぐ飛ぶもの
      const { v, g, high, hold = 0 } = ball;
      if (ball.rise) return Math.max(-1.35, Math.min(-Math.atan2(ball.rise + 18, ball.far - ball.ahead), Math.atan2(dz - ball.rise, Math.max(6, d - ball.ahead))));   // ふりおろし：いつも、ななめ下へまっすぐ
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
          const mega = [4, 5, 6, 8].includes(m.mode);                           // 10対10。計算が重いので、数をしぼる
          if (matches.size >= MATCHES) return no("many");
          if (mega && [...matches.values()].filter((x) => x.mega).length >= MEGAS) return no("mega");
          const solo = m.mode === 8 ? ([10, 20, 30, 40].includes(m.people) ? m.people : 10) : 0;   // サバイバルの人数。人数に合った広さの島になる
          const match = { id: String(nextId++), lock: clean(m.lock, 12), mega, game: makeGame(solo || mega) };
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
"./arena.js": function (module) { module.exports = (mega) => { const need = fresh(); need("./docs/stage.js").want = mega; return need("./game.js"); }; }
});
const need = fresh();
// ページの中の部屋。ページとは [つなぎ番号, 種類, 中身] でやりとりする（bundle.js が docs/local.js に入れる）
const game = need("./lobby.js")(), Up = need("./upgrades.js"), { ARMS, SUBS, CAST, CARDS, CARD_TOP, FUSE } = need("./docs/stage.js");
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
  p.cast = ids(v.cast, CAST); p.cards = ids(v.cards, CARDS); p.deck = {}; for (const id of p.cards) { const d = v.deck?.[id]; if (Array.isArray(d) && d.length === CARD_TOP && d.every((n) => Number.isInteger(n) && n >= 0 && n <= FUSE ** (CARD_TOP - 1)) && d.some(Boolean)) p.deck[id] = [...d]; } p.tools = ids(v.tools, ARMS); p.grow = {}; p.face = {}; p.form = {}; p.mods = {};
  CAST.forEach((c, id) => { const xp = v.grow?.[id]; if (Number.isSafeInteger(xp) && xp > 0) p.grow[id] = xp; Up.trade(p, { what: "form", id, n: v.form?.[id] }); });
  for (const kind of [1, 2, 3, 4]) if (CAST[v.face?.[kind]]?.kind === kind) Up.trade(p, { what: "face", id: v.face[kind] });
  ARMS.forEach((_, id) => Up.trade(p, { what: "mod", id, n: v.mods?.[id] })); Up.trade(p, { what: "hold", list: v.hold });
  if (Number.isSafeInteger(v.points) && v.points > 0) p.points = v.points;   // お休み中の買い物のため。本物の部屋は、あとで自分の記録でたしかめる
  return p;
}
let show = null;
onmessage = ({ data: [id, kind, text] }) => {
  if (kind === "show") {                                       // text＝[世界（10＝10人のサバイバル、true＝メガバトル、false＝ふつう）, ルール]
    const match = need("./arena.js")(text[0]); match.exhibit(text[1]); show = match.connect((t) => postMessage([id, t]));
    setInterval(() => { if (!match.info().play) postMessage([id, null]); }, 1000); return;
  }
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
