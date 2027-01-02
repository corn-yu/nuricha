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
