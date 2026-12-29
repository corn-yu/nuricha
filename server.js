// もちたぴ vs こーん ぬりあい 対戦サーバー（追加インストール不要：node server.js）
// 試合の計算はすべてサーバーで行う。画面へは SSE で配り、操作は POST で受け取る
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || "0.0.0.0";

const W = 1600, H = 1040, CELL = 8, COLS = W / CELL, ROWS = H / CELL;
const MATCH = 120, DT = 1 / 30;
const BASE = [null, { x: 70, y: H / 2 }, { x: W - 70, y: H / 2 }];
const WALLS = [
  [740,440,120,160], [320,200,160,48], [1120,792,160,48], [1120,200,160,48], [320,792,160,48],
  [560,320,48,140], [992,580,48,140], [760,120,80,80], [760,840,80,80], [250,480,48,80], [1302,480,48,80],
];
// 0 きゅうす / 1 めんぼう / 2 ストロー鉄砲 / 3 おたま / 4 キャラ専用（もちたぴ=もちもち砲、こーん=計算ふで）
const WEAPONS = 5;
const SP_NEED = 800;              // この升目ぶん塗ると SP がたまる
const EVENTS = ["rain", "meteor", "fever", "wipe"];

const owner = new Uint8Array(COLS * ROWS);
const clients = new Map();        // id -> { res, key, name, slot, input }
let state = "lobby", time = 0, shots = [], ops = [], fx = [], turrets = [], falls = [], result = null;
let event = null, eventTimes = [], lastEvent = "", nextId = 1, shotId = 1, tick = 0;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, a, b) => Number.isFinite(v) ? clamp(v, a, b) : 0;
const inWall = (x, y, r = 0) => x < r || y < r || x > W - r || y > H - r ||
  WALLS.some(([wx, wy, ww, wh]) => x > wx - r && x < wx + ww + r && y > wy - r && y < wy + wh + r);
const ownerAt = (x, y) => owner[clamp(y / CELL | 0, 0, ROWS - 1) * COLS + clamp(x / CELL | 0, 0, COLS - 1)];
const eventIs = (k) => event && event.kind === k;

// 8枠：0〜3 がもちたぴ(1)、4〜7 がこーん(2)。player が null なら CPU が動かす
const slots = Array.from({ length: 8 }, (_, n) => ({ team: n < 4 ? 1 : 2, i: n % 4, player: null, gauge: 0 }));
function respawn(c) {
  const p = c.player && clients.get(c.player);
  Object.assign(c, { x: BASE[c.team].x, y: BASE[c.team].y + (c.i - 1.5) * 46, hp: 100, tea: 100,
    weapon: p ? p.input.weapon : (c.i + (c.team - 1) * 2) % WEAPONS,
    cool: 0, dead: 0, dive: false, safe: 1.5, aim: c.team === 1 ? 0 : Math.PI,
    held: false, charge: 0, roll: 0, think: 0, goal: null, resting: false });
}
slots.forEach(respawn);

// by を渡すと、新しく自分の色にした分だけ SP がたまる
function paint(x, y, r, team, by) {
  const blobs = [[x, y, r]];
  for (let i = 0; i < 3; i++) {
    const a = rand(0, 7), d = r * rand(0.8, 1.2);
    blobs.push([x + Math.cos(a) * d, y + Math.sin(a) * d, r * rand(0.2, 0.4)]);
  }
  for (const [bx, by_, br] of blobs) {
    ops.push([Math.round(bx), Math.round(by_), Math.round(br), team]);
    for (let cy = Math.max(0, (by_ - br) / CELL | 0); cy <= Math.min(ROWS - 1, (by_ + br) / CELL | 0); cy++)
      for (let cx = Math.max(0, (bx - br) / CELL | 0); cx <= Math.min(COLS - 1, (bx + br) / CELL | 0); cx++) {
        if (Math.hypot(cx * CELL + 4 - bx, cy * CELL + 4 - by_) > br) continue;
        const k = cy * COLS + cx;
        if (by && owner[k] !== team) by.gauge = Math.min(SP_NEED, by.gauge + 1);
        owner[k] = team;
      }
  }
}

function send(res, msg) { res.write(`data: ${JSON.stringify(msg)}\n\n`); }
function broadcast(msg) { for (const c of clients.values()) send(c.res, msg); }

function start() {
  owner.fill(0); shots = []; ops = []; fx = []; turrets = []; falls = []; result = null; event = null;
  time = MATCH; state = "play";
  eventTimes = [rand(78, 90), rand(38, 50)];
  slots.forEach((c) => { respawn(c); c.gauge = 0; });
  broadcast({ type: "reset" });
  for (let t = 1; t <= 2; t++) paint(BASE[t].x, BASE[t].y, 60, t);
}

function ratio() {
  const n = [0, 0, 0];
  let total = 0;
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLS; x++) {
      if (inWall(x * CELL + 4, y * CELL + 4)) continue;
      total++; n[owner[y * COLS + x]]++;
    }
  return [n[1] / total * 100, n[2] / total * 100];
}
function finish() { result = ratio(); state = "result"; time = 0; event = null; }

// ---- とちゅうのイベント ----------------------------------------------------
function startEvent() {
  const list = EVENTS.filter((k) => k !== lastEvent);
  const kind = lastEvent = list[Math.random() * list.length | 0];
  event = { kind, t: kind === "meteor" || kind === "wipe" ? 6 : 12, next: 0 };
  if (kind === "meteor") {                                    // 巨大もちは、負けているチームの色で落ちる
    const r = ratio(), team = r[0] <= r[1] ? 1 : 2;
    for (let i = 0; i < 8; i++) falls.push({ x: rand(140, W - 140), y: rand(90, H - 90), t: 1.6 + i * 0.5, team });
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
      if (Math.abs(y * CELL + 4 - event.y) < 140) owner.fill(0, y * COLS, (y + 1) * COLS);
    fx.push(["wipe", Math.round(event.y), 140]);
  }
  if (event.t <= 0) event = null;
}

// ---- こうげき --------------------------------------------------------------
function damage(c, amount, team) {
  if (c.team === team || c.dead > 0 || c.safe > 0 || c.roll > 0) return false;
  c.hp -= amount;
  if (c.hp <= 0) {
    c.dead = 3; c.charge = 0; c.gauge = Math.floor(c.gauge * 0.6);
    paint(c.x, c.y, 55, team); fx.push(["splash", c.x | 0, c.y | 0, 45, team]);
  }
  return true;
}
function hurtTurrets(x, y, r, amount, team) {
  for (const t of turrets) if (t.team !== team && Math.hypot(t.x - x, t.y - y) < r + 14) t.hp -= amount;
}

// 玉を1つ出す。g があれば山なりに飛ぶ
function shoot(c, o, by) {
  const a = c.aim + rand(-o.spread, o.spread), sp = o.speed * rand(0.93, 1.07);
  shots.push({ id: shotId++, x: c.x, y: c.y, z: 18, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: o.vz || 0, g: o.g || 0,
    life: o.life, dmg: o.dmg, paint: o.paint, trail: o.trail || 0, t: 0, blast: o.blast || 0, size: o.size, team: c.team, by });
}

function beam(c) {                                             // ストロー鉄砲：ためた分だけ遠く・強く
  const p = c.charge, len = 150 + 310 * p, dx = Math.cos(c.aim), dy = Math.sin(c.aim);
  const hit = new Set();
  let x = c.x, y = c.y;
  for (let d = 14; d <= len; d += 8) {
    const nx = c.x + dx * d, ny = c.y + dy * d;
    if (inWall(nx, ny)) break;
    x = nx; y = ny;
    if (d % 16 < 8) paint(x, y, 9 + 7 * p, c.team, c);
    for (const o of slots) if (!hit.has(o) && Math.hypot(o.x - x, o.y - y) < 18 && damage(o, 35 + 70 * p, c.team)) hit.add(o);
    hurtTurrets(x, y, 4, 8, c.team);
  }
  fx.push(["beam", c.x | 0, c.y | 0, x | 0, y | 0, c.team]);
}

function brush(c) {                                            // 計算ふで：広い扇をなぎはらう
  for (let r = 30; r <= 130; r += 25)
    for (let k = -1.2; k <= 1.21; k += 24 / r) {
      const x = c.x + Math.cos(c.aim + k) * r, y = c.y + Math.sin(c.aim + k) * r;
      if (!inWall(x, y)) paint(x, y, 15, c.team, c);
    }
  const inFan = (o) => Math.hypot(o.x - c.x, o.y - c.y) < 140 &&
    Math.cos(Math.atan2(o.y - c.y, o.x - c.x) - c.aim) > Math.cos(1.25);
  for (const o of slots) if (inFan(o)) damage(o, 55, c.team);
  for (const t of turrets) if (t.team !== c.team && inFan(t)) t.hp -= 55;
  fx.push(["sweep", c.x | 0, c.y | 0, +c.aim.toFixed(2), c.team]);
}

// 武器ごとの動き。held=ボタンを押している / moving=動いている
function weapon(c, held, moving) {
  const pressed = held && !c.held;
  c.held = held;
  if (c.dive) { c.charge = 0; return; }
  const free = eventIs("rain");                                // エネルギーの雨のあいだは使いほうだい
  const can = (cost) => c.cool <= 0 && (free || c.tea >= cost);
  const use = (cost, cool) => { if (!free) c.tea -= cost; c.cool = cool; };
  if (c.weapon === 0) {
    if (held && can(2)) { use(2, 0.11); shoot(c, { spread: 0.09, speed: 470, life: 0.43, dmg: 24, paint: 22, trail: 9, size: 6 }, c); }
  } else if (c.weapon === 1) {
    if (pressed && can(8)) {                                   // ふりおろし
      use(8, 0.55);
      for (let i = -2; i <= 2; i++) shoot({ ...c, aim: c.aim + i * 0.2 }, { spread: 0.04, speed: 380, life: 0.27, dmg: 34, paint: 18, size: 5 }, c);
    } else if (held && moving && c.tea > 1) {                  // ころがす
      if (!free) c.tea -= 9 * DT;
      const fx_ = c.x + Math.cos(c.aim) * 20, fy = c.y + Math.sin(c.aim) * 20;
      for (const k of [-18, 0, 18]) {
        const px = fx_ - Math.sin(c.aim) * k, py = fy + Math.cos(c.aim) * k;
        if (!inWall(px, py)) paint(px, py, 15, c.team, c);
      }
      for (const o of slots) if (Math.hypot(o.x - fx_, o.y - fy) < 28) damage(o, 250 * DT, c.team);
      hurtTurrets(fx_, fy, 14, 250 * DT, c.team);
    }
  } else if (c.weapon === 2) {
    if (held && can(6)) c.charge = Math.min(1, c.charge + DT);
    else if (!held && c.charge > 0) {
      if (c.charge > 0.15) { use(Math.min(c.tea, 6 + 12 * c.charge), 0.25); beam(c); }
      c.charge = 0;
    }
  } else if (c.weapon === 3) {
    if (held && can(8)) {
      use(8, 0.6);
      for (const k of [-0.1, 0.1]) shoot({ ...c, aim: c.aim + k }, { spread: 0.03, speed: 290, vz: 190, g: 620, life: 2, dmg: 52, paint: 34, size: 9 }, c);
    }
  } else if (c.team === 1) {                                   // もちもち砲：大きく爆発する
    if (held && can(30)) { use(30, 1.2); shoot(c, { spread: 0.01, speed: 280, vz: 250, g: 600, life: 2, dmg: 0, paint: 0, blast: 95, size: 17 }, c); }
  } else if (held && can(14)) {
    use(14, 0.5); brush(c);
  }
}

// ---- SP --------------------------------------------------------------------
function special(c) {
  if (c.gauge < SP_NEED) return;
  c.gauge = 0; c.tea = 100; c.charge = 0; c.dive = false;
  if (c.team === 1) c.roll = 4.5;                              // もちんもちんコロコロ
  else turrets.push({ x: c.x, y: c.y, hp: 120, t: 9, cool: 0, aim: c.aim, team: 2, by: c });   // 計算された機械
  fx.push(["sp", c.x | 0, c.y | 0, c.team]);
}

function updateTurrets() {
  for (const t of turrets) {
    t.t -= DT; t.cool -= DT;
    let foe = null, best = 290;
    for (const o of slots) {
      if (o.team === t.team || o.dead > 0 || o.safe > 0) continue;
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      if (d < best) { foe = o; best = d; }
    }
    t.aim = foe ? Math.atan2(foe.y - t.y, foe.x - t.x) : t.aim + 2.6 * DT;
    if (t.cool <= 0) {                                          // 敵との距離を計算して、ぴったり届くように撃つ
      t.cool = 0.13;
      const reach = foe ? best : rand(60, 250);
      shoot(t, { spread: foe ? 0.05 : 0.15, speed: 500, life: reach / 500 + 0.05, dmg: 17, paint: 24, trail: 8, size: 6 }, null);
    }
  }
  turrets = turrets.filter((t) => t.t > 0 && t.hp > 0);
}

function explode(s, x, y) {
  paint(x, y, s.blast, s.team, s.by);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + rand(-0.2, 0.2), d = s.blast * rand(1, 1.25);
    paint(x + Math.cos(a) * d, y + Math.sin(a) * d, rand(14, 24), s.team, s.by);
  }
  for (const o of slots) {
    const d = Math.hypot(o.x - x, o.y - y);
    if (d < s.blast + 10) damage(o, d < 55 ? 110 : 55, s.team);
  }
  hurtTurrets(x, y, s.blast, 110, s.team);
  fx.push(["boom", x | 0, y | 0, s.blast, s.team]);
}

function move(c, dx, dy) {
  const f = ownerAt(c.x, c.y);
  let sp = c.dive && f === c.team ? 310 : 185;
  if (c.weapon === 1 && c.held) sp = 205;
  if (c.weapon === 2 && c.charge > 0) sp = 115;
  if (c.weapon === 4 && c.team === 1) sp *= 0.88;
  if (f && f !== c.team) sp = 85;
  if (c.roll > 0) sp = 310;
  if (eventIs("fever")) sp *= 1.6;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) return false;
  const k = sp * DT / Math.max(1, len);
  if (!inWall(c.x + dx * k, c.y, 13)) c.x += dx * k;
  if (!inWall(c.x, c.y + dy * k, 13)) c.y += dy * k;
  return true;
}

function rolling(c) {
  c.roll -= DT; c.held = false;
  paint(c.x, c.y, 42, c.team);
  for (const o of slots) if (o.team !== c.team && Math.hypot(o.x - c.x, o.y - c.y) < 40) damage(o, 110, c.team);
  hurtTurrets(c.x, c.y, 30, 200 * DT, c.team);
}

// CPU：射程に敵がいれば戦い、いなければ塗られていない場所へ向かう
const RANGE = [190, 110, 380, 170, 230];
function cpu(c) {
  const range = c.weapon === 4 && c.team === 2 ? 130 : RANGE[c.weapon];
  let foe = null, foeD = range + 30;
  for (const o of slots) {
    if (o.team === c.team || o.dead > 0 || (o.dive && ownerAt(o.x, o.y) === o.team)) continue;
    const d = Math.hypot(o.x - c.x, o.y - c.y);
    if (d < foeD) { foe = o; foeD = d; }
  }
  c.think -= DT;
  if (c.think <= 0 || !c.goal || Math.hypot(c.goal.x - c.x, c.goal.y - c.y) < 30) {
    c.think = rand(1, 2.5);
    for (let n = 0; n < 20; n++) {
      c.goal = { x: rand(30, W - 30), y: rand(30, H - 30) };
      if (!inWall(c.goal.x, c.goal.y, 16) && ownerAt(c.goal.x, c.goal.y) !== c.team) break;
    }
  }
  if (c.gauge >= SP_NEED && (foe || Math.random() < 0.01)) special(c);
  if (c.tea < (c.weapon === 4 ? 30 : 8)) c.resting = true;
  if (c.tea > 75) c.resting = false;
  const tx = foe ? foe.x : c.goal.x, ty = foe ? foe.y : c.goal.y;
  const sway = c.weapon === 0 ? Math.sin(time * 7 + c.i * 2) * 0.6 : 0;
  c.aim = Math.atan2(ty - c.y, tx - c.x) + (foe ? rand(-0.12, 0.12) : sway);
  c.dive = c.resting && c.roll <= 0 && ownerAt(c.x, c.y) === c.team;
  let dx = tx - c.x, dy = ty - c.y;
  if (c.resting && !c.dive) { dx = BASE[c.team].x - c.x; dy = BASE[c.team].y - c.y; }
  const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
  if (inWall(c.x + dx * 26, c.y + dy * 26, 13)) [dx, dy] = c.i % 2 ? [-dy, dx] : [dy, -dx];
  const moving = move(c, dx, dy);
  if (c.roll > 0) return rolling(c);
  let held = !c.resting;
  if (c.weapon === 2) held = held && c.charge < 0.9;           // たまったら撃つ
  if (c.weapon === 1 && foe && c.cool <= 0 && foeD < 100) c.held = false;
  weapon(c, held, moving);
}

function human(c, input) {
  c.aim = input.aim;
  c.dive = input.dive && c.roll <= 0;
  if (input.sp) special(c);
  const moving = move(c, input.dx, input.dy);
  if (c.roll > 0) return rolling(c);
  weapon(c, input.shoot, moving);
}

function update() {
  time -= DT;
  if (time <= 0) return finish();
  updateEvent();
  for (const c of slots) {
    if (c.dead > 0) { c.dead -= DT; if (c.dead <= 0) respawn(c); continue; }
    c.cool -= DT; c.safe -= DT;
    const p = c.player && clients.get(c.player);
    p ? human(c, p.input) : cpu(c);
    const f = ownerAt(c.x, c.y);
    c.tea = eventIs("rain") ? 100 : Math.min(100, c.tea + DT * (c.dive && f === c.team ? 55 : 6));
    if (f && f !== c.team && c.safe <= 0 && c.roll <= 0) c.hp = Math.max(25, c.hp - DT * 12);
    else c.hp = Math.min(100, c.hp + DT * (c.dive || eventIs("rain") ? 50 : 15));
  }
  updateTurrets();
  falls = falls.filter((m) => {
    m.t -= DT;
    if (m.t > 0) return true;
    explode({ blast: 90, team: m.team }, m.x, m.y);
    return false;
  });
  shots = shots.filter((s) => {
    s.life -= DT; s.t -= DT; s.vz -= s.g * DT;
    const px = s.x, py = s.y;
    s.x += s.vx * DT; s.y += s.vy * DT; s.z += s.vz * DT;
    const hitWall = inWall(s.x, s.y) && (s.z < 45 || s.x < 0 || s.y < 0 || s.x > W || s.y > H);
    const land = hitWall || s.z <= 0 || s.life <= 0;
    const lx = hitWall ? px : s.x, ly = hitWall ? py : s.y;
    if (!land && s.trail && s.t <= 0) { s.t = 0.07; paint(s.x, s.y, s.trail, s.team, s.by); }
    const target = slots.find((c) => c.team !== s.team && c.dead <= 0 && c.safe <= 0 && c.roll <= 0 && s.z < 40 &&
      Math.hypot(c.x - s.x, c.y - s.y) < 13 + s.size);
    const machine = s.z < 40 && turrets.find((t) => t.team !== s.team && Math.hypot(t.x - s.x, t.y - s.y) < 14 + s.size);
    if (s.blast) {
      if (!land && !target && !machine) return true;
      explode(s, lx, ly);
      return false;
    }
    if (target) { damage(target, s.dmg, s.team); paint(s.x, s.y, 14, s.team, s.by); return false; }
    if (machine) { machine.hp -= s.dmg; return false; }
    if (!land) return true;
    paint(lx, ly, s.paint, s.team, s.by);
    if (s.g) {                                                 // おたま：着地でもはねる
      for (const o of slots) if (Math.hypot(o.x - lx, o.y - ly) < 36) damage(o, s.dmg * 0.6, s.team);
      fx.push(["splash", lx | 0, ly | 0, s.paint, s.team]);
    }
    return false;
  });
}

function snapshot() {
  return {
    type: "s", state, time, result,
    event: event && [event.kind, Math.ceil(event.t), Math.round(event.y || 0), event.done ? 1 : 0],
    chars: slots.map((c) => {
      const p = c.player && clients.get(c.player);
      return [Math.round(c.x), Math.round(c.y), +c.aim.toFixed(2), Math.ceil(c.dead),
        c.dive && ownerAt(c.x, c.y) === c.team ? 1 : 0, c.safe > 0 ? 1 : 0, Math.round(c.tea), p ? p.name : "",
        c.weapon, +c.charge.toFixed(2), c.weapon === 1 && c.held ? 1 : 0, Math.round(c.hp),
        +(c.gauge / SP_NEED).toFixed(2), c.roll > 0 ? 1 : 0];
    }),
    shots: shots.map((s) => [s.id, Math.round(s.x), Math.round(s.y), Math.round(s.z), s.size, s.team]),
    turrets: turrets.map((t) => [Math.round(t.x), Math.round(t.y), +t.aim.toFixed(2)]),
    falls: falls.map((m) => [Math.round(m.x), Math.round(m.y), +m.t.toFixed(2), m.team]),
  };
}

setInterval(() => {
  if (state === "play") update();
  if (++tick % 2) return;                       // 配信は1秒に15回
  if (fx.some((e) => e[0] === "wipe")) { broadcast({ type: "fx", events: fx.filter((e) => e[0] === "wipe") }); fx = fx.filter((e) => e[0] !== "wipe"); }
  if (ops.length) { broadcast({ type: "paint", ops }); ops = []; }
  if (fx.length) { broadcast({ type: "fx", events: fx }); fx = []; }
  broadcast(snapshot());
}, DT * 1000);

// 人数が少ないチームの空き枠に入る。空きがなければ観戦
function takeSlot(id) {
  const humans = (t) => slots.filter((c) => c.team === t && c.player).length;
  const team = humans(1) <= humans(2) ? 1 : 2;
  const slot = slots.find((c) => c.team === team && !c.player) || slots.find((c) => !c.player);
  if (!slot) return -1;
  slot.player = id;
  return slots.indexOf(slot);
}

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return fs.createReadStream(path.join(__dirname, "index.html")).pipe(res);
  }
  if (req.method === "GET" && url.pathname === "/events") {
    const id = String(nextId++), key = crypto.randomUUID();
    const name = (url.searchParams.get("name") || "").slice(0, 8) || "ゲスト" + id;
    const weaponNo = Math.floor(num(Number(url.searchParams.get("weapon")), 0, WEAPONS - 1));
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    const client = { res, key, name, slot: -1, input: { dx: 0, dy: 0, aim: 0, shoot: false, dive: false, sp: false, weapon: weaponNo } };
    clients.set(id, client);
    client.slot = takeSlot(id);
    if (client.slot >= 0) {
      const c = slots[client.slot];
      client.input.aim = c.aim;
      c.weapon = weaponNo; c.charge = 0;
    }
    send(res, { type: "hello", id, key, slot: client.slot });
    send(res, { type: "grid", grid: owner.join("") });
    req.on("close", () => {
      clients.delete(id);
      if (client.slot >= 0) slots[client.slot].player = null;   // 抜けた枠は CPU が引き継ぐ
      if (!clients.size) state = "lobby";
    });
    return;
  }
  if (req.method === "POST" && (url.pathname === "/input" || url.pathname === "/start")) {
    let body = "";
    req.on("data", (d) => { body += d; if (body.length > 500) req.destroy(); });
    req.on("end", () => {
      let m;
      try { m = JSON.parse(body); } catch { res.writeHead(400); return res.end(); }
      const c = m && clients.get(String(m.id));
      if (!c || c.key !== m.key) { res.writeHead(403); return res.end(); }
      if (url.pathname === "/start") { if (state !== "play" && c.slot >= 0) start(); }
      else {
        c.input = { dx: num(m.dx, -1, 1), dy: num(m.dy, -1, 1), aim: num(m.aim, -7, 7), shoot: !!m.shoot, dive: !!m.dive,
          sp: !!m.sp, weapon: Math.floor(num(m.weapon, 0, WEAPONS - 1)) };
        // 試合中の持ちかえは、次に出てくるときから
        if (state !== "play" && c.slot >= 0) slots[c.slot].weapon = c.input.weapon;
      }
      res.writeHead(204); res.end();
    });
    return;
  }
  res.writeHead(404); res.end();
}).listen(PORT, HOST, () => {
  console.log(`この PC で遊ぶ: http://localhost:${PORT}`);
  if (HOST !== "0.0.0.0") return;
  for (const list of Object.values(os.networkInterfaces()))
    for (const n of list) if (n.family === "IPv4" && !n.internal) console.log(`同じ Wi-Fi の人: http://${n.address}:${PORT}`);
});
