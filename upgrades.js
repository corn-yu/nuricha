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
