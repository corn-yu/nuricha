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
