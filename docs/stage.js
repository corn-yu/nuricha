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
  const LANDMARKS = ["clock", "windmill", "yagura", "rocket"], CELLS = { 10: [7, 6], 20: [9, 8], 30: [11, 9], 40: [12, 11] }, PLOT = 624;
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
  const PLOTS = {
    house: { walls: [[60, 90, 360, 20, 110, "room"], [60, 370, 130, 20, 110, "room"], [290, 370, 130, 20, 110, "room"], [60, 110, 20, 90, 110, "room"], [60, 290, 20, 80, 110, "room"], [400, 110, 20, 260, 110, "room"], [230, 110, 20, 110, 110, "room"], [110, 160, 50, 40], [310, 170, 50, 44]], chests: [[130, 320], [330, 290]] },
    shops: { walls: [[50, 60, 180, 100, 130, "shop"], [265, 60, 180, 100, 130, "shop"], [80, 310, 150, 80, 95, "stall"], [310, 320, 90, 90, 105, "kiosk"], [60, 215, 90, 40]], chests: [[250, 215], [430, 450]] },
    farm: { walls: [[40, 60, 300, 56, 120, "corn"], [40, 190, 300, 56, 120, "corn"], [40, 320, 230, 56, 120, "corn"], [345, 330, 130, 130, 150, "barn"], [395, 60, 80, 80, 230, "silo"], [60, 420, 80, 50]], chests: [[190, 153], [180, 283]] },
    yard: { walls: [[50, 50, 200, 84, 85, "container"], [50, 134, 200, 84, 170, "container"], [340, 50, 84, 200, 85, "container"], [280, 340, 180, 84, 170, "container"], [60, 320, 84, 140, 85, "container"], [190, 300, 50, 50]], chests: [[290, 180], [210, 430]] },
    lodge: { walls: [[140, 120, 210, 150, 130, "lodge"], [50, 60, 46, 46, 210, "pine"], [410, 60, 46, 46, 210, "pine"], [60, 390, 46, 46, 210, "pine"], [400, 330, 46, 46, 210, "pine"], [190, 390, 90, 40]], chests: [[245, 320], [90, 250]] },
    shrine: { walls: [[165, 110, 160, 90, 150, "hall"], [35, 40, 50, 50, 240, "tree"], [420, 380, 50, 50, 240, "tree"], [420, 60, 50, 50, 240, "tree"], [60, 400, 64, 40]], plats: [[100, 80, 290, 240, 60]], ramps: [[190, 320, 110, 110, 60, 0, 1]], chests: [[245, 260], [440, 300]] },
    school: { walls: [[60, 80, 20, 300, 110, "room"], [80, 80, 340, 20, 110, "room"], [80, 250, 100, 20, 110, "room"], [270, 250, 150, 20, 110, "room"], [420, 80, 20, 100, 110, "room"], [170, 340, 170, 40, 110, "locker"], [130, 140, 50, 36], [230, 140, 50, 36], [330, 140, 50, 36]], chests: [[330, 210], [120, 330]] },
    base: { walls: [[50, 60, 160, 160, 150, "dome"], [290, 70, 180, 100, 120, "module"], [70, 300, 100, 160, 120, "module"], [290, 260, 110, 50], [290, 390, 110, 50]], chests: [[250, 215], [440, 350]] },
    lookout: { plats: [[130, 140, 200, 200, 95]], ramps: [[330, 190, 130, 100, 95, 0, 0]], walls: [[50, 50, 64, 64], [400, 380, 64, 64], [200, 390, 150, 64, 85, "container"]], chests: [[180, 190], [80, 300]] },
    works: { walls: [[50, 50, 130, 130, 210, "tank"], [240, 60, 220, 110, 120, "press"], [60, 260, 100, 200, 130, "cutter"], [400, 390, 56, 56], [340, 410, 56, 56]], belts: [[210, 270, 230, 84, 120, 0]], chests: [[420, 215], [230, 420]] },
    park: { ponds: [[247, 247, 85]], walls: [[50, 50, 50, 50, 240, "tree"], [400, 60, 50, 50, 240, "tree"], [60, 390, 50, 50, 240, "tree"], [390, 400, 50, 50, 240, "tree"], [200, 70, 90, 40], [200, 385, 90, 40]], chests: [[90, 247], [410, 250]] },
    tower: { plats: [{ c: [247, 247, 150, 60] }], ramps: [[30, 202, 90, 90, 0, 60, 0], [375, 202, 90, 90, 60, 0, 0]], walls: [[197, 197, 100, 100, 270, "landmark"], [60, 60, 60, 60], [380, 390, 60, 60]], chests: [[247, 340], [247, 150]] },
  };
  function island(seed, name, sky, sea, nx, ny) {
    const dice = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const w = nx * PLOT, h = ny * PLOT, st = { name, note: "", look: "island", sky, sea, floor: "#a9c987", dot: "#97b875", wall: "#c9a27a", edge: "#d9c79a", pond: "#5aa7d8", homes: [], pieces: [{ p: [[0, 0], [w, 0], [w, h], [0, h]] }], holes: [], walls: [], hills: [], decks: [], zones: [], plats: [], ramps: [], ponds: [], belts: [], pads: [], chests: [], spawns: [], plots: [] };
    const kinds = Object.keys(PLOTS).filter((k) => k !== "tower"); let deck = [], mark = Math.floor(dice() * 4);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!deck.length) deck = kinds.map((k) => [dice(), k]).sort((a, b) => a[0] - b[0]).map((q) => q[1]);   // 同じ場所ばかりにならないように、ひととおり出してから、また混ぜる
      const mid = i === nx >> 1 && j === ny >> 1, far = (i * 7 + j * 11) % 13 === 5, kind = mid || far ? "tower" : deck.pop(), P = PLOTS[kind], fx = dice() < 0.5, fy = dice() < 0.5, ox = i * PLOT + 65, oy = j * PLOT + 65, L = 494;
      const box = ([x, y, a, b, ...z]) => [ox + (fx ? L - x - a : x), oy + (fy ? L - y - b : y), a, b, ...z], dot = ([x, y, ...z]) => [ox + (fx ? L - x : x), oy + (fy ? L - y : y), ...z];
      st.plots.push([i * PLOT, j * PLOT, kind]);
      for (const q of P.walls || []) { const r = box(q); if (r[5] === "landmark") r[5] = LANDMARKS[mark++ % 4]; st.walls.push(r); }
      for (const q of P.plats || []) st.plats.push(q.c ? { c: dot(q.c) } : box(q));
      for (const q of P.ramps || []) { const r = box(q), way = q[6]; r[6] = way % 2 === 0 && fx ? 2 - way : way % 2 === 1 && fy ? 4 - way : way; if (r[6] !== way) { /* 向きが逆なら、のぼりも逆 */ } st.ramps.push(r); }
      for (const q of P.ponds || []) st.ponds.push(dot(q));
      for (const q of P.belts || []) { const r = box(q); if (fx) r[4] = -r[4]; if (fy) r[5] = -r[5]; st.belts.push(r); }
      for (const q of P.chests) st.chests.push(dot(q));
      if (i && j) st.spawns.push([i * PLOT, j * PLOT]);
      if (i && (i + j) % 2) st.spawns.push([i * PLOT, j * PLOT + PLOT / 2]);
    }
    return st;
  }
  if (solo) list.splice(0, list.length, island(solo * 31 + 7, "もちもち島 あさ", "#cfeaff", "#3f94bd", NX, NY), island(solo * 57 + 3, "もちもち島 ゆうがた", "#ffd2a8", "#b86f5e", NX, NY), island(solo * 91 + 5, "もちもち島 よる", "#262a57", "#1d3357", NX, NY));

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
  // はっきりした段とスロープの高さ。何もなければ 0
  // 近くに段のない所が多いので、床を 64 ごとの升に分けて、升の中（まわり 32 まで）にある段だけを調べる
  const PART = 64, PX = Math.ceil(W / PART), PY = Math.ceil(H / PART), parts = (all) => {
    const out = Array.from({ length: PX * PY }, () => null);
    for (const q of all) { const [x, y, w, h] = q.c ? [q.c[0] - q.c[2], q.c[1] - q.c[2], q.c[2] * 2, q.c[2] * 2] : q; for (let j = Math.max(0, Math.floor((y - 32) / PART)); j <= Math.min(PY - 1, Math.floor((y + h + 32) / PART)); j++) for (let i = Math.max(0, Math.floor((x - 32) / PART)); i <= Math.min(PX - 1, Math.floor((x + w + 32) / PART)); i++) (out[j * PX + i] ||= []).push(q); }
    return out;
  };
  const partAt = (st, x, y) => x < 0 || y < 0 || x >= W || y >= H ? null : (st.parts ||= parts([...st.plats, ...st.ramps]))[(y / PART | 0) * PX + (x / PART | 0)];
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
  // parry＝ふってからこの秒数の間、とどく所に来た弾をはね返す
  const ARMS = [
    { kind: 0, name: "バシャバシャ", about: "連射しやすい基本の武器", ball: fast(1.5, { v: 660, g: 900, hold: 0.42 }), cost: 3, cool: 0.11, spread: 0.07, dmg: 24, paint: 22, trail: 9, size: 6, fan: [0], range: 190 },
    { kind: 1, name: "めんぼう", about: "ころがして太く塗る。ふりおろしも", ball: fast(1.5, { v: 480, g: 900, hold: 0.6, rise: 56, ahead: 14, far: 180 }), cost: 8, cool: 0.55, spread: 0.04, dmg: 34, paint: 15, trail: 4.5, size: 5, fan: [-0.4, -0.2, 0, 0.2, 0.4], wide: [-13, 0, 13], touch: 28, press: 250, crush: 62, eat: 9, run: 205, range: 110 },
    { kind: 2, name: "ストロー鉄砲", about: "長押しでためて、遠くを撃つ", ball: null, len: [180, 340], power: [38, 72], speed: 1.15, thrift: 0.75, range: 380 },
    { kind: 3, name: "おたま", about: "山なりに飛ぶ大つぶを3つ。落ちた所でもはねる", ball: splash, cost: 6, cool: 0.6, spread: 0.03, dmg: 52, paint: 34, trail: 8, size: 9, fan: [-0.15, 0, 0.15], range: 170 },
    { kind: 4, name: "専用武器", about: "もちたぴ：大爆発のもちもち砲／こーん：広い計算ふで。ふった方向に来た弾をはね返す", by: [null,
      { name: "もちもち砲", ball: { ...cannon, blast: 80 }, cost: 35, cool: 1.35, range: 230 },
      { name: "計算ふで", ball: null, reach: 105, half: 0.9, dmg: 42, cost: 12, cool: 0.55, range: 105, parry: 0.25 }] },
    { kind: 2, price: 2000, name: "スコープストロー", about: "ためると画面が拡大。射程がとても長いけど、ためるのはゆっくり", from: "ストロー鉄砲", ball: null, len: [280, 760], power: [30, 80], speed: 0.85, scope: true, range: 700 },
    { kind: 0, price: 1000, name: "シャワーバシャ", about: "こまかい弾をまきちらして、すごい速さで塗る。1発は弱い", from: "バシャバシャ", ball: fast(1.5, { v: 580, g: 900, hold: 0.38 }), cost: 1.5, cool: 0.07, spread: 0.2, dmg: 13, paint: 20, trail: 9, size: 5, fan: [0], range: 150 },
    { kind: 0, price: 1500, name: "みつまたバシャ", about: "3方向に同時に撃つ。近くで全部当てると強い", from: "バシャバシャ", ball: fast(1.5, { v: 620, g: 900, hold: 0.36 }), cost: 7, cool: 0.32, spread: 0.02, dmg: 22, paint: 20, trail: 8, size: 6, fan: [-0.16, 0, 0.16], range: 150 },
    { kind: 1, price: 1500, name: "でかめんぼう", about: "塗るはばが約2倍。でも足がおそく、ふりおろしもゆっくり", from: "めんぼう", ball: fast(1.5, { v: 500, g: 900, hold: 0.6, rise: 56, ahead: 14, far: 195 }), cost: 12, cool: 0.85, spread: 0.04, dmg: 44, paint: 17, trail: 5, size: 7, fan: [-0.5, -0.25, 0, 0.25, 0.5], wide: [-30, -15, 0, 15, 30], touch: 42, press: 300, crush: 62, eat: 13, run: 165, range: 110 },
    { kind: 3, price: 2000, name: "ぴょんぴょんおたま", about: "床で何回でもはねて、塗りながら進む。何かに当たるか、落ちると止まる", from: "おたま", ball: fast(1.35, { v: 300, g: 620, high: false }), cost: 8, cool: 0.45, spread: 0.03, dmg: 46, paint: 30, size: 9, fan: [0], bounce: true, range: 150 },
    { kind: 4, price: 3000, name: "専用武器・改", about: "もちたぴ：分裂するもち砲／こーん：まわり全部をなぎはらい、来た弾もはね返すふで", from: "専用武器", by: [null,
      { name: "ぶんれつもち砲", ball: { ...cannon, blast: 58 }, split: 3, cost: 38, cool: 1.35, range: 230 },
      { name: "ぐるぐる計算ふで", ball: null, reach: 82, half: Math.PI, dmg: 38, cost: 14, cool: 0.6, range: 78, parry: 0.25 }] },
    // back＝もどり始めるまでの秒 / spin＝撃ち続けると速くなる / home＝敵の方へ曲がる速さ / burst＝空ではじける数 / pound＝たたく広さ
    { kind: 2, price: 1800, name: "はやうちストロー", about: "すぐにたまるストロー。遠くへは届かないけど、つぎつぎ撃てる", from: "ストロー鉄砲", ball: null, len: [150, 150], power: [26, 34], speed: 2.6, thrift: 0.5, range: 260 },
    { kind: 0, price: 2500, name: "せんべいブーメラン", about: "まっすぐ飛んで、手元にもどってくる。行きと帰りの2回当たり、敵をつらぬく", ball: fast(2, { v: 400, g: 0 }), back: 0.25, len: [200, 0], cost: 8, cool: 0.62, spread: 0.01, dmg: 40, paint: 26, trail: 34, size: 9, fan: [0], range: 170 },
    { kind: 0, price: 2500, name: "ぽんぽんガトリング", about: "撃ち続けると、どんどん連射が速くなる。撃っている間は足がおそい", ball: fast(1.5, { v: 680, g: 900, hold: 0.42 }), spin: 1.3, cost: 1.7, cool: 0.065, spread: 0.1, dmg: 15, paint: 20, trail: 9, size: 6, fan: [0], range: 200 },
    { kind: 0, price: 3000, name: "おっかけだんご", about: "近くの敵の方へ曲がって飛ぶ。1発は弱い", ball: fast(1.5, { v: 340, g: 500, hold: 0.6 }), home: 3, cost: 5, cool: 0.24, spread: 0.05, dmg: 31, paint: 27, trail: 12, size: 8, fan: [0], range: 200 },
    { kind: 3, price: 3000, name: "はなびづつ", about: "ねらった所の空ではじけて、まわりに火花がふりそそぐ。広く塗れる", ball: fast(1.35, { v: 400, g: 600, high: true }), burst: 9, cost: 16, cool: 1, spread: 0.02, dmg: 75, paint: 32, size: 11, fan: [0], range: 230 },
    { kind: 5, price: 2000, name: "もちつききね", about: "目の前をドスンとたたく。とても強く、前の床に塗れるひびが走る。ふるのはおそい", ball: null, pound: 54, ahead: 72, wave: 215, reach: 124, half: 0.5, dmg: 85, cost: 13, cool: 0.8, range: 104 },
    { kind: 5, price: 2000, name: "だんごぐし", about: "細長くつく。ふでより遠くまで届くけど、はばはせまい", ball: null, reach: 165, half: 0.15, dmg: 36, cost: 7, cool: 0.34, wide: 9, range: 145 },
  ];
  // サブ武器の表。0 はみんなが最初から持っている。cost＝エネルギー、life＝床に出ている秒、max＝1人が同時に置ける数、near＝効く広さ
  // サブ武器の表。hp＝敵にこわされるまでの強さ（ないものは、こわせない）
  const SUBS = [
    { name: "もち爆弾", about: "投げて、床に落ちて少しすると爆発", cost: 50, life: 0.7, max: 9, near: 0 },
    { name: "ころころ爆弾", price: 1000, about: "まっすぐ転がって塗り、敵や壁に当たると爆発", cost: 45, life: 2.4, max: 9, near: 28, hp: 30 },
    { name: "ねばねばトラップ", price: 1200, about: "床にしかける。敵がふむと爆発し、しばらく足がおそくなる", cost: 40, life: 30, max: 2, near: 36, hp: 40 },
    { name: "かいふくポット", price: 1500, about: "置いた近くにいる味方と自分のHPが回復する", cost: 55, life: 7, max: 1, near: 80, hp: 70 },
    { name: "くるくるシャワー", price: 1500, about: "置くと、まわりを塗り続ける。近い敵には少しダメージ", cost: 55, life: 8, max: 1, near: 78, hp: 70 },
    { name: "とびうつり玉", price: 2500, about: "投げて落ちた場所に、一瞬で移動する", cost: 60, life: 0, max: 1, near: 0 },
    { name: "はじけるコーン", price: 1500, about: "置くとポンポンはじけて、まわりにポップコーンをまきちらす。広く塗れる", cost: 45, life: 1.8, max: 2, near: 90, hp: 60 },
    { name: "せんべいバリア", price: 2000, about: "大きなせんべいの壁を立てて、敵の弾をふせぐ。味方の弾は通る。撃たれ続けるとわれる", cost: 50, life: 8, max: 1, near: 44, hp: 260 },
    { name: "すいこみもち", price: 2500, about: "近くの敵を引きよせてから、小さく爆発する", cost: 60, life: 1.7, max: 1, near: 100, hp: 50 },
    { name: "ぴゅんぴゅんソーダ", price: 1200, about: "ソーダの水たまりを作る。ふんだ味方と自分は、しばらく足が速くなる", cost: 45, life: 10, max: 1, near: 55, hp: 40 },
    { name: "おいかけひよこ", price: 2000, about: "もちのひよこが、床を塗りながら近くの敵を追いかけて爆発する", cost: 50, life: 4.5, max: 2, near: 26, hp: 30 },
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
    { name: ["もちまる", "コーンまる"], kind: "なかま思い", skill: 0, bold: 0.6, deep: 0.5, pal: 0.95, sneak: 0, hop: 0.4, push: 0.9, sub: 1.2, lazy: 0.4, joy: 0.5, arm: 0 },
    { name: ["もちのすけ", "のんびりコーン"], kind: "のんびりや", skill: -0.18, bold: 0.45, deep: 0.38, pal: 0.3, sneak: 0, hop: 0.2, push: 0.4, sub: 0.5, lazy: 2, joy: 0.4, arm: 3 },
    { name: ["もちキング", "キングコーン"], kind: "エース", skill: 0.2, bold: 0.8, deep: 0.55, pal: 0, sneak: 0.2, hop: 1, push: 0.5, sub: 1.3, lazy: 0, joy: 0.3, arm: 0 },
    { name: ["うらもち", "うらコーン"], kind: "うら取り", skill: 0.04, bold: 0.55, deep: 0.82, pal: 0, sneak: 0.35, hop: 0.4, push: 0.05, sub: 0.8, lazy: 0.3, joy: 0.2, arm: 1 },
    { name: ["もちぴょん", "はねコーン"], kind: "おちょうしもの", skill: -0.06, bold: 0.85, deep: 0.55, pal: 0.3, sneak: 0, hop: 2.6, push: 0.6, sub: 1.6, lazy: 1, joy: 1, arm: 4 },
  ];
  const SLICK = ["wall", "leg", "tank", "tree", "pine", "corn", "silo", "windmill", "clock", "crane", "pylon", "torii", "yagura", "dome", "rocket"];
  const Stage = {
    FOLKS, mega, solo, SUBS, LOB: { v: 500, g: 1125 },               // LOB＝サブを投げる速さと重力
    W, H, PAD, list, battle: list.filter((s) => !s.tower).length,   // battle＝対戦で使うステージの数（はじめの方にならんでいる）
    index: 0, current: list[0],
    set(i) { Stage.index = i; Stage.current = list[i]; sortWalls(); },
    ground(x, y) {                               // その場所の地面の高さ
      let z = 0;
      for (const [hx, hy, r, h] of Stage.current.hills) {
        const k = 1 - ((x - hx) ** 2 + (y - hy) ** 2) / (r * r);
        if (k > 0) z += h * k * k;
      }
      return z + rise(Stage.current.decks, x, y) + rise(Stage.current.zones, x, y) + step(Stage.current, x, y);
    },
    step: (x, y) => step(Stage.current, x, y), cliff,
    // 塗って登れる面の一覧。1つの面は、左はしの点(x, y)・横の向き(dx, dy)・外の向き(nx, ny)・長さ・下と上の高さ。升は 16 ごと、at はその面の最初の升の番号
    // 相手の陣地の台・工場の外かべ・丸いタンクなど（SLICK）は登れない
    faces() {
      const st = Stage.current; if (st.faceList) return st.faceList;
      const list = []; let at = 0;
      const add = (x, y, w, h, top, out) => {
        for (const [ax, ay, dx, dy, long] of [[x + w, y, 0, 1, h], [x + w, y + h, -1, 0, w], [x, y + h, 0, -1, h], [x, y, 1, 0, w]]) {
          const nx = dy, ny = -dx; let low = Infinity; for (let k = 0; k <= 1; k += 0.1) low = Math.min(low, Stage.ground(ax + dx * long * k + nx * 16, ay + dy * long * k + ny * 16));
          if (top - low < 24) continue;
          const cols = Math.ceil(long / 16), rows = Math.ceil((top - low) / 16); list.push({ x: ax, y: ay, dx, dy, nx, ny, long, low, top, cols, rows, at, out, way: nx ? (nx > 0 ? 0 : 2) : ny > 0 ? 1 : 3 }); at += cols * rows;
        }
      };
      for (const w of st.walls) if (!st.homes.includes(w) && !SLICK.includes(w[5])) add(w[0], w[1], w[2], w[3], Stage.wallTop(w), 3.4);
      for (const q of st.plats) if (!q.c) add(q[0], q[1], q[2], q[3], q[4] + Stage.ground(q[0] + 1, q[1] + 1) - step(st, q[0] + 1, q[1] + 1), 7.6);
      list.cells = at; return st.faceList = list;
    },
    // 面が多いステージでもおそくならないように、128 ごとの升に、近く（50 まで）の面だけを覚えておく
    facesNear(x, y) {
      const st = Stage.current, list = Stage.faces();
      if (!st.faceBox) { st.faceBox = new Map(); for (const f of list) { const ax = Math.min(f.x, f.x + f.dx * f.long) - 50, bx = Math.max(f.x, f.x + f.dx * f.long) + 50, ay = Math.min(f.y, f.y + f.dy * f.long) - 50, by = Math.max(f.y, f.y + f.dy * f.long) + 50; for (let j = Math.floor(ay / 128); j <= Math.floor(by / 128); j++) for (let i = Math.floor(ax / 128); i <= Math.floor(bx / 128); i++) { const k = j * 999 + i; if (!st.faceBox.has(k)) st.faceBox.set(k, []); st.faceBox.get(k).push(f); } } }
      return st.faceBox.get(Math.floor(y / 128) * 999 + Math.floor(x / 128)) || none;
    },
    // (x, y) からいちばん近い、高さ z の面。far（50 まで）より遠ければ null
    faceAt(x, y, z, far) {
      let best = null, near_ = far;
      for (const f of Stage.facesNear(x, y)) {
        const px = x - f.x, py = y - f.y, d = px * f.nx + py * f.ny; if (d < -20 || d > near_ || z > f.top + 4 || z < f.low - 20) continue;
        const u = px * f.dx + py * f.dy; if (u < -3 || u > f.long + 3) continue;
        if (Math.abs(d) <= near_) { near_ = Math.abs(d); best = f; }
      }
      return best;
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
    blocked: (x, y, z, r = 0) => (r ? Stage.outside(x, y, r) : Stage.beyond(x, y)) || wallsAt(x, y, r).some((w) => near(w, x, y, r) && z < tops.get(w) - 4) || cliff(x, y, z, r),
    // 高さ z の点が、壁や建物の中にあるか（床があるかは見ない）
    wallAt: (x, y, z, r = 0) => wallsAt(x, y, r).some((w) => near(w, x, y, r) && z < tops.get(w)) || (Stage.current.plats.length > 0 && step(Stage.current, x, y) > z),
    // 足をつける高さ（地面か、壁の上）
    support(x, y, z, r = 13) {
      let b = Stage.ground(x, y);
      if (Stage.current.plats.length && partAt(Stage.current, x, y)) for (const [i, j] of RING) { const h = step(Stage.current, x + i * r, y + j * r); if (h > b + 14 && z >= h - 4) b = h; }   // 段のはしに、体が少しでものっている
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
    ARMS,
    // 専用武器はチームでちがう（サバイバルでは1人ずつちがうチーム。奇数がもちたぴ、偶数がこーん）
    arm: (id, team) => ARMS[id].by ? { ...ARMS[id], ...ARMS[id].by[2 - team % 2] } : ARMS[id],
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
