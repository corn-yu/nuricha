// 強化とポイント。買う・合体・つけるの計算と、強化の効き目
const NEED = 30, SLOTS = 5, PRICE = 100;          // NEED 個で1つ上へ、つけられる数、Lv1 の値段
// 種類ごとの、Lv1 の効き目と上限。cap があるものは、上げるほど近づくが超えない（速くなりすぎて壊れないように）
const KINDS = {
  attack: { base: 0.03 }, hp: { base: 0.05 }, heal: { base: 0.08 }, sp: { base: 0.05 },
  speed: { base: 0.02, cap: 0.5 }, rate: { base: 0.025, cap: 0.8 }, tea: { base: 0.05, cap: 2 }, paint: { base: 0.02, cap: 0.5 },
};
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const power = (kind, lv) => KINDS[kind].base * lv * (lv + 1) / 2;   // Lv1=1倍、Lv2=3倍、Lv3=6倍…と、いくらでも伸びる
const blank = () => ({ points: 0, items: {}, equip: [] });          // items[種類][Lv-1] = 持っている数
const count = (p, kind, lv) => (own(p.items, kind) && p.items[kind][lv - 1]) || 0;

// つけている強化を合わせた倍率
function boosts(p) {
  const sum = {};
  for (const k in KINDS) sum[k] = 0;
  if (p) for (const [k, lv] of p.equip) sum[k] += power(k, lv);
  for (const k in KINDS) { const { cap } = KINDS[k]; sum[k] = 1 + (cap ? cap * (1 - Math.exp(-sum[k] / cap)) : sum[k]); }
  return sum;
}
const whole = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const fits = (p, equip) => equip.every(([k, lv]) => equip.filter((e) => e[0] === k && e[1] === lv).length <= count(p, k, lv));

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
  while (!fits(p, p.equip)) p.equip.splice(p.equip.findIndex((e) => e[0] === kind && e[1] === lv), 1);   // 使った分は外れる
  return true;
}
function equip(p, list) {
  if (!Array.isArray(list) || list.length > SLOTS) return false;
  if (!list.every((e) => Array.isArray(e) && own(KINDS, e[0]) && whole(e[1], 1, 1000)) || !fits(p, list)) return false;
  p.equip = list.map(([k, lv]) => [k, lv]);
  return true;
}
module.exports = { blank, boosts, buy, merge, equip, KINDS, NEED, SLOTS, PRICE };
