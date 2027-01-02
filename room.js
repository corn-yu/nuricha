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
