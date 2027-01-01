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
    const w = c.wits || W, hp = clamp(c.hp / fullHp(c), 0, 1), weak = 1 - hp, tea = clamp(c.tea / 100, 0, 1), need = Math.max(weak, 1 - tea * 1.6), mine = armOf(c).range, fear = 1.35 - bold * 0.7, loud = (1 - s) * 0.3; if (!m.taste || now() > m.tasteAt) { m.taste = Array.from({ length: DIRS * FAR.length + 1 }, () => rand(-1, 1)); m.tasteAt = now() + 40; }   // 考えのかたより。へたなほど大きい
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
