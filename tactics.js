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
