// 強化とポイント。買う・合体・つけるの計算と、強化の効き目
const { ARMS, SUBS, today, questsOf } = require("./docs/stage.js");
const QUEST = { one: 150, all: 150 };            // 今日のお題：1つできたとき、3つそろったときのポイント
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
// 試合が終わったときに、お題と記録をつける。できたお題のポイントもたす。end＝{ win, solo（人数）, place, half（半分より上か）, paint（ぬりのポイント） }
function tally(p, did, end, day = today()) {
  const d = p.day?.d === day ? p.day : p.day = { d: day, n: {}, got: [] }, put = (k, n) => { if (n > 0) d.n[k] = Math.round((d.n[k] || 0) + n); };
  put("play", 1); put("ko", did.ko); put("paint", end.paint); put("win", end.win ? 1 : 0); put("half", end.half ? 1 : 0); put("box", did.box); put("gift", did.gift); put("drive", did.drive); put("lord", did.lord); put("saved", (did.help || 0) + (did.bell || 0)); d.n.chain = Math.max(d.n.chain || 0, did.chain || 0);
  const r = p.rec ||= { games: 0, wins: 0, ko: 0, most: 0, chain: 0, solo: 0, place: {} }; r.games++; r.wins += end.win ? 1 : 0; r.ko += did.ko; r.most = Math.max(r.most, did.ko); r.chain = Math.max(r.chain, did.chain || 0);
  if (end.solo) { r.solo++; r.place[end.solo] = Math.min(r.place[end.solo] || 99, end.place); }
  const done = []; let bonus = 0; questsOf(day).forEach(([k, need, text], i) => { if (!d.got.includes(i) && (d.n[k] || 0) >= need) { d.got.push(i); done.push(text); bonus += QUEST.one; if (d.got.length === 3) bonus += QUEST.all; } });
  p.points += bonus; return { done, bonus, left: 3 - d.got.length };
}
module.exports = { tally, QUEST, canUse, buyArm, canSub, buySub, blank, boosts, buy, merge, equip, KINDS, NEED, SLOTS, PRICE };
