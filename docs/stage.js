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
  // キャラの種類：1 もちたぴ / 2 こーん / 3 ほし / 4 ウーパー。1試合は2チームで、sides がそれぞれの種類（試合ごとに変わる）
  // サバイバルでは、1人（1組）ずつ順番。メニューの絵などでは、種類をそのまま負の数でわたす
  const sides = [1, 2], kindOf = (team) => team < 0 ? -team : solo ? (team - 1) % 4 + 1 : sides[team - 1] || 1;
  const CELLS = { 10: [64, 60], 20: [90, 82], 30: [110, 100], 40: [126, 116] }, PLOT = 832;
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
  // サバイバルの島：海にかこまれた、自然の島。区画（PLOT 四方）ごとに、木・岩・丘・池・高台か、たまに小屋を置く
  // エリア：[名前, 草の色, もようの色, 置く数（木 モミの木 岩）, 割合（丘 高台 池）, 2つ目の名前, 花の色]
  const AREAS = [["もちもち草原", "#a5cb82", "#b3d592", [4, 0, 1], [0.24, 0.06, 0.08], "だんご草原", "#ffffff"], ["しらたま雪原", "#eef4f7", "#dce9ef", [0, 7, 2], [0.26, 0.08, 0.05], "かきごおり高原", "#bcd6e4"], ["コーンの野原", "#d8c978", "#cbbb68", [2, 0, 1], [0.2, 0.05, 0.07], "ポップコーンの丘", "#ff9f5a"], ["きなこ砂丘", "#e6d3a0", "#dbc68f", [1, 0, 4], [0.34, 0.07, 0.03], "はちみつ砂丘", "#8fb56a"], ["よもぎの森", "#86b56e", "#78a661", [12, 0, 1], [0.1, 0.05, 0.08], "まっちゃの森", "#f2e36b"], ["せんべい岩山", "#b9b7a3", "#aba994", [1, 2, 7], [0.3, 0.18, 0.02], "おこし岩山", "#d98f5f"], ["みつまめ湖", "#9fcb98", "#8fbf8c", [5, 0, 1], [0.06, 0.04, 0.42], "ラムネ湖", "#ff9fc0"]];
  // 地域の★（いい物の出やすさ 1〜3）。UPS_＝くじの上のせ、TALLS＝何階かある建物の割合。★2と★3には、目立つ場所（MARKS）が1つずつある
  const UPS_ = [0, 0, 0.06, 0.14], TALLS = [0, 0.05, 0.08, 0.12], MARKS = { castle: "もち城", works: "おもち工場", shrine: "コーン神社" }, SITES = { arena: "もち大闘技場", fort: "水上とりで", steps: "だんだん工場" };   // SITES＝区画4つ（2×2）を使う、ステージみたいに大きな場所。★1の地域の目印
  const HUTS = 0.1;                               // 小屋のある区画・何階かある建物のある区画の割合
  // 何階かある建物。A×B の大きさで、1つの階の高さは FLOOR。階段は左右に交互にあり、屋上まで行ける。[x, y] は左上のかど
  const A_ = 300, B_ = 270, FLOOR = 132, SLAB = 12, DOOR = 104;
  function houseBits(bits, x, y, floors, flip) {
    const fx = (a, w = 0) => x + (flip ? A_ - a - w : a), wall = (a, b, w, h, lo, top, look = "brick") => bits.walls.push([fx(a, w), y + b, w, h, top, look, lo]), top = floors * FLOOR;
    wall(0, 0, 14, B_, 0, top, "side"); wall(A_ - 14, 0, 14, B_, 0, top, "side");   // 左右のかべは、塗って屋上まで登れる
    for (const b of [0, B_ - 14]) for (let f = 0; f < floors; f++) {
      const z = f * FLOOR, parts = f ? [[14, 26], [120, 60], [260, 26]] : [[14, 91], [195, 91]], holes = f ? [[40, 80], [180, 80]] : [[105, 90]];
      for (const [a, w] of parts) wall(a, b, w, 14, z, z + FLOOR); for (const [a, w] of holes) { if (f) wall(a, b, w, 14, z, z + 40); wall(a, b, w, 14, z + DOOR, z + FLOOR); }   // 1階は出入り口、上の階は窓（とびこえられる）
    }
    bits.slabs = []; bits.flights = []; const slab = (a, b, w, h, z) => bits.slabs.push([fx(a, w), y + b, w, h, z]);
    for (let f = 1; f <= floors; f++) { const z = f * FLOOR, a = (f - 1) % 2 ? 226 : 14, out = f === floors ? 0 : 14; slab(a === 14 ? 74 : out, out, 226 - out, B_ - out * 2, z); slab(a === 14 ? out : 226, out, 74 - out, 40 - out, z); slab(a === 14 ? out : 226, 226, 74 - out, 44 - out, z); if (!out) slab(a === 14 ? 0 : 286, 40, 14, 186, z); bits.flights.push([fx(a, 60), y + 40, 60, 186, z - FLOOR, z]); }
    bits.house = { x, y, w: A_, h: B_, floors, flip };
    for (let f = 0; f <= floors; f++) bits.chests.push([x + 150, y + 105, f * FLOOR]);
  }
  // 目立つ場所。どれも1つの区画に収まる。[横, 縦, 幅, 奥行き, 高さ, 見た目]。宝箱は、建物の分と合わせて8こまで
  function landmark(bits, kind, ox, oy) {
    const walls = (list) => { for (const [x, y, w, h, top, look] of list) bits.walls.push([ox + x, oy + y, w, h, top, look]); }, chests = (list) => { for (const [x, y] of list) bits.chests.push([ox + x, oy + y]); };
    if (kind === "castle") {                                     // もち城：門が4つの城へきにかこまれた、4階だて
      houseBits(bits, ox + 266, oy + 266, 4, false); for (const [x, y] of [[84, 84], [658, 84], [84, 658], [658, 658]]) walls([[x, y, 90, 90, 250, "turret"]]);
      for (const y of [117, 691]) walls([[174, y, 162, 24, 96, "rampart"], [496, y, 162, 24, 96, "rampart"]]); for (const x of [117, 691]) walls([[x, 174, 24, 162, 96, "rampart"], [x, 496, 24, 162, 96, "rampart"]]);
      chests([[215, 215], [617, 215], [617, 617]]); bits.gusts.push([ox + 208, oy + 401, 4 * FLOOR + 190]);
    } else if (kind === "works") {                               // おもち工場：3階だてと、えんとつ・タンク・倉庫
      houseBits(bits, ox + 440, oy + 250, 3, true); walls([[120, 150, 230, 150, 120, "shed"], [120, 540, 230, 150, 120, "shed"], [130, 380, 84, 84, 330, "stack"], [250, 380, 84, 84, 290, "stack"], [480, 620, 100, 70, 62, "crates"], [640, 620, 70, 70, 88, "crates"]]);
      chests([[235, 340], [235, 740], [610, 590], [400, 190]]); bits.gusts.push([ox + 388, oy + 385, 3 * FLOOR + 190]);
    } else {                                                     // コーン神社：2階だてと、大きな鳥居・とうろう
      houseBits(bits, ox + 266, oy + 240, 2, false); walls([[250, 700, 34, 34, 210, "gatepost"], [548, 700, 34, 34, 210, "gatepost"], ...[[130, 130], [130, 340], [130, 550], [660, 130], [660, 340], [660, 550]].map(([x, y]) => [x, y, 42, 42, 92, "lantern"])]);
      chests([[200, 200], [632, 200], [200, 620], [632, 620]]); bits.gusts.push([ox + 626, oy + 375, 2 * FLOOR + 190]);
    }
  }
  // 大きな場所の、4分の1。u, v は外のかどから真ん中（832, 832）へ向かってはかり、qx, qy が 1 なら裏返す。となりの区画の段と、ぴったりつながる
  // plats [u, v, 幅, 奥行き, 高さ]、ramps [u, v, 幅, 奥行き, はじめの高さ, 終わりの高さ, 0＝u の向き 1＝v の向き]。坂は、高さの1.5倍より長くする（CPUも歩ける）
  const SITE = {
    arena: { plats: [[430, 430, 402, 402, 80], [692, 692, 140, 140, 150], [120, 120, 170, 170, 120], [560, 470, 70, 46, 122], [470, 560, 46, 70, 122], [330, 560, 54, 110, 44], [560, 330, 110, 54, 44]], ramps: [[300, 740, 130, 92, 0, 80, 0], [740, 300, 92, 130, 0, 80, 1], [580, 770, 112, 62, 80, 150, 0], [770, 580, 62, 112, 80, 150, 1], [290, 160, 190, 90, 120, 0, 0]], chests: [[205, 205], [480, 480], [725, 725], [360, 300]], gusts: [[250, 430, 260]] },
    fort: { plats: [[190, 760, 430, 72, 70], [760, 190, 72, 430, 70], [620, 620, 212, 212, 110], [470, 470, 100, 100, 170], [700, 640, 60, 40, 150]], ramps: [[70, 760, 120, 72, 0, 70, 0], [760, 70, 72, 120, 0, 70, 1], [550, 770, 70, 62, 70, 110, 0], [770, 550, 62, 70, 70, 110, 1]], ponds: [[290, 290, 165], [520, 250, 90], [250, 520, 90]], chests: [[530, 410], [725, 725], [420, 796], [150, 560]], gusts: [[430, 610, 330]] },
    steps: { plats: [[250, 250, 582, 582, 45], [430, 430, 402, 402, 90], [610, 610, 222, 222, 140], [290, 560, 60, 60, 92], [480, 700, 54, 54, 134], [700, 480, 54, 54, 134], [560, 290, 60, 60, 92]], ramps: [[170, 320, 80, 120, 0, 45, 0], [320, 170, 120, 80, 0, 45, 1], [480, 355, 120, 75, 45, 90, 1], [355, 480, 75, 120, 45, 90, 0], [530, 620, 80, 60, 90, 140, 0], [620, 530, 60, 80, 90, 140, 1]], chests: [[330, 330], [500, 620], [725, 725], [180, 180]], gusts: [[140, 600, 300]] },
  };
  function site(bits, kind, qx, qy, ox, oy) {
    const q = SITE[kind], at = (u, w, back) => back ? PLOT - u - w : u, put = ([u, v, w, h, ...rest]) => [ox + at(u, w, qx), oy + at(v, h, qy), w, h, ...rest];
    for (const o of q.plats) bits.plats.push(put(o)); for (const o of q.ramps) { const p = put(o); if (o[6] ? qy : qx) [p[4], p[5]] = [p[5], p[4]]; bits.ramps.push(p); }
    for (const [u, v, r] of q.ponds || []) bits.ponds.push([ox + at(u, 0, qx), oy + at(v, 0, qy), r]); for (const [u, v] of q.chests) bits.chests.push([ox + at(u, 0, qx), oy + at(v, 0, qy)]); for (const [u, v, up] of q.gusts) bits.gusts.push([ox + at(u, 0, qx), oy + at(v, 0, qy), up]);
  }
  // 建物の中の道（CPU 用）：入り口から、その階の宝箱まで
  const houseWay = ({ x, y, flip }, f) => { const at = (a, b) => [x + (flip ? A_ - a : a), y + b], list = [at(150, 300), at(150, 241)]; for (let i = 0; i < f; i++) { const s = i % 2 ? 256 : 44, in_ = i % 2 ? 200 : 100; list.push(at(s, 241), at(s, 27), at(in_, 27), at(150, i + 1 < f ? 241 : 105)); } if (!f) list.push(at(150, 105)); return list; };
  const houseExit = ({ x, y, flip, floors }, z) => { const at = (a, b, j) => [x + (flip ? A_ - a : a), y + b, j], f = Math.round(z / FLOOR); return f >= floors ? [at(150, 340)] : [at(150, 180), at(92, 212), at(92, 330, true)]; };
  // 海岸まで、あとどのくらいか（マイナスは海の中）。島は、まるを波うたせた形
  const brim = (c, a) => 0.86 + 0.06 * Math.sin(2 * a + c[0]) + 0.045 * Math.sin(3 * a + c[1]) + 0.028 * Math.sin(5 * a + c[2]) + 0.012 * Math.sin(11 * a + c[3]), SHORT = Math.min(W, H) / 2;
  const shoreOf = (c, x, y) => { const u = (x - W / 2) / (W / 2), v = (y - H / 2) / (H / 2); return (brim(c, Math.atan2(v, u)) - Math.hypot(u, v)) * SHORT; };
  const coastOf = (c, off = 0, n = 360) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, d = brim(c, a) - off / SHORT; return [W / 2 + Math.cos(a) * d * W / 2, H / 2 + Math.sin(a) * d * H / 2]; });
  // 使える構造物。地域ごとに2しゅるい。big＝区画を4つ（2×2）使う。動きは Stage.RIDES、しくみは works.js
  // 乗り物の道。at(構造物, 何番目, 時計) → [x, y, 足の高さ, 向き]。board＝今、乗り場にいるか。exit＝着いたか
  const CART = { half: 640, r: 210, speed: 430 }, lap = CART.half * 8 - 8 * CART.r + 2 * Math.PI * CART.r;
  const railAt = (g, s) => { const { half: h, r } = CART, a = h - r, arc = r * Math.PI / 2, side = 2 * a + arc; s = ((s % lap) + lap) % lap; const k = Math.floor(s / side), q = s - k * side, t = k * Math.PI / 2; let u, v, d; if (q < 2 * a) { u = -a + q; v = -h; d = 0; } else { d = (q - 2 * a) / r; u = a + Math.sin(d) * r; v = -a - Math.cos(d) * r; } const c = Math.cos(t), n = Math.sin(t); return [g.cx + u * c - v * n, g.cy + u * n + v * c, 12, t + d]; };
  const ease = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
  const RIDES = {
    lift: { n: 8, at(g, n, t) { const L = 620, s = (((t * 115 + n * L / 4) % (L * 2)) + L * 2) % (L * 2), up = s < L, k = up ? s / L : 2 - s / L, x = g.cx - 770 + k * 620; return [x, g.cy - 190 + (up ? -32 : 32), Math.max(0, Math.min(210, (x - g.cx + 672) / 440 * 210)) + 20, up ? 0 : Math.PI, up ? k : -1]; }, board(g, n, t) { const k = RIDES.lift.at(g, n, t)[4]; return k > 0.03 && k < 0.1; }, exit(g, n, t) { const k = RIDES.lift.at(g, n, t)[4]; return k > 0.955 || k < 0; } },
    mill: { n: 4, turn: 0.5, at(g, n, t) { const a = t * 0.5 + n * Math.PI / 2; return [g.cx + Math.sin(a) * 245, g.cy + 100, 262 - Math.cos(a) * 245, Math.PI / 2]; }, board(g, n, t) { const a = (t * 0.5 + n * Math.PI / 2) % (Math.PI * 2); return a < 0.12; }, exit(g, n, t) { const a = (t * 0.5 + n * Math.PI / 2) % (Math.PI * 2); return a > Math.PI * 0.97 && a < Math.PI * 1.5; } },
    cart: { n: 4, railAt, lap, at: (g, n, t) => railAt(g, t * CART.speed + n * lap / 4), board(g, n, t) { const [x, y] = RIDES.cart.at(g, n, t); return Math.abs(y - g.cy) < 24 && Math.abs(x - g.cx) > 400; } },
    ferry: { n: 2, at(g, n, t) { const p = (((t / 24 + n / 2) % 1) + 1) % 1, k = p < 0.14 ? 0 : p < 0.5 ? ease((p - 0.14) / 0.36) : p < 0.64 ? 1 : 1 - ease((p - 0.64) / 0.36), s = n ? 1 : -1; return [g.cx + s * (640 - k * 480), g.cy, 14, 0]; } },
    crane: { all: 20, at(g, n, d) { const [x0, y0, y1] = [g.cx, g.cy + 70, g.cy - 26]; if (d === null || d < 0) return [x0, y0, 8, 0]; const up = ease(d / 4.5) - ease((d - 15.5) / 4.5), over = ease((d - 4.5) / 2.5) - ease((d - 12.5) / 2.5); return [x0, y0 + (y1 - y0) * over, 8 + 224 * up, 0]; } },
  };
  const WORKS = { tower: "見はり塔", mill: "大風車", lift: "巨大ゲレンデ", ball: "雪玉ころがし", cannon: "ポップコーン大砲", maze: "巨大迷路", bath: "砂むし温泉", sink: "流砂の地下道", plant: "巨大工場", tree: "木の上の村", cart: "トロッコ鉱山", crane: "クレーン", ferry: "渡し船", gate: "水門" };
  const LAND_OF = [["tower", "mill"], ["lift", "ball"], ["cannon", "maze"], ["bath", "sink"], ["plant", "tree"], ["cart", "crane"], ["ferry", "gate"]], BIGS = ["lift", "cart", "ferry"], OFTEN = 0.011;   // OFTEN＝地域の区画のうち、1しゅるいの構造物がある割合（たまに見かける程度）
  const GATE = { fall: 3, all: 32 }, BATH_R = 128, SINK_R = 62;
  // 1つの区画の分。ox, oy は区画の左上。q は大きい物の4分の1（0〜3）
  function craft(bits, kind, q, ox, oy, dice, no) {
    const wall = (x, y, w, h, top, look, low) => bits.walls.push(low === undefined ? [ox + x, oy + y, w, h, top, look] : [ox + x, oy + y, w, h, top, look, low]), chest = (x, y, z, wet) => bits.chests.push(wet ? [ox + x, oy + y, undefined, no] : z === undefined ? [ox + x, oy + y] : [ox + x, oy + y, z]);
    if (kind === "tower") { wall(366, 366, 100, 100, 300, "lookout"); bits.gusts.push([ox + 290, oy + 416, 430]); chest(416, 416, 300); chest(560, 470); }
    else if (kind === "mill") { wall(341, 330, 150, 130, 300, "mill"); chest(416, 395, 300); chest(260, 330); }
    else if (kind === "ball") { bits.plats.push([ox + 300, oy + 240, 232, 232, 110]); bits.ramps.push([ox + 532, oy + 270, 180, 172, 110, 0, 0], [ox + 120, oy + 270, 180, 172, 0, 110, 0]); wall(640, 620, 90, 74, 52, "rock"); wall(110, 600, 84, 90, 56, "rock"); chest(416, 290, 110); }
    else if (kind === "cannon") { wall(386, 386, 60, 60, 34, "cannon"); wall(560, 300, 74, 60, 56, "crates"); wall(230, 500, 60, 74, 56, "crates"); chest(600, 430); }
    else if (kind === "maze") {
      const N = 7, S = 82, X0 = 129, T = 14, open = new Set(), been = new Set([24]), road = [24], key = (a, b) => Math.min(a, b) + "-" + Math.max(a, b); while (road.length) { const k = road.at(-1), i = k % N, j = k / N | 0, next = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !been.has(b * N + a)); if (!next.length) { road.pop(); continue; } const [a, b] = next[dice() * next.length | 0], n = b * N + a; open.add(key(k, n)); been.add(n); road.push(n); }
      bits.veils = []; const shut = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; if (i < N - 1 && !open.has(key(k, k + 1))) shut.push([i + 1, j, 1]); if (j < N - 1 && !open.has(key(k, k + N))) shut.push([i, j + 1, 0]); }
      for (let n = 0; n < 4 && shut.length; n++) { const near = shut.map((q, k) => [Math.hypot(q[0] - 3.5, q[1] - 3.5), k]).filter((q) => q[0] < 2.6), k = (near.length ? near[dice() * near.length | 0] : [0, 0])[1], [[i, j, up]] = shut.splice(k, 1), o = up ? [X0 + i * S - T / 2, X0 + j * S - T / 2, T, S + T] : [X0 + i * S - T / 2, X0 + j * S - T / 2, S + T, T]; bits.veils.push([ox + o[0], oy + o[1], o[2], o[3], 128, "hedge"]); }   // かくし通路：見た目はかべ。通りぬけられる
      const runs = []; for (const up of [0, 1]) for (let b = 0; b < N + 1; b++) { let from = -1; for (let a = 0; a <= N; a++) { const on = shut.some(([i, j, u]) => u === up && (up ? i === b && j === a : j === b && i === a)); if (on && from < 0) from = a; if (!on && from >= 0) { runs.push([from, a, b, up]); from = -1; } } }
      for (const [a, c, b, up] of runs) { const l = (c - a) * S + T, u = X0 + a * S - T / 2, v = X0 + b * S - T / 2; up ? wall(v, u, T, l, 128, "hedge") : wall(u, v, l, T, 128, "hedge"); }
      for (const v of [X0 - T / 2, X0 + N * S - T / 2]) { wall(X0 - T / 2, v, S * 3 + T, T, 128, "hedge"); wall(X0 + S * 4 - T / 2, v, S * 3 + T, T, 128, "hedge"); wall(v, X0 - T / 2, T, S * N + T, 128, "hedge"); }   // まわり。上と下に入り口
      chest(416, 400); chest(416, 436); chest(170, 170); chest(662, 662);
    }
    else if (kind === "bath") { bits.bath = [ox + 416, oy + 416, BATH_R]; for (const [x, y] of [[232, 232], [558, 232], [232, 558], [558, 558]]) wall(x, y, 42, 42, 92, "lantern"); chest(640, 416); }
    else if (kind === "sink") { bits.sink = [ox + 416, oy + 416, SINK_R]; for (const [x, y] of [[250, 300], [540, 510]]) wall(x, y, 60, 52, 44, "rock"); if (dice() < 0.6) chest(540, 330); }
    else if (kind === "plant") { wall(84, 120, 236, 592, 190, "factory"); wall(512, 120, 236, 592, 190, "factory"); wall(320, 200, 192, 432, 204, "roof", 190); wall(372, 380, 88, 56, 62, "machine"); wall(340, 90, 46, 46, 54, "crates"); chest(416, 250); chest(416, 580); chest(200, 416, 190); chest(630, 416, 190); bits.gusts.push([ox + 416, oy + 680, 350]); }
    else if (kind === "tree") {
      for (const [x, y] of [[200, 200], [520, 200], [200, 520], [520, 520]]) wall(x, y, 112, 112, 160, "trunk"); for (const o of [[312, 236, 208, 40], [312, 556, 208, 40], [236, 312, 40, 208], [556, 312, 40, 208]]) wall(...o, 160, "plank", 148);
      bits.gusts.push([ox + 416, oy + 416, 300]); chest(256, 220, 160); chest(576, 612, 160); chest(416, 120);
    }
    else if (kind === "crane") { wall(346, 190, 140, 130, 230, "container"); wall(560, 200, 56, 56, 430, "mast"); wall(200, 540, 110, 64, 66, "crates"); chest(390, 250, 230); chest(445, 250, 230); }
    else if (kind === "gate") { bits.ponds.push([ox + 416, oy + 416, 270, no]); wall(700, 384, 40, 64, 84, "sluice"); chest(330, 330, 0, 1); chest(505, 340, 0, 1); chest(416, 520, 0, 1); chest(416, 400, 0, 1); }
    else {                                                     // 4つの区画。u, v は外のかどから真ん中（832, 832）へ向かってはかる
      const qx = q & 1, qy = q >> 1, at = (u, w, back) => back ? PLOT - u - w : u, plat = (u, v, w, h, z) => bits.plats.push([ox + at(u, w, qx), oy + at(v, h, qy), w, h, z]), ramp = (u, v, w, h, a, b, way) => { const turn_ = way ? qy : qx; bits.ramps.push([ox + at(u, w, qx), oy + at(v, h, qy), w, h, turn_ ? b : a, turn_ ? a : b, way]); }, box = (u, v, z) => chest(at(u, 0, qx), at(v, 0, qy), z), block_ = (u, v, w, h, top, look) => wall(at(u, w, qx), at(v, h, qy), w, h, top, look);
      if (kind === "lift") { plat(600, 600, 232, 232, 210); ramp(160, 600, 440, 232, 0, 210, 0); ramp(600, 160, 232, 440, 0, 210, 1); box(700, 700, 210); block_(300, 300, 46, 46, 210, "pine"); block_(430, 210, 46, 46, 190, "pine"); block_(200, 440, 46, 46, 220, "pine"); }
      else if (kind === "cart") { plat(560, 560, 272, 272, 120); ramp(370, 660, 190, 172, 0, 120, 0); box(640, 640, 120); box(420, 420); block_(330, 480, 84, 70, 60, "rock"); block_(520, 330, 70, 84, 66, "rock"); if (q === 3) block_(80, 80, 70, 60, 50, "crates"); }
      else if (kind === "ferry") { bits.ponds.push([ox + (qx ? 0 : PLOT), oy + (qy ? 0 : PLOT), 600]); plat(742, 742, 90, 90, 30); box(790, 790, 30); block_(120, 120, 50, 50, 230, "tree"); box(200, 330); }
    }
  }
  function island(seed, name, sky, sea, nx, ny) {
    const first = seed, dice = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, of = (a, b) => Math.round(a + dice() * (b - a));
    const coast = [dice() * 7, dice() * 7, dice() * 7, dice() * 7];
    const st = { name, note: "", look: "island", sky, sea, coast, floor: "#a5cb82", dot: "#97b875", wall: "#c9a27a", edge: "#dcc993", pond: "#5aa7d8", homes: [], pieces: [{ p: coastOf(coast) }], holes: [], walls: [], hills: [], decks: [], zones: [], plats: { length: 1 }, ramps: [], ponds: [], belts: [], pads: [], made: [], count: nx * ny, areas: [] };
    const many = nx * ny > 2400 ? 14 : 7, order = Array.from({ length: many }, (_, n) => [dice(), n]).sort((a, b) => a[0] - b[0]).map((q) => q[1]), turn = dice() * 7;
    order.forEach((n, k) => { const inner = k < many / 3.4, m = inner ? Math.ceil(many / 3.4) : many - Math.ceil(many / 3.4), a = turn + (inner ? k : k - Math.ceil(many / 3.4)) / m * Math.PI * 2, d = (inner ? (m > 1 ? 0.3 : 0) : 0.64) * (0.9 + dice() * 0.2); st.areas.push({ i: nx / 2 + Math.cos(a) * d * nx / 2, j: ny / 2 + Math.sin(a) * d * ny / 2, no: n % 7, name: AREAS[n % 7][n < 7 ? 0 : 5] }); });
    const areaAt = (i, j) => { const a = i + 0.5 + Math.sin(j * 0.9 + coast[0]) * 0.9, b = j + 0.5 + Math.sin(i * 0.8 + coast[1]) * 0.9; let best = 0, top = Infinity; st.areas.forEach((q, n) => { const d = Math.hypot(q.i - a, q.j - b); if (d < top) { top = d; best = n; } }); return best; };
    const inside = (i, j) => shoreOf(coast, i * PLOT + PLOT / 2, j * PLOT + PLOT / 2);
    [...st.areas.keys()].sort((a, b) => st.areas[a].i * 7.13 % 1 - st.areas[b].i * 7.13 % 1).forEach((n, k) => { st.areas[n].star = k < many / 7 ? 3 : k < many * 3 / 7 ? 2 : 1; });
    st.marks = {}; st.areas.filter((q) => q.star > 1).sort((a, b) => b.star - a.star).forEach((q, n) => {   // 目立つ場所は、その地域の真ん中にいちばん近い、海から遠い区画
      let best = -1, top = Infinity; for (let j = Math.max(1, Math.floor(q.j) - 5); j < Math.min(ny - 1, q.j + 5); j++) for (let i = Math.max(1, Math.floor(q.i) - 5); i < Math.min(nx - 1, q.i + 5); i++) { const d = Math.hypot(i + 0.5 - q.i, j + 0.5 - q.j), k = j * nx + i; if (d < top && inside(i, j) > 1100 && !st.marks[k] && !(i === nx >> 1 && j === ny >> 1) && st.areas[areaAt(i, j)] === q) { top = d; best = k; } }
      if (best >= 0) { st.marks[best] = Object.keys(MARKS)[n % 3]; q.mark = { k: best, name: MARKS[st.marks[best]], x: best % nx * PLOT + PLOT / 2, y: (best / nx | 0) * PLOT + PLOT / 2 }; }
    });
    st.areas.filter((q) => q.star === 1).slice(0, 3).forEach((q, n) => {   // ★1の地域には、ステージみたいに大きな場所。4つの区画がぜんぶ空いている、海から遠い所
      let best = -1, top = Infinity; for (let j = 1; j < ny - 2; j++) for (let i = 1; i < nx - 2; i++) { const d = Math.hypot(i + 1 - q.i, j + 1 - q.j), four = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]; if (d < top && d < 5 && st.areas[areaAt(i, j)] === q && four.every(([a, b]) => inside(a, b) > 900 && !st.marks[b * nx + a] && !(a === nx >> 1 && b === ny >> 1))) { top = d; best = j * nx + i; } }
      if (best >= 0) { const kind = Object.keys(SITES)[(n + first) % 3], i = best % nx, j = best / nx | 0; for (let c = 0; c < 4; c++) st.marks[best + (c & 1) + (c >> 1) * nx] = kind + c; q.mark = { k: best, name: SITES[kind], x: (i + 1) * PLOT, y: (j + 1) * PLOT }; }
    });
    {                                                          // 使える構造物の場所
      let roll = first * 7919 + 13; const lot = () => { roll = (roll + 0x6D2B79F5) | 0; let t = Math.imul(roll ^ (roll >>> 15), 1 | roll); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const mine = st.areas.map(() => []), hub = (ny >> 1) * nx + (nx >> 1); st.works = []; for (let j = 1; j < ny - 2; j++) for (let i = 1; i < nx - 2; i++) if (inside(i, j) > 1000) mine[st.areas.indexOf(st.areas[areaAt(i, j)])].push([i, j]); const land_ = (i, j) => inside(i, j) > 800 && !st.marks[j * nx + i] && j * nx + i !== hub;
      st.areas.forEach((area, a) => { for (const kind of LAND_OF[area.no]) { const big = BIGS.includes(kind), most = Math.max(kind === "sink" ? 3 : 1, Math.round(mine[a].length * OFTEN * (big ? 0.7 : 1))), had = []; for (let n = 0, tries = 0; n < most && tries < 400 && mine[a].length; tries++) {
        const [i, j] = mine[a][lot() * mine[a].length | 0], spots = big ? [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]] : [[i, j]]; if (!spots.every(([u, v]) => land_(u, v)) || (tries < 250 && st.works.some((o) => Math.hypot(o.cx / PLOT - i - 0.5, o.cy / PLOT - j - 0.5) < (o.kind === kind ? 5 : 2.5)))) continue;
        const no = st.works.length; spots.forEach(([u, v], q) => { st.marks[v * nx + u] = "#" + no + ":" + q; }); st.works.push({ no, kind, name: WORKS[kind], area: a, cx: (i + (big ? 1 : 0.5)) * PLOT, cy: (j + (big ? 1 : 0.5)) * PLOT }); had.push(no); n++;
      } } });
    }
    st.make = (k) => {                                         // k 番目の区画。[左, 上, 種類, エリア, あるもの]
      const i = k % nx, j = k / nx | 0; seed = Math.imul(k + 1, 0x9E3779B1) ^ Math.imul(first + 77, 0x85EBCA6B);
      const ox = i * PLOT, oy = j * PLOT, land = shoreOf(coast, ox + PLOT / 2, oy + PLOT / 2), area = areaAt(i, j), [, , , [trees, pines, rocks], [hill, mesa, lake]] = AREAS[st.areas[area].no];
      const bits = { walls: [], plats: [], ramps: [], ponds: [], belts: [], chests: [], hills: [], gusts: [] }, used = [], star = st.areas[area].star, TALL = TALLS[star], mark = st.marks[k]; let kind = land < 0 ? "sea" : "shore";
      const clear = (x, y, a, b, gap) => x >= 62 && y >= 62 && x + a <= PLOT - 62 && y + b <= PLOT - 62 && !used.some(([c, d, e, f]) => x < c + e + gap && x + a > c - gap && y < d + f + gap && y + b > d - gap);
      const put = (a, b, gap, top, look) => { for (let k = 0; k < 8; k++) { const x = of(62, PLOT - 62 - a), y = of(62, PLOT - 62 - b); if (!clear(x, y, a, b, gap)) continue; used.push([x, y, a, b]); if (look) bits.walls.push([ox + x, oy + y, a, b, top, look]); return [x, y]; } return null; };
      const chest = (x, y) => bits.chests.push([ox + x, oy + y]);
      if (mark && mark[0] === "#") { const [no, q] = mark.slice(1).split(":").map(Number); bits.work = no; bits.part = q; kind = st.works[no].kind; craft(bits, kind, q, ox, oy, dice, no); }
      else if (mark && SITES[mark.slice(0, -1)]) { kind = mark.slice(0, -1); const c = +mark.at(-1); site(bits, kind, c & 1, c >> 1, ox, oy); }
      else if (mark) { kind = mark; landmark(bits, mark, ox, oy); }
      else if (land > 640) {
        const r = dice(), mid = i === nx >> 1 && j === ny >> 1; kind = "wild";
        if (r < HUTS && !mid) {                                 // 小屋。まわりに宝箱が3つ
          kind = "hut"; const red = AREAS[st.areas[area].no][0] === "コーンの野原" || dice() < 0.22, [a, b] = red ? [190, 170] : dice() < 0.5 ? [210, 150] : [150, 210], x = of(210, PLOT - 210 - a), y = of(210, PLOT - 210 - b); used.push([x - 70, y - 70, a + 140, b + 140]); bits.walls.push([ox + x, oy + y, a, b, red ? 150 : 130, red ? "barn" : "lodge"]);
          [[x + a / 2, y + b + 52], [x - 52, y + b * 0.4], [x + a + 52, y + b * 0.6]].forEach(([u, v]) => chest(Math.round(u), Math.round(v)));
          if (dice() < 0.6) bits.walls.push([ox + x + a + 14, oy + y - 62, 46, 46]);
        } else if (r < HUTS + TALL && !mid) {                    // 2〜4階だての建物
          kind = "house"; const x = of(190, PLOT - 190 - A_), y = of(190, PLOT - 190 - B_), q = dice(); used.push([x - 70, y - 70, A_ + 140, B_ + 140]); houseBits(bits, ox + x, oy + y, q < 0.45 ? 2 : q < 0.8 ? 3 : 4, dice() < 0.5); bits.gusts.push([ox + x - 48, oy + y + 135, bits.house.floors * FLOOR + 190]);
        } else if (r < HUTS + TALL + hill || mid) {                     // 丘
          kind = "hill"; const q = mid ? 350 : of(210, 340), x = of(q + 64, PLOT - 64 - q), y = of(q + 64, PLOT - 64 - q); bits.hills.push([ox + x, oy + y, q, Math.round(q * (0.26 + dice() * 0.16))]); used.push([x - q * 0.8, y - q * 0.8, q * 1.6, q * 1.6]); if (mid || dice() < 0.3) chest(x, y);
        } else if (r < HUTS + TALL + hill + mesa) {                     // 岩の高台。スロープからも、壁を塗っても登れる
          kind = "mesa"; const a = of(200, 300), b = of(200, 300), z = of(60, 105), long = Math.round(z * 1.5), way = of(0, 3), side = way % 2, x = of(190, PLOT - 190 - a), y = of(190, PLOT - 190 - b), c = 110; bits.plats.push([ox + x, oy + y, a, b, z]);
          bits.ramps.push(way === 0 ? [ox + x + a, oy + y + (b - c >> 1), long, c, z, 0, 0] : way === 2 ? [ox + x - long, oy + y + (b - c >> 1), long, c, 0, z, 0] : way === 1 ? [ox + x + (a - c >> 1), oy + y + b, c, long, z, 0, 1] : [ox + x + (a - c >> 1), oy + y - long, c, long, 0, z, 1]);
          used.push([x - (side ? 20 : 170), y - (side ? 170 : 20), a + (side ? 40 : 340), b + (side ? 340 : 40)]); chest(x + (a >> 1), y + (b >> 1));
        } else if (r < HUTS + TALL + hill + mesa + lake) { kind = "lake"; const q = of(80, 190), x = of(q + 70, PLOT - 70 - q), y = of(q + 70, PLOT - 70 - q); bits.ponds.push([ox + x, oy + y, q]); used.push([x - q - 15, y - q - 15, q * 2 + 30, q * 2 + 30]); }
        if (kind === "wild" && dice() < 0.16) { const q = put(210, 210, 0); if (q) bits.gusts.push([ox + q[0] + 105, oy + q[1] + 105, 1250]); }   // 野原のジャンプ台
        for (let k = of(rocks * 0.5, rocks * 1.3); k > 0; k--) { const a = of(50, 120); put(a, Math.round(a * (0.8 + dice() * 0.4)), 46, of(38, 40 + a * 0.5), "rock"); }
        for (let k = of(trees * 0.6, trees * 1.3); k > 0; k--) put(50, 50, 52, of(190, 270), "tree"); for (let k = of(pines * 0.6, pines * 1.3); k > 0; k--) put(46, 46, 50, of(180, 250), "pine");
        if (kind === "wild" && dice() < 0.07) { const q = put(50, 50, 30); if (q) chest(q[0] + 25, q[1] + 25); }
      }
      bits.high = bits.plats.length ? [...bits.plats, ...bits.ramps] : null; if (bits.high && (kind === "mesa" || bits.work !== undefined)) for (const o of bits.high) o.land = st.areas[area].no;   // 台は、地域の色になる
      bits.chests.from = k * 8; bits.walls.from = k * 16;   // 宝箱の番号は、区画の番号 × 8 ＋ 何こ目か
      return [ox, oy, kind, area, bits];
    };
    return st;
  }
  if (solo) { list.length = 0; [[31, 7, "もちもち島 あさ", "#cfeaff", "#3f94bd"], [57, 3, "もちもち島 ゆうがた", "#ffd2a8", "#b86f5e"], [91, 5, "もちもち島 よる", "#262a57", "#1d3357"]].forEach(([a, b, name, sky, sea], n) => { let made = null; Object.defineProperty(list, n, { enumerable: true, get: () => made ||= island(solo * a + b, name, sky, sea, NX, NY) }); }); }   // とても広いので、使う島だけ、使うときに作る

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
  // サバイバルでは、建物も段も区画のふちからはなれているので、その区画だけを調べればいい
  const plotNo = (st, k) => st.made[k] ||= st.make(k), plotIn = (st, x, y) => plotNo(st, Math.max(0, Math.min(NY - 1, Math.floor(y / PLOT) || 0)) * NX + Math.max(0, Math.min(NX - 1, Math.floor(x / PLOT) || 0)));
  // 建物の中の床と階段。区画に建物がなければ null
  const indoors = (x, y) => { if (!solo) return null; const b = plotIn(Stage.current, x, y)[4], h = b.house; return h && x > h.x - 20 && x < h.x + h.w + 20 && y > h.y - 20 && y < h.y + h.h + 20 ? b : null; };
  const inRect = (q, x, y, r = 0) => x > q[0] - r && x < q[0] + q[2] + r && y > q[1] - r && y < q[1] + q[3] + r, stair = (q, y) => q[4] + (q[5] - q[4]) * Math.max(0, Math.min(1, (q[1] + q[3] - y) / q[3]));   // 階段は、y が小さい方へのぼる
  // 床板や階段にぶつかるか。r があるのは人（階段の横や、うら側から入れない）、0 は弾
  const boards = (x, y, z, r) => { const b = indoors(x, y); return !!b && (b.flights.some((q) => inRect(q, x, y) && z > q[4] - (r ? 10 : 0) && z < stair(q, y) - (r ? 18 : 2)) || (!r && b.slabs.some((q) => inRect(q, x, y) && z < q[4] && z > q[4] - SLAB))); };
  // はっきりした段とスロープの高さ。何もなければ 0
  // 近くに段のない所が多いので、床を 64 ごとの升に分けて、升の中（まわり 32 まで）にある段だけを調べる
  const PART = 64, PX = Math.ceil(W / PART), PY = Math.ceil(H / PART), parts = (all) => {
    const out = Array.from({ length: PX * PY }, () => null);
    for (const q of all) { const [x, y, w, h] = q.c ? [q.c[0] - q.c[2], q.c[1] - q.c[2], q.c[2] * 2, q.c[2] * 2] : q; for (let j = Math.max(0, Math.floor((y - 32) / PART)); j <= Math.min(PY - 1, Math.floor((y + h + 32) / PART)); j++) for (let i = Math.max(0, Math.floor((x - 32) / PART)); i <= Math.min(PX - 1, Math.floor((x + w + 32) / PART)); i++) (out[j * PX + i] ||= []).push(q); }
    return out;
  };
  const partAt = (st, x, y) => solo ? (x < 0 || y < 0 || x >= W || y >= H ? null : plotIn(st, x, y)[4].high) : x < 0 || y < 0 || x >= W || y >= H ? null : (st.parts ||= parts([...st.plats, ...st.ramps]))[(y / PART | 0) * PX + (x / PART | 0)];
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
  const wallsAt = (x, y, r) => solo ? plotIn(Stage.current, x, y)[4].walls : r > REACH ? Stage.current.walls : boxes[Math.floor(y / BOX) * BX + Math.floor(x / BOX)] || (x < 0 || y < 0 || x > W || y > H ? Stage.current.walls : none);
  const topOf = (w) => { let t = tops.get(w); if (t === undefined) tops.set(w, t = Stage.wallTop(w)); return t; };
  function sortWalls() {
    boxes = []; tops = new Map(); if (solo) return;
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
  // rain＝落ちた所へ空からふる星（n＝数、wide＝ちらばる広さ）。wave＝床を走る波（n＝つぶの数、half＝開く角度、far＝走る長さ、push＝敵を押す長さ）
  // parry＝ふってからこの秒数の間、とどく所に来た弾をはね返す
  const ARMS = [
    { kind: 0, name: "バシャバシャ", about: "連射しやすい基本の武器", ball: fast(1.5, { v: 660, g: 900, hold: 0.42 }), cost: 3, cool: 0.11, spread: 0.07, dmg: 24, paint: 22, trail: 9, size: 6, fan: [0], range: 190 },
    { kind: 1, name: "めんぼう", about: "ころがして太く塗る。ふりおろしも", ball: fast(1.5, { v: 480, g: 900, hold: 0.6, rise: 56, ahead: 14, far: 180 }), cost: 8, cool: 0.55, spread: 0.04, dmg: 34, paint: 15, trail: 4.5, size: 5, fan: [-0.4, -0.2, 0, 0.2, 0.4], wide: [-13, 0, 13], touch: 28, press: 250, crush: 62, eat: 9, run: 205, range: 110 },
    { kind: 2, name: "ストロー鉄砲", about: "長押しでためて、遠くを撃つ", ball: null, len: [180, 340], power: [38, 72], speed: 1.15, thrift: 0.75, range: 380 },
    { kind: 3, name: "おたま", about: "山なりに飛ぶ大つぶを3つ。落ちた所でもはねる", ball: splash, cost: 6, cool: 0.6, spread: 0.03, dmg: 52, paint: 34, trail: 8, size: 9, fan: [-0.15, 0, 0.15], range: 170 },
    { kind: 4, name: "専用武器", about: "もちたぴ：大爆発のもちもち砲／こーん：広い計算ふで。来た弾をはね返す／ほし：投げた所に、空から星がふってくるステッキ／ウーパー：床を走る波で、敵を押し流すポンプ", by: [null,
      { name: "もちもち砲", ball: { ...cannon, blast: 80 }, cost: 35, cool: 1.35, range: 230 },
      { name: "計算ふで", ball: null, reach: 105, half: 0.9, dmg: 42, cost: 12, cool: 0.55, range: 105, parry: 0.25 },
      { name: "ほしふらしステッキ", ball: { ...cannon, blast: 32 }, rain: { n: 3, wide: 30, blast: 46, power: 0.6 }, cost: 28, cool: 1.05, range: 230 },
      { name: "ざぶざぶポンプ", ball: null, wave: { n: 5, half: 0.22, far: 170, v: 300, push: 45 }, dmg: 42, cost: 14, cool: 0.75, range: 150 }] },
    { kind: 2, price: 2000, name: "スコープストロー", about: "ためると画面が拡大。射程がとても長いけど、ためるのはゆっくり", from: "ストロー鉄砲", ball: null, len: [280, 760], power: [30, 80], speed: 0.85, scope: true, range: 700 },
    { kind: 0, price: 1000, name: "シャワーバシャ", about: "こまかい弾をまきちらして、すごい速さで塗る。1発は弱い", from: "バシャバシャ", ball: fast(1.5, { v: 580, g: 900, hold: 0.38 }), cost: 1.5, cool: 0.07, spread: 0.2, dmg: 13, paint: 20, trail: 9, size: 5, fan: [0], range: 150 },
    { kind: 0, price: 1500, name: "みつまたバシャ", about: "3方向に同時に撃つ。近くで全部当てると強い", from: "バシャバシャ", ball: fast(1.5, { v: 620, g: 900, hold: 0.36 }), cost: 7, cool: 0.32, spread: 0.02, dmg: 22, paint: 20, trail: 8, size: 6, fan: [-0.16, 0, 0.16], range: 150 },
    { kind: 1, price: 1500, name: "でかめんぼう", about: "塗るはばが約2倍。でも足がおそく、ふりおろしもゆっくり", from: "めんぼう", ball: fast(1.5, { v: 500, g: 900, hold: 0.6, rise: 56, ahead: 14, far: 195 }), cost: 12, cool: 0.85, spread: 0.04, dmg: 44, paint: 17, trail: 5, size: 7, fan: [-0.5, -0.25, 0, 0.25, 0.5], wide: [-30, -15, 0, 15, 30], touch: 42, press: 300, crush: 62, eat: 13, run: 165, range: 110 },
    { kind: 3, price: 2000, name: "ぴょんぴょんおたま", about: "床で何回でもはねて、塗りながら進む。何かに当たるか、落ちると止まる", from: "おたま", ball: fast(1.35, { v: 300, g: 620, high: false }), cost: 8, cool: 0.45, spread: 0.03, dmg: 46, paint: 30, size: 9, fan: [0], bounce: true, range: 150 },
    { kind: 4, price: 3000, name: "専用武器・改", about: "もちたぴ：分裂するもち砲／こーん：まわり全部をなぎはらうふで／ほし：7つの星が、広くふりそそぐステッキ／ウーパー：まわり全部へ広がる大波。ふでは、来た弾もはね返す", from: "専用武器", by: [null,
      { name: "ぶんれつもち砲", ball: { ...cannon, blast: 58 }, split: 3, cost: 38, cool: 1.35, range: 230 },
      { name: "ぐるぐる計算ふで", ball: null, reach: 82, half: Math.PI, dmg: 38, cost: 14, cool: 0.6, range: 78, parry: 0.25 },
      { name: "りゅうせいぐんステッキ", ball: { ...cannon, blast: 32 }, rain: { n: 7, wide: 82, blast: 42, power: 0.45 }, cost: 36, cool: 1.3, range: 230 },
      { name: "ぐるぐる大波", ball: null, wave: { n: 16, half: Math.PI, far: 82, v: 260, push: 45 }, dmg: 36, cost: 15, cool: 0.85, range: 74 }] },
    // back＝もどり始めるまでの秒 / spin＝撃ち続けると速くなる / home＝敵の方へ曲がる速さ / burst＝空ではじける数 / pound＝たたく広さ
    { kind: 2, price: 1800, name: "はやうちストロー", about: "すぐにたまるストロー。遠くへは届かないけど、つぎつぎ撃てる", from: "ストロー鉄砲", ball: null, len: [150, 150], power: [26, 34], speed: 2.6, thrift: 0.5, range: 260 },
    { kind: 0, price: 2500, name: "せんべいブーメラン", about: "まっすぐ飛んで、手元にもどってくる。行きと帰りの2回当たり、敵をつらぬく", ball: fast(2, { v: 400, g: 0 }), back: 0.25, len: [200, 0], cost: 8, cool: 0.62, spread: 0.01, dmg: 40, paint: 26, trail: 34, size: 9, fan: [0], range: 170 },
    { kind: 0, price: 2500, name: "ぽんぽんガトリング", about: "撃ち続けると、どんどん連射が速くなる。撃っている間は足がおそい", ball: fast(1.5, { v: 680, g: 900, hold: 0.42 }), spin: 1.3, cost: 1.7, cool: 0.065, spread: 0.1, dmg: 15, paint: 20, trail: 9, size: 6, fan: [0], range: 200 },
    { kind: 0, price: 3000, name: "おっかけだんご", about: "近くの敵の方へ曲がって飛ぶ。1発は弱い", ball: fast(1.5, { v: 340, g: 500, hold: 0.6 }), home: 3, cost: 5, cool: 0.24, spread: 0.05, dmg: 31, paint: 27, trail: 12, size: 8, fan: [0], range: 200 },
    { kind: 3, price: 3000, name: "はなびづつ", about: "ねらった所の空ではじけて、まわりに火花がふりそそぐ。広く塗れる", ball: fast(1.35, { v: 400, g: 600, high: true }), burst: 9, cost: 16, cool: 1, spread: 0.02, dmg: 75, paint: 32, size: 11, fan: [0], range: 230 },
    { kind: 5, price: 2000, name: "もちつききね", about: "目の前をドスンとたたく。とても強く、前の床に塗れるひびが走る。ふるのはおそい", ball: null, pound: 54, ahead: 72, wave: 215, reach: 124, half: 0.5, dmg: 85, cost: 13, cool: 0.8, range: 104 },
    { kind: 5, price: 2000, name: "だんごぐし", about: "細長くつく。ふでより遠くまで届くけど、はばはせまい", ball: null, reach: 165, half: 0.15, dmg: 36, cost: 7, cool: 0.34, wide: 9, range: 145 },
    { kind: 0, price: 2500, name: "さくらふぶき", about: "花びらを7まい、広くまきちらす。遠くへは届かないけど、近くで全部当てると強い", ball: fast(1.5, { v: 430, g: 500, hold: 0.3 }), cost: 9, cool: 0.42, spread: 0.06, dmg: 14, paint: 17, trail: 6, size: 5, fan: [-0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45], range: 125 },
    { kind: 3, price: 2500, name: "ポップコーンポン", about: "ポップコーンを3つぶ飛ばす。床ではねまわって、塗りながら進む", ball: fast(1.35, { v: 330, g: 620, high: false }), cost: 12, cool: 0.62, spread: 0.04, dmg: 32, paint: 23, size: 7, fan: [-0.22, 0, 0.22], bounce: true, range: 150 },
    { kind: 0, price: 3000, name: "すいせいペン", about: "ほうき星がまっすぐ飛んで、通った所に太い線をひく", ball: fast(1.5, { v: 700, g: 900, hold: 0.55 }), cost: 11, cool: 0.55, spread: 0.01, dmg: 48, paint: 27, trail: 22, size: 9, fan: [0], range: 240 },
    { kind: 0, price: 2500, name: "しゃぼんガン", about: "大きなあわが、ふわふわゆっくり飛ぶ。道をふさぐのが得意", ball: { v: 250, g: 70, hold: 0.45 }, cost: 6, cool: 0.3, spread: 0.06, dmg: 36, paint: 36, trail: 9, size: 12, fan: [0], range: 150 },
    // 伝説の武器（legend）：サバイバルの箱からだけ出る。nosub＝サブ武器を持てない / slash＝左クリックで切る / drop＝自分の上から落ちる / fly＝飛ぶ斬撃 / lunge＝ふみこむ長さ
    { kind: 0, legend: true, name: "銃剣", about: "右クリックで弾、左クリックで切る。サブ武器は持てない", ball: fast(1.5, { v: 700, g: 900, hold: 0.45 }), cost: 3.5, cool: 0.13, spread: 0.03, dmg: 32, paint: 22, trail: 9, size: 7, fan: [0], range: 220, nosub: true, slash: { reach: 88, half: 0.75, dmg: 70, cost: 6, cool: 0.5 } },
    { kind: 5, legend: true, name: "大餅", about: "右クリックで、自分のいる所に大きな餅を落とす。サブ武器は持てない", ball: null, drop: { blast: 130, power: 1.3, high: 300, v: 620 }, cost: 30, cool: 1.3, range: 95, nosub: true },
    { kind: 5, legend: true, name: "刀", about: "右クリックで、ふみこんで切る。床を塗りながら斬撃が飛ぶ", ball: null, reach: 92, half: 0.9, dmg: 55, lunge: 48, fly: { ...fast(1.5, { v: 560, g: 900, hold: 0.45 }), spread: 0.01, dmg: 45, paint: 30, trail: 20, size: 14, skin: 93 }, cost: 10, cool: 0.55, range: 130 },
  ], LEGENDS = ARMS.map((_, i) => i).filter((i) => ARMS[i].legend), LEGEND = { box: 0.02, prize: 0.6 };   // 伝説の武器が出る割合：ふつうの宝箱 / 特別な箱と大物のごほうび
  // サブ武器の表。0 はみんなが最初から持っている。cost＝エネルギー、life＝床に出ている秒、max＝1人が同時に置ける数、near＝効く広さ
  // サブ武器の表。hp＝敵にこわされるまでの強さ（ないものは、こわせない）
  const SUBS = [
    { name: "もち爆弾", about: "投げて、床に落ちて少しすると爆発", cost: 50, life: 0.7, max: 9, near: 0 },
    { name: "ころころ爆弾", price: 1000, about: "まっすぐ転がって塗り、敵や壁に当たると爆発", cost: 45, life: 2.4, max: 9, near: 28, hp: 30 },
    { name: "ねばねばトラップ", price: 1200, about: "床にしかける。敵がふむと爆発し、しばらく足がおそくなる", cost: 40, life: 30, max: 2, near: 36, hp: 40 },
    { name: "かいふくポット", price: 1500, about: "置いた近くにいる味方と自分のHPが回復する", cost: 55, life: 7, max: 1, near: 80, hp: 70 },
    { name: "くるくるシャワー", price: 1500, about: "置くと、まわりを塗り続ける。近い敵には少しダメージ", cost: 55, life: 8, max: 1, near: 78, hp: 70 },
    { name: "とびうつり玉", price: 2500, about: "遠くまで飛ぶ。落ちた場所に、一瞬で移動する", cost: 60, life: 0, max: 1, near: 0, ball: { v: 1061, g: 1125 } },
    { name: "はじけるコーン", price: 1500, about: "置くとポンポンはじけて、まわりにポップコーンをまきちらす。広く塗れる", cost: 45, life: 1.8, max: 2, near: 90, hp: 60 },
    { name: "せんべいバリア", price: 2000, about: "大きなせんべいの壁を立てて、敵の弾をふせぐ。味方の弾は通る。撃たれ続けるとわれる", cost: 50, life: 8, max: 1, near: 44, hp: 260 },
    { name: "すいこみもち", price: 2500, about: "広いはんいの敵を、逃げられない強さで引きよせてから、小さく爆発する", cost: 60, life: 1.7, max: 1, near: 500, hp: 50 },
    { name: "ぴゅんぴゅんソーダ", price: 1200, about: "ソーダの水たまりを作る。ふんだ味方と自分は、しばらく足が速くなる", cost: 45, life: 10, max: 1, near: 55, hp: 40 },
    { name: "おいかけひよこ", price: 2000, about: "もちのひよこが、床を塗りながら近くの敵を追いかけて爆発する", cost: 50, life: 4.5, max: 2, near: 26, hp: 30 },
    { name: "ぴょんぴょん台", price: 2000, about: "置いた台に自分やなかまがのると、高くとび上がる。高い所へ行ける", cost: 45, life: 14, max: 1, near: 30, hp: 70 },
    { name: "あわのまもり", price: 2000, about: "あわのドームの中にいる自分となかまは、受けるダメージが4割へる", cost: 55, life: 7, max: 1, near: 82, hp: 80 },
  ];
  // CPU の人たち。name＝もちたぴ / こーん / ほし / ウーパーの名前、kind＝どんな人か
  // skill＝うまさの足し引き、bold＝強気、deep＝よく行く深さ（0＝自分の陣地 1＝相手の陣地）、pal＝なかまについて行く、sneak＝待ちぶせ
  // hop＝よくとぶ、push＝みこしに乗りたがる、sub＝サブ武器ずき、lazy＝ぼーっとする、joy＝よろこぶ、arm＝いつもの武器
  const FOLKS = [
    { name: ["もちごろう", "コーンたろう", "ほしごろう", "ウパたろう"], kind: "あばれんぼう", skill: 0.02, bold: 1, deep: 0.65, pal: 0, sneak: 0, hop: 0.8, push: 0.7, sub: 0.8, lazy: 0.4, joy: 0.7, arm: 0 },
    { name: ["もちぬり", "コーンぬり", "ほしぬり", "ウパぬり"], kind: "ぬりぬり職人", skill: 0, bold: 0.35, deep: 0.42, pal: 0, sneak: 0, hop: 0.2, push: 0.2, sub: 0.7, lazy: 0.5, joy: 0.1, arm: 1 },
    { name: ["しのびもち", "かげコーン", "しのびぼし", "かげウーパー"], kind: "待ちぶせ名人", skill: 0.08, bold: 0.6, deep: 0.6, pal: 0, sneak: 0.85, hop: 0.3, push: 0.1, sub: 1, lazy: 0.3, joy: 0, arm: 4 },
    { name: ["もちすな", "とおうちコーン", "とおぼし", "とおうちウパ"], kind: "遠くから一発", skill: 0.08, bold: 0.25, deep: 0.45, pal: 0.2, sneak: 0.15, hop: 0.1, push: 0.15, sub: 0.7, lazy: 0.4, joy: 0.2, arm: 2 },
    { name: ["もちまもり", "コーンのたて", "ほしまもり", "ウパのたて"], kind: "守りのかなめ", skill: 0.03, bold: 0.5, deep: 0.28, pal: 0.2, sneak: 0.2, hop: 0.3, push: 0.95, sub: 1.2, lazy: 0.4, joy: 0.2, arm: 3 },
    { name: ["もちまる", "コーンまる", "ほしまる", "ウパまる"], kind: "なかま思い", skill: 0, bold: 0.6, deep: 0.5, pal: 0.95, sneak: 0, hop: 0.4, push: 0.9, sub: 1.2, lazy: 0.4, joy: 0.5, arm: 0 },
    { name: ["もちのすけ", "のんびりコーン", "ほしのすけ", "のんびりウパ"], kind: "のんびりや", skill: -0.18, bold: 0.45, deep: 0.38, pal: 0.3, sneak: 0, hop: 0.2, push: 0.4, sub: 0.5, lazy: 2, joy: 0.4, arm: 3 },
    { name: ["もちキング", "キングコーン", "スターキング", "キングウーパー"], kind: "エース", skill: 0.2, bold: 0.8, deep: 0.55, pal: 0, sneak: 0.2, hop: 1, push: 0.5, sub: 1.3, lazy: 0, joy: 0.3, arm: 0 },
    { name: ["うらもち", "うらコーン", "うらぼし", "うらウーパー"], kind: "うら取り", skill: 0.04, bold: 0.55, deep: 0.82, pal: 0, sneak: 0.35, hop: 0.4, push: 0.05, sub: 0.8, lazy: 0.3, joy: 0.2, arm: 1 },
    { name: ["もちぴょん", "はねコーン", "ほしぴょん", "はねウーパー"], kind: "おちょうしもの", skill: -0.06, bold: 0.85, deep: 0.55, pal: 0.3, sneak: 0, hop: 2.6, push: 0.6, sub: 1.6, lazy: 1, joy: 1, arm: 4 },
  ];
  // サバイバルのアイテム。番号＝種類 × 4 ＋ レベル（0〜2 は Lv1〜3、3 は最強クラス。最強には大きな弱点がある）
  // lv＝効き目の倍率。種類は upgrades.js の KINDS のほか、blur＝ブレ guard＝受けるダメージ regen・spfill・refill＝自然回復・SP・エネルギーのもどり
  // fit(武器)＝その武器につけられるか。1つの武器に、1種類につき1つ。body＝体につける物
  const EXTRAS = [
    { name: "ブレどめグリップ", about: "弾がブレにくくなる", color: "#39c0ff", fit: (a) => a.spread >= 0.03, lv: [{ blur: 0.7 }, { blur: 0.5 }, { blur: 0.3 }, { blur: 0, speed: 0.78 }], top: "まったくブレない！ でも足がおそい" },
    { name: "れんしゃバネ", about: "連射やためるのが速くなる", color: "#ffb02e", fit: (a) => !a.pound, lv: [{ rate: 1.1 }, { rate: 1.18 }, { rate: 1.27 }, { rate: 1.55, attack: 0.72, blur: 1.8 }], top: "ものすごい連射！ でもダメージがへって、ブレる" },
    { name: "げきからパワー", about: "ダメージが上がる", color: "#ff5a4e", fit: () => true, lv: [{ attack: 1.1 }, { attack: 1.18 }, { attack: 1.27 }, { attack: 1.6, rate: 0.68 }], top: "ものすごいダメージ！ でも連射がおそい" },
    { name: "ひろびろノズル", about: "塗りが広くなる", color: "#b98bff", fit: (a) => a.kind !== 2 && a.kind !== 5, lv: [{ paint: 1.12 }, { paint: 1.22 }, { paint: 1.35 }, { paint: 1.7, attack: 0.7 }], top: "ものすごく広く塗れる！ でもダメージがへる" },
    { name: "おおきなタンク", about: "エネルギーがたくさん入る", color: "#4fd08a", fit: () => true, lv: [{ tea: 1.25 }, { tea: 1.5 }, { tea: 1.8 }, { tea: 2.6, speed: 0.82 }], top: "ものすごく入る！ でも重くて足がおそい" },
    { name: "かるわざベルト", about: "足が速くなる。近くで戦う武器だけ", color: "#ff8fc0", fit: (a) => a.kind === 1 || !!a.reach || !!a.wave, lv: [{ speed: 1.05 }, { speed: 1.09 }, { speed: 1.14 }, { speed: 1.3, guard: 1.4 }], top: "ものすごく速い！ でも受けるダメージがふえる" },
    { body: true, name: "しぜんかいふくバッジ", about: "HPが自然にもどるようになる", color: "#ff6f91", lv: [{ regen: 0.3 }, { regen: 0.5 }, { regen: 0.8 }, { regen: 1.8, hp: 0.75 }], top: "すごい速さでもどる！ でも最大HPがへる" },
    { body: true, name: "SPチャージバッジ", about: "SPがたまるようになる", color: "#ffd23f", lv: [{ spfill: 0.7 }, { spfill: 1 }, { spfill: 1.3 }, { spfill: 2.2, attack: 0.8 }], top: "ものすごくたまる！ でもダメージがへる" },
    { body: true, name: "エネルギーバッジ", about: "エネルギーがふつうにもどるようになる", color: "#35d0c0", lv: [{ refill: 1 }, { refill: 1.5 }, { refill: 2.1 }, { refill: 4, tea: 0.6 }], top: "ものすごく速くもどる！ でも入る量がへる" },
    { body: true, name: "タフもちバッジ", about: "最大HPが上がる", color: "#ff9f5a", lv: [{ hp: 1.12 }, { hp: 1.22 }, { hp: 1.35 }, { hp: 1.8, speed: 0.8 }], top: "ものすごくタフ！ でも足がおそい" },
    { body: true, armor: [50, 75, 100, 150], name: "アーマー", about: "HPより先にへる、青いバーがつく。自然には直らない", color: "#5b8cff", lv: [{}, {}, {}, { speed: 0.84 }], top: "とてもかたい！ でも重くて足がおそい" },
  ];
  // 使うアイテム。番号は 50 から。time＝使うのにかかる秒、stack＝1つのわくに重ねられる数、odds＝出やすさ
  const USES = [
    { name: "ばんそうこう", about: "HPが35もどる", color: "#ffc9a3", time: 1.4, stack: 5, odds: 5, hp: 35 },
    { name: "医療キット", about: "HPが全部もどる。使うのに時間がかかる", color: "#ff4d5e", time: 4, stack: 2, odds: 2, hp: 9999 },
    { name: "エナジーおしるこ", about: "エネルギーが満タンになって、少しの間 足が速くなる", color: "#8a4b3a", time: 1.6, stack: 3, odds: 2, tea: 100, fizz: 10 },
    { name: "アーマーのり", about: "アーマーが50直る", color: "#5b8cff", time: 2, stack: 4, odds: 3, armor: 50 },
  ];
  const itemOf = (id) => id >= 50 ? USES[id - 50] : EXTRAS[id >> 2], itemName = (id) => id >= 50 ? USES[id - 50].name : EXTRAS[id >> 2].name + (id % 4 === 3 ? " 最強" : " Lv" + (id % 4 + 1));
  const fits = (id, weapon, team) => id < 24 && EXTRAS[id >> 2].fit(Stage.arm(weapon, team));
  // サバイバルの「なわばり」：島の中の、自分（の組）の色の割合が多いほど Lv が上がって、遠くの敵まで地図に映るようになる（回復は、バッジの役目なので入れない）
  // need＝いちばん小さい島（10人）で、そのLvになる割合（％）。広い島ほど・組の人数が少ないほど、少なくてよい。see＝Lvごとの、敵が地図に映る遠さ（10＝1m。0番はだれでも）
  const TURF = { base: 1.55e9, size: [1, 0.45, 0.75, 1], need: [0, 0.1, 0.3, 0.6, 1, 1.5], see: [1500, 2500, 4000, 6000, 9000, 14000], call: 0.12, most: 0.8, near: [600, 1800] };   // call＝Lv1つごとの、島のイベントを自分たちの近くへ呼ぶ確率（全部の組を足して most まで）。near＝どのくらい近くか
  const ROUND = ["leg", "tank", "tree", "pine", "corn", "silo", "windmill", "dome", "rocket", "stack", "lantern"];   // 見た目が丸い物
  const SLICK = ["wall", "leg", "tank", "tree", "pine", "corn", "silo", "windmill", "clock", "crane", "pylon", "torii", "yagura", "dome", "rocket", "rock", "brick", "turret", "stack", "gatepost", "lantern", "mast", "hedge", "cannon", "machine", "sluice"];
  class Big { constructor(cols, rows, none = 0) { Object.assign(this, { cols, none, wide: Math.ceil(cols / 64), tiles: [] }); } tile(k) { return ((k / this.cols | 0) >> 6) * this.wide + (k % this.cols >> 6); } get(k) { const t = this.tiles[this.tile(k)]; return t ? t[((k / this.cols | 0) & 63) << 6 | k % this.cols & 63] : this.none; } set(k, v) { (this.tiles[this.tile(k)] ||= new Uint8Array(4096).fill(this.none))[((k / this.cols | 0) & 63) << 6 | k % this.cols & 63] = v; } clear() { this.tiles = []; } }   // 広い島の升目。64×64 ずつに分けて、使った所だけ覚える
  // 今日のお題。毎日、日本の0時に変わって、みんな同じ3つ。k＝数えるもの（upgrades.js の tally）
  const QUESTS = [
    [["play", 2, "対戦を2回さいごまで遊ぶ"], ["paint", 60, "ぬりで60ポイントかせぐ"], ["ko", 5, "5人たおす"]],
    [["win", 1, "どのルールでもいいから1回勝つ"], ["chain", 2, "やられずに、続けて2人たおす"], ["ko", 10, "10人たおす"]],
    [["box", 8, "サバイバルで、宝箱を8こ開ける"], ["drive", 300, "サバイバルで、大福カーで300m走る"], ["half", 1, "サバイバルで、半分より上まで残る"], ["gift", 1, "サバイバルで、空からの箱を開ける"], ["lord", 150, "島のぬしに、150ダメージあたえる"], ["saved", 1, "サバイバルの組で、なかまを助け起こすか、鐘で呼びもどす"]],
  ], today = (t = Date.now()) => Math.floor((t + 9 * 3600e3) / 86400e3), questsOf = (day) => { const out = []; QUESTS.forEach((list, n) => { let i = (day * 7 + n * 3 + Math.floor(day / list.length)) % list.length; while (out.some((q) => q[0] === list[i][0])) i = (i + 1) % list.length; out.push(list[i]); }); return out; };   // 同じ種類は、1日に2つ出さない
  // キャラ。price がないものは、はじめから使える。up＝能力の倍率（game.js の c.b にかける）。並びの番号がそのままセーブに入るので、とちゅうに足さない
  const CAST = [
    { name: "もちたぴ", kind: 1, about: "体力が多い", up: {} }, { name: "こーん", kind: 2, about: "連射が速い", up: {} },
    { name: "ほし", kind: 3, about: "高くジャンプできる", up: {} }, { name: "ウーパー", kind: 4, about: "HPのもどりが早い", up: {} },
    { name: "よもぎん", kind: 1, price: 2000, look: "緑の草もち", about: "なかまに弾を当てたときの回復が1.6倍", up: { care: 1.6 } },
    { name: "きなこん", kind: 1, price: 2000, look: "きな粉まみれのおもち", about: "足が8%速い。体力は10%少ない", up: { speed: 1.08, hp: 0.9 } },
    { name: "さくらん", kind: 1, price: 2500, look: "葉っぱのマントの桜もち", about: "自分の色にもぐると18%速く泳げて、CPUに気づかれにくい", up: { swim: 1.18, hush: 0.6 } },
    { name: "ポップん", kind: 2, price: 3000, look: "はじけたポップコーン", about: "空中で、もう1回ジャンプできる", up: { hops: 2 } },
    { name: "やきとん", kind: 2, price: 2500, look: "こんがり焼きもろこし", about: "近くの敵へのダメージが15%多い。足は5%おそい", up: { close: 1.15, speed: 0.95 } },
    { name: "ひげろう", kind: 2, price: 2000, look: "長いひげのおじいさんコーン", about: "エネルギーが30%多い。連射は6%おそい", up: { tea: 1.3, rate: 0.94 } },
    { name: "ながれん", kind: 3, price: 2500, look: "しっぽのある流れ星", about: "空中にいる間、25%速く動ける", up: { air: 1.25 } },
    { name: "つきみん", kind: 3, price: 2000, look: "月のかざりのねむそうな星", about: "ふわふわと、ゆっくり落ちる", up: { float: 0.4 } },
    { name: "たいよん", kind: 3, price: 2500, look: "めらめらした太陽の星", about: "SPが15%早くたまる", up: { sp: 1.15 } },
    { name: "くろっぱ", kind: 4, price: 2000, look: "夜の色のウーパー", about: "敵の色の上でも、あまりおそくならない", up: { mire: 1.5 } },
    { name: "きんうぱ", kind: 4, price: 3000, look: "金ピカのウーパー", about: "試合でもらえるポイントが10%多い", up: { coin: 0.1 } },
    { name: "ねばうぱ", kind: 4, price: 3000, look: "ねばねばをかぶったウーパー", about: "やられそうな攻撃を、1回だけHP1でこらえる", up: { grit: 1 } },
  ];
  // 育つとえらべるSPの形。[名前, 説明]
  const FORMS = [null, [["長くころがる", "ころころの時間が1.35倍"], ["どっしり", "ころころで塗る幅が1.4倍"]], [["長持ち", "機械が1.4倍長く動く"], ["ふたごの機械", "機械を2台まで置ける"]],
    [["おかわり", "使ったあと、ゲージが35%のこる"], ["大爆発", "最後の爆発が1.4倍広い"]], [["大波", "波が4回になる。最後の波がいちばん広い"], ["いやしの波", "なかまの回復が1.7倍"]]];
  const FORM_LV = 3, TOP_LV = 10, needFor = (lv) => 150 * lv * (lv - 1), levelFor = (xp) => { let n = 1; while (n < TOP_LV && xp >= needFor(n + 1)) n++; return n; };   // 経験は、試合でもらったポイントと同じだけふえる
  // 技カード。2まいまでつけられる
  const CARDS = [
    { name: "いきおい", ups: ["敵をたおすと、5.2秒間、足が25%速くなる", "敵をたおすと、6.4秒間、足が25%速くなる"], price: 800, about: "敵をたおすと、4秒間、足が25%速くなる" }, { name: "どすん着地", ups: ["ジャンプから着地すると、まわりを塗る（広さ1.3倍）", "ジャンプから着地すると、まわりを塗る（広さ1.6倍）"], price: 800, about: "ジャンプから着地すると、まわりを塗る" },
    { name: "ひとくち休み", ups: ["敵をたおすと、HPが52もどる", "敵をたおすと、HPが64もどる"], price: 1000, about: "敵をたおすと、HPが40もどる" }, { name: "まんたん", ups: ["敵をたおすと、エネルギーが満タンになって、HPも12もどる", "敵をたおすと、エネルギーが満タンになって、HPも24もどる"], price: 800, about: "敵をたおすと、エネルギーが満タンになる" },
    { name: "火事場のもち力", ups: ["HPが30%より少ない間、足が39%速くなる", "HPが30%より少ない間、足が48%速くなる"], price: 800, about: "HPが30%より少ない間、足が30%速くなる" }, { name: "おきみやげ", ups: ["やられると、その場で爆発して大きく塗る（広さ1.3倍）", "やられると、その場で爆発して大きく塗る（広さ1.6倍）"], price: 1000, about: "やられると、その場で爆発して大きく塗る" },
    { name: "とびだし", ups: ["もぐった所から出て1秒間、ダメージが26%多い", "もぐった所から出て1秒間、ダメージが32%多い"], price: 1000, about: "もぐった所から出て1秒間、ダメージが20%多い" }, { name: "出だし好調", ups: ["出てきてから8秒間、受けるダメージが39%少ない", "出てきてから8秒間、受けるダメージが48%少ない"], price: 800, about: "出てきてから8秒間、受けるダメージが30%少ない" },
  ], HOLD = 2, FUSE = 10, CARD_TOP = 3, CARD_POW = [0, 1, 1.3, 1.6];   // 同じ技カード FUSE まいで1つ上へ。CARD_POW＝Lvごとの効き目の倍率（ups＝Lv2・Lv3 の説明）
  const deckOf = (p, id) => p?.deck?.[id] || [p?.cards?.includes(id) ? 1 : 0, 0, 0], cardLv = (p, id) => deckOf(p, id).findLastIndex((n) => n > 0) + 1, cardWorth = (p, id) => deckOf(p, id).reduce((a, n, i) => a + n * FUSE ** i, 0);   // 持っている枚数（Lv1〜3）・いちばん上のLv・Lv1で数えた枚数
  const CARD_MORE = 0.5, cardCost = (p, id, n = 1) => Math.round(CARDS[id].price * (cardWorth(p, id) ? n * CARD_MORE : 1 + (n - 1) * CARD_MORE));   // n枚買うねだん。同じ技は、2まい目から CARD_MORE 倍
  // 同じ種類の強化を3つつけると出るおまけ
  const SETS = { attack: "敵をたおすと、そこに色がどばっと広がる", hp: "敵の色の上でも、HPがへらない", heal: "もぐっている間、近くのなかまも回復する", sp: "出てくるとき、SPが30%たまっている", speed: "ジャンプが3割高くなる", rate: "うち続けると、連射がだんだん速くなる（最大20%）", tea: "もぐったときの、エネルギーのもどりが1.6倍", paint: "歩いた所も、少しずつ塗れる" }, TRIO = 3;
  // 武器の改造。武器ごとに、いちど道具を買えば、えらび直しは自由
  const MODS = [["改造なし", "もとのまま", {}], ["はやうち", "連射＋12%・ダメージ−10%", { rate: 1.12, attack: 0.9 }], ["ずっしり", "ダメージ＋12%・連射−10%", { attack: 1.12, rate: 0.9 }], ["ひろぬり", "塗り＋12%・ダメージ−8%", { paint: 1.12, attack: 0.92 }], ["しょうエネ", "エネルギー＋25%・連射−5%", { tea: 1.25, rate: 0.95 }]], MOD_PRICE = 600;
  const Stage = { QUESTS, today, questsOf, CAST, FORMS, FORM_LV, TOP_LV, needFor, levelFor, CARDS, HOLD, FUSE, CARD_TOP, CARD_POW, deckOf, cardLv, cardWorth, CARD_MORE, cardCost, SETS, TRIO, MODS, MOD_PRICE,
    Big, EXTRAS, USES, itemOf, itemName, fits,
    FOLKS, mega, solo, PLOT, AREAS, coastOf: (off, n) => coastOf(Stage.current.coast, off, n), shore: (x, y) => shoreOf(Stage.current.coast, x, y), SUBS, LOB: { v: 500, g: 1125 }, lobOf: (k) => SUBS[k]?.ball || Stage.LOB,               // LOB＝サブを投げる速さと重力
    W, H, PAD, list, battle: list.filter((s) => !s.tower).length,   // battle＝対戦で使うステージの数（はじめの方にならんでいる）
    index: 0, current: list[0],
    set(i) { Stage.index = i; Stage.current = list[i]; sortWalls(); },
    ground(x, y) {                               // その場所の地面の高さ
      let z = 0; if (solo && !(x >= 0 && y >= 0 && x < W && y < H)) return 0;
      for (const [hx, hy, r, h] of solo ? Stage.plotOf(x, y)[4].hills : Stage.current.hills) {
        const k = 1 - ((x - hx) ** 2 + (y - hy) ** 2) / (r * r);
        if (k > 0) z += h * k * k;
      }
      return z + rise(Stage.current.decks, x, y) + rise(Stage.current.zones, x, y) + step(Stage.current, x, y);
    },
    step: (x, y) => step(Stage.current, x, y), cliff,
    // 四角い物の、4つの横の面を list に足す。take(n)＝塗りの升を n 個もらって、最初の番号を返す
    faceMaker: (list, take) => (x, y, w, h, top, out, only) => {                // only＝その番号の面だけ（建物の外がわ）
        for (const [ax, ay, dx, dy, long, no] of [[x + w, y, 0, 1, h, 0], [x + w, y + h, -1, 0, w, 1], [x, y + h, 0, -1, h, 2], [x, y, 1, 0, w, 3]]) {
          if (only !== undefined && no !== only) continue;
          const nx = dy, ny = -dx; let low = Infinity; for (let k = 0; k <= 1; k += 0.1) low = Math.min(low, Stage.ground(ax + dx * long * k + nx * 16, ay + dy * long * k + ny * 16));
          if (top - low < 24) continue;
          const cols = Math.ceil(long / 16), rows = Math.ceil((top - low) / 16); list.push({ id: list.length, x: ax, y: ay, dx, dy, nx, ny, long, low, top, cols, rows, at: take(cols * rows), out, way: nx ? (nx > 0 ? 0 : 2) : ny > 0 ? 1 : 3 });
        }
    },
    // 坂の横の面（三角）。edge＝面の両はしの、上の高さ
    sideMaker: (list, take) => ([x, y, w, h, , , way]) => {
      for (const [ax, ay, dx, dy, long] of way % 2 ? [[x + w, y, 0, 1, h], [x, y + h, 0, -1, h]] : [[x + w, y + h, -1, 0, w], [x, y, 1, 0, w]]) {
        const nx = dy, ny = -dx, up = (k) => Stage.ground(ax + dx * k - nx, ay + dy * k - ny); let low = Infinity, tall = 0; for (let k = 0; k <= 1; k += 0.1) { const q = Stage.ground(ax + dx * long * k + nx * 16, ay + dy * long * k + ny * 16); low = Math.min(low, q); tall = Math.max(tall, up(1 + (long - 2) * k) - q); }
        const edge = [up(1), up(long - 1)], top = Math.max(...edge); if (tall < 24) continue;
        const cols = Math.ceil(long / 16), rows = Math.ceil((top - low) / 16); list.push({ id: list.length, x: ax, y: ay, dx, dy, nx, ny, long, low, top, edge, cols, rows, at: take(cols * rows), out: 3.4, way: nx ? (nx > 0 ? 0 : 2) : ny > 0 ? 1 : 3 });
      }
    },
    // (x, y, z) の近く（30 まで）にある建物や丸い台の、表面の点。丸い物（タンク・木・塔など）は、軸の方へ寄せる。なければ null
    skin(x, y, z) {
      let best = null, far = 30;
      for (const w of wallsAt(x, y, 30)) {
        const top = Stage.wallTop(w); if (z > top + 30 || (w[6] > 40 && z < w[6] - 30)) continue;
        const a = Math.max(w[0], Math.min(w[0] + w[2], x)), b = Math.max(w[1], Math.min(w[1] + w[3], y)), d = Math.hypot(x - a, y - b); if (d > far) continue; far = d;
        if (!ROUND.includes(w[5])) { best = [a, b, Math.min(z, top)]; continue; }
        const cx = w[0] + w[2] / 2, cy = w[1] + w[3] / 2, r = Math.min(w[2], w[3]) * 0.46, q = Math.hypot(a - cx, b - cy) || 1, k = Math.min(1, r / q); best = [cx + (a - cx) * k, cy + (b - cy) * k, Math.min(z, top)];
      }
      if (!solo) for (const { c } of Stage.current.plats) if (c && z < c[3]) { const q = Math.hypot(x - c[0], y - c[1]) || 1, d = Math.abs(q - c[2]); if (d < far) { far = d; best = [c[0] + (x - c[0]) / q * (c[2] + 1), c[1] + (y - c[1]) / q * (c[2] + 1), z]; } }
      return best;
    },
    TURF,
    landSize() { const st = Stage.current; if (st.landSize) return st.landSize; let n = 0; const d = 600; for (let y = d / 2; y < H; y += d) for (let x = d / 2; x < W; x += d) if (!Stage.outside(x, y)) n++; return st.landSize = n * d * d; },   // 島の陸の広さ
    // 塗った広さ area（升の数ではなく、本当の広さ）と組の人数から、[割合％, Lv, つぎのLvまで 0〜1]
    turf(area, size) {
      const land = Stage.landSize(), part = area / land * 100, k = Math.min(1, TURF.base / land) * TURF.size[Math.max(1, Math.min(3, size || 1))]; let lv = 0; while (lv < 5 && part >= TURF.need[lv + 1] * k) lv++;
      return [part, lv, lv > 4 ? 1 : (part - TURF.need[lv] * k) / ((TURF.need[lv + 1] - TURF.need[lv]) * k)];
    },
    // (x, y, z) から r までにある物の、表面の点ぜんぶ（上・横・下・床板）。近い順に [x, y, z, 向き, 遠さ, 面, 面の中の横]。向き：0 右 1 下 2 左 3 上（横の面）、4 上の面、5 下の面、-1 丸い物など
    touches(x, y, z, r) {
      const out = [], put = (a, b, c, way, d, f, u) => { if (d < r) out.push([a, b, c, way, d, f, u]); };
      for (const w of wallsAt(x, y, r)) {
        const low = w[6] > 40 ? w[6] : 0, top = topOf(w); if (!near(w, x, y, r) || z - r > top || (low && z + r < low)) continue;
        const a = Math.max(w[0], Math.min(w[0] + w[2], x)), b = Math.max(w[1], Math.min(w[1] + w[3], y)), d = Math.hypot(x - a, y - b), round = ROUND.includes(w[5]);
        if (z >= top - 4) put(a, b, top, low ? 4 : -1, Math.hypot(d, z - top));   // 下があいていない物は、屋根の形にそって全部つく
        if (low && z <= low + 4) put(a, b, low, 5, Math.hypot(d, low - z));
        if (z >= top + 8 || (low && z < low - 8) || (d < 0.01 && !round)) continue; const h = Math.max(low + 2, Math.min(z, top));
        if (round) { const cx = w[0] + w[2] / 2, cy = w[1] + w[3] / 2, q = Math.hypot(a - cx, b - cy) || 1, k = Math.min(1, Math.min(w[2], w[3]) * 0.46 / q); const u = cx + (a - cx) * k, v = cy + (b - cy) * k; put(u, v, h, -1, Math.hypot(x - u, y - v, z - h)); }
        else if (w[5] === "side" || SLICK.includes(w[5]) || Stage.current.homes?.includes(w)) put(a, b, h, Math.min(w[2], w[3]) > 30 ? -1 : Math.abs(x - a) > Math.abs(y - b) ? (x > a ? 0 : 2) : y > b ? 1 : 3, Math.hypot(d, z - h));
      }
      for (const f of solo || r <= 50 ? Stage.facesNear(x, y) : Stage.faces()) {
        const px = x - f.x, py = y - f.y, d = px * f.nx + py * f.ny; if (d < -6 || d > r) continue; const u = px * f.dx + py * f.dy, v = Math.max(0, Math.min(f.long, u)); if (Math.abs(u - v) > r) continue;
        const h = Math.max(f.low, Math.min(Stage.edgeTop(f, v), z)); put(f.x + f.dx * v, f.y + f.dy * v, h, f.way, Math.hypot(d, u - v, z - h), f, v);
      }
      if (!solo) { for (const { c } of Stage.current.plats) if (c && z < c[3] + r) { const q = Math.hypot(x - c[0], y - c[1]) || 1, h = Math.min(z, c[3]); if (q > c[2] - 6) put(c[0] + (x - c[0]) / q * (c[2] + 1), c[1] + (y - c[1]) / q * (c[2] + 1), h, -1, Math.hypot(q - c[2], z - h)); } }
      else { const b = indoors(x, y); if (b) { for (const q of b.slabs) { if (!inRect(q, x, y, r)) continue; const u = Math.max(q[0], Math.min(q[0] + q[2], x)), v = Math.max(q[1], Math.min(q[1] + q[3], y)), d = Math.hypot(x - u, y - v), up = z >= q[4] - SLAB / 2, h = up ? q[4] : q[4] - SLAB; put(u, v, h, up ? 4 : 5, Math.hypot(d, z - h)); } for (const q of b.flights) if (inRect(q, x, y)) { const h = stair(q, y); put(x, y, h, -1, Math.abs(z - h)); } } }
      return out.sort((a, b) => a[4] - b[4]);
    },
    // (x, y, z) の横にある、いちばん近い物。[表面の x, y, 外向きの x, y, 上の高さ, 物]
    solid(x, y, z, far) {
      let best = null, top = far;
      for (const w of wallsAt(x, y, far)) {
        if (!near(w, x, y, far) || z > topOf(w) + 4 || (w[6] && z < w[6] - 20)) continue;
        const a = Math.max(w[0], Math.min(w[0] + w[2], x)), b = Math.max(w[1], Math.min(w[1] + w[3], y)), d = Math.hypot(x - a, y - b); if (d >= top || d < 0.01) continue; top = d;
        const cx = w[0] + w[2] / 2, cy = w[1] + w[3] / 2, q = Math.hypot(a - cx, b - cy) || 1, k = ROUND.includes(w[5]) ? Math.min(1, Math.min(w[2], w[3]) * 0.46 / q) : 1;
        best = [cx + (a - cx) * k, cy + (b - cy) * k, (x - a) / d, (y - b) / d, topOf(w), w];
      }
      if (!solo) for (const { c } of Stage.current.plats) if (c && z < c[3] + 4) { const q = Math.hypot(x - c[0], y - c[1]) || 1, d = q - c[2]; if (d > 0 && d < top) { top = d; const nx = (x - c[0]) / q, ny = (y - c[1]) / q; best = [c[0] + nx * c[2], c[1] + ny * c[2], nx, ny, c[3] + Stage.ground(c[0], c[1]) - step(Stage.current, c[0], c[1]), null]; } }
      return best;
    },
    roofAt: (x, y) => { let top = null; for (const w of wallsAt(x, y, 0)) if (inRect(w, x, y)) top = Math.max(top ?? -1, Stage.wallTop(w)); return top; },   // (x, y) にある建物の、上の高さ
    edgeTop: (f, u) => f.edge ? f.edge[0] + (f.edge[1] - f.edge[0]) * Math.max(0, Math.min(1, u / f.long)) : f.top,   // 面の、その場所の上の高さ
    // 床のインクが広がる所：(x, y) から、同じ高さの床つづきで行ける升だけ。かべの向こうや、段の上・下には広がらない。じゃまな物が近くになければ null（丸ごと塗ってよい）
    spill(x, y, r, size) {
      const st = Stage.current, lot = solo ? plotIn(st, x, y)[4] : st, touch = (q) => q.c ? Math.hypot(x - q.c[0], y - q.c[1]) < q.c[2] + r : inRect(q, x, y, r);
      const walls = wallsAt(x, y, r).filter((w) => near(w, x, y, r) && !(w[6] > 40) && !st.homes.includes(w)), homes = st.homes.filter((w) => w && near(w, x, y, r)), steps = [...lot.plats.length ? lot.plats : [], ...lot.ramps].filter(touch); if (!walls.length && !homes.length && !steps.length) return null;
      const level = (a, b) => { for (const w of homes) if (inRect(w, a, b)) return 9999; for (const w of walls) if (inRect(w, a, b)) return NaN; return steps.length ? step(st, a, b) : 0; };
      let base = level(x, y); if (Number.isNaN(base)) for (const [i, j] of RING) { base = level(x + i * 7, y + j * 7); if (!Number.isNaN(base)) break; } if (Number.isNaN(base)) return null;   // かべの上で はじけたときは、まわりへこぼれる
      const i0 = Math.floor((x - r) / size), j0 = Math.floor((y - r) / size), w = Math.floor((x + r) / size) - i0 + 1, h = Math.floor((y + r) / size) - j0 + 1, ok = new Uint8Array(w * h), high = new Float32Array(w * h), edge = [];
      for (let k = 0; k < high.length; k++) high[k] = level((i0 + k % w + 0.5) * size, (j0 + (k / w | 0) + 0.5) * size);
      const ci = Math.floor(x / size) - i0, cj = Math.floor(y / size) - j0; for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) { const k = j * w + i; if (i >= 0 && j >= 0 && i < w && j < h && Math.abs(high[k] - base) <= 16) { ok[k] = 1; edge.push(k); } }
      while (edge.length) { const k = edge.pop(), i = k % w, j = k / w | 0; for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { const q = b * w + a; if (a >= 0 && b >= 0 && a < w && b < h && !ok[q] && Math.abs(high[q] - high[k]) <= 16) { ok[q] = 1; edge.push(q); } } }
      // ふちの升（半分だけ同じ高さの床）も塗る。塗り残しの線を作らないため。ここから先へは広がらない
      const rim = [], m = size * 0.45; for (let k = 0; k < ok.length; k++) { if (ok[k]) continue; const i = k % w, j = k / w | 0, side = [i ? k - 1 : -1, i < w - 1 ? k + 1 : -1, j ? k - w : -1, j < h - 1 ? k + w : -1].find((q) => q >= 0 && ok[q]); if (side === undefined) continue; const cx = (i0 + i + 0.5) * size, cy = (j0 + j + 0.5) * size; if ([[m, 0], [-m, 0], [0, m], [0, -m]].some(([u, v]) => Math.abs(level(cx + u, cy + v) - high[side]) <= 16)) rim.push(k); } for (const k of rim) ok[k] = 1;
      return { i0, j0, w, h, ok, size, has: (a, b) => { const i = Math.floor(a / size) - i0, j = Math.floor(b / size) - j0; return i >= 0 && j >= 0 && i < w && j < h && !!ok[j * w + i]; } };
    },
    // 塗って登れる面の一覧。1つの面は、左はしの点(x, y)・横の向き(dx, dy)・外の向き(nx, ny)・長さ・下と上の高さ。升は 16 ごと、at はその面の最初の升の番号
    // 相手の陣地の台・工場の外かべ・丸いタンクなど（SLICK）は登れない
    faces() {
      const st = Stage.current; if (st.faceList) return st.faceList;
      const list = []; let at = 0;
      const add = Stage.faceMaker(list, (n) => { const was = at; at += n; return was; });
      for (const w of st.walls) if (!st.homes.includes(w) && !SLICK.includes(w[5])) add(w[0], w[1], w[2], w[3], Stage.wallTop(w), 3.4);
      for (const q of st.plats) if (!q.c) add(q[0], q[1], q[2], q[3], q[4] + Stage.ground(q[0] + 1, q[1] + 1) - step(st, q[0] + 1, q[1] + 1), 7.6);
      const side = Stage.sideMaker(list, (n) => { const was = at; at += n; return was; }); for (const q of st.ramps) side(q);
      list.cells = at; return st.faceList = list;
    },
    // 面が多いステージでもおそくならないように、128 ごとの升に、近く（50 まで）の面だけを覚えておく
    lot(k) {                                     // k 番目の区画にある面
      const st = Stage.current, all = st.lots ||= [], q = k >= 0 && k < st.count ? plotNo(st, k) : null; if (!q) return none; if (all[k]) return all[k]; const list = all[k] = [], add = Stage.faceMaker(list, (n) => { const was = st.cells || 0; st.cells = was + n; return was; });
      for (const w of q[4].walls) if (!SLICK.includes(w[5])) add(w[0], w[1], w[2], w[3], Stage.wallTop(w), 3.4, w[5] === "side" ? (w[0] > q[4].house.x + 9 ? 0 : 2) : undefined); for (const p of q[4].plats) if (!p.c) add(p[0], p[1], p[2], p[3], p[4], 7.6); list.forEach((f) => { f.id += k * 64; }); return list;
    },
    lotOf: (x, y) => { const i = Math.floor(x / PLOT), j = Math.floor(y / PLOT); return i < 0 || j < 0 || i >= NX || j >= NY ? none : Stage.lot(j * NX + i); },
    faceNo: (id) => solo ? Stage.lot(id >> 6)[id & 63] : Stage.faces()[id],
    facesAround(x, y) { const out = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) out.push(...Stage.lotOf(x + i * PLOT, y + j * PLOT)); return out; },
    facesNear(x, y) {
      if (solo) return Stage.lotOf(x, y);
      const st = Stage.current, list = Stage.faces();
      if (!st.faceBox) { st.faceBox = new Map(); for (const f of list) { const ax = Math.min(f.x, f.x + f.dx * f.long) - 50, bx = Math.max(f.x, f.x + f.dx * f.long) + 50, ay = Math.min(f.y, f.y + f.dy * f.long) - 50, by = Math.max(f.y, f.y + f.dy * f.long) + 50; for (let j = Math.floor(ay / 128); j <= Math.floor(by / 128); j++) for (let i = Math.floor(ax / 128); i <= Math.floor(bx / 128); i++) { const k = j * 999 + i; if (!st.faceBox.has(k)) st.faceBox.set(k, []); st.faceBox.get(k).push(f); } } }
      return st.faceBox.get(Math.floor(y / 128) * 999 + Math.floor(x / 128)) || none;
    },
    // (x, y) からいちばん近い、高さ z の面。far（50 まで）より遠ければ null
    faceAt(x, y, z, far) {
      let best = null, near_ = far;
      for (const f of Stage.facesNear(x, y)) {
        const px = x - f.x, py = y - f.y, d = px * f.nx + py * f.ny; if (d < -20 || d > near_ || z > f.top + 4 || z < f.low - 20) continue;
        const u = px * f.dx + py * f.dy; if (u < -3 || u > f.long + 3 || (f.edge && z > Stage.edgeTop(f, u) + 4)) continue;
        if (Math.abs(d) <= near_) { near_ = Math.abs(d); best = f; }
      }
      return best;
    },
    wallTop: ([x, y, w, h, top = WALL_H]) => Stage.ground(x + w / 2, y + h / 2) + top,
    DOCK: [null, { x: DOCK, y: H / 2 }, { x: W - DOCK, y: H / 2 }],   // 台の下の、陣地の入口
    // team の台の上か（r は体の半径）
    atHome: (team, x, y, r = 0) => { const h = Stage.current.homes[team]; return !!h && near(h, x, y, r); },
    plotOf: (x, y) => plotIn(Stage.current, x, y),   // サバイバルの、その場所の区画
    inPond: (x, y) => solo ? Stage.plotOf(x, y)[4].ponds.some(([px, py, r, no]) => (x - px) ** 2 + (y - py) ** 2 < r * r && !(no !== undefined && Stage.dry?.has(no)) && !step(Stage.current, x, y)) : Stage.current.ponds.some(([px, py, r]) => (x - px) ** 2 + (y - py) ** 2 < r * r),
    // ---- 使える構造物（画面とサーバーで、同じ計算）
    WORKS, GATE, BATH_R, SINK_R, dry: null, workAt: (x, y) => { if (!solo || Stage.beyond(x, y)) return null; const n = Stage.plotOf(x, y)[4].work; return n === undefined ? null : Stage.current.works[n]; },
    snowballs: (g) => [[g.cx, g.cy - 60], [g.cx, g.cy + 210]],
    ropes: ({ cx, cy }) => [[cx + 160, cy - 160, 236, cx + 290, cy + 290, 62], [cx - 160, cy + 160, 236, cx - 290, cy - 290, 62]],   // 木の上の村：[はじめ x, y, 高さ, 終わり x, y, 高さ]
    // R キーで使える所：[x, y, 半径, 高さ, 番号]
    stations(g) {
      const { kind, cx, cy } = g; return kind === "lift" ? [[cx - 730, cy - 222, 80, 0]] : kind === "mill" ? [[cx, cy + 95, 85, 0]] : kind === "cart" ? [[cx - 585, cy, 85, 0], [cx + 585, cy, 85, 0]] : kind === "cannon" ? [[cx, cy + 62, 95, 0]] : kind === "plant" ? [[cx, cy + 58, 75, 0]] : kind === "gate" ? [[cx + 304, cy + 62, 80, 0]] : kind === "crane" ? [[cx - 120, cy + 90, 70, 0], ...[RIDES.crane.at(g, 0, null)].map(([x, y, z]) => [x, y, 60, z])]
        : kind === "tree" ? Stage.ropes(g).map(([x, y], n) => [x, y, 62, 160, n]) : kind === "sink" ? [[cx, cy, SINK_R, 0]] : [];
    },
    get RIDES() { return RIDES; },
    // 呼びもどしの鐘。島に同じくらいの間かくでならぶ（計算と画面で、同じ場所になる）。[[x, y]]
    bells() {
      const st = Stage.current; if (st.bells) return st.bells; st.bells = []; const gap = Math.max(3, Math.round(NX / 5));
      for (let j = gap >> 1; j < NY; j += gap) for (let i = gap >> 1; i < NX; i += gap) {
        const cx = (i + 0.5) * PLOT, cy = (j + 0.5) * PLOT; for (let k = 0; k < 260; k++) { const a = k * 2.4, d = Math.sqrt(k) * 46, x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d), b = plotIn(st, x, y)[4]; if (shoreOf(st.coast, x, y) < 500 || indoors(x, y) || Stage.inWall(x, y, 130) || b.ponds.some(([u, v, r]) => Math.hypot(x - u, y - v) < r + 60) || b.chests.some(([u, v]) => Math.hypot(x - u, y - v) < 100) || b.gusts.some(([u, v]) => Math.hypot(x - u, y - v) < 130)) continue; st.bells.push([x, y]); break; }
      }
      return st.bells;
    },
    UPS_, MARKS, areaOf: (x, y) => Stage.current.areas[Stage.plotOf(x, y)[3]],   // サバイバルの、その場所の地域（名前・★）
    gustAt: (x, y) => Stage.plotOf(x, y)[4].gusts.find(([a, b]) => Math.hypot(a - x, b - y) < 40),   // ふき上げる風（ジャンプ台と、建物の横）。[x, y, 上がる高さ]
    indoors, houseWay, houseExit, plotNo: (k) => plotNo(Stage.current, k), FLOOR,
    // 高さ a と b の間に、床板があるか（爆発や、たれるしぶきが、下の階へ通りぬけないように）
    parted: (x, y, a, b) => !!solo && !!indoors(x, y)?.slabs.some((q) => inRect(q, x, y) && q[4] - 6 > Math.min(a, b) && q[4] - 6 < Math.max(a, b)),
    beyond: (x, y) => x < 0 || y < 0 || x > W || y > H,
    onFloor: (x, y) => solo ? !Stage.outside(x, y) : Stage.current.pieces.some(({ c, p }) => c ? (x - c[0]) ** 2 + (y - c[1]) ** 2 <= c[2] ** 2 : inPoly(p, x, y))
      && !Stage.current.holes.some(([hx, hy, r]) => (x - hx) ** 2 + (y - hy) ** 2 < r * r),
    // 床の外か。r は体の半径（まわり8か所で調べる）
    outside(x, y, r = 0) {
      if (solo) return !(x > 0 && y > 0 && x < W && y < H) || (Stage.plotOf(x, y)[2] === "shore" || Stage.plotOf(x, y)[2] === "sea" ? shoreOf(Stage.current.coast, x, y) < r : false);
      if (!Stage.onFloor(x, y)) return true;
      if (r) for (let i = 0; i < 8; i++) if (!Stage.onFloor(x + Math.cos(i * Math.PI / 4) * r, y + Math.sin(i * Math.PI / 4) * r)) return true;
      return false;
    },
    inWall: (x, y, r = 0) => Stage.outside(x, y, r) || wallsAt(x, y, r).some((w) => near(w, x, y, r) && !(w[6] > 40)) || (!!solo && !!indoors(x, y)?.flights.some((q) => !q[4] && inRect(q, x, y, r))),   // w[6]＝かべの下の高さ（出入り口や窓の上など）
    // 高さ z にいるとき、壁にぶつかるか（壁より上にいれば通れる）。弾(r=0)は床のない所も飛べる
    blocked: (x, y, z, r = 0) => (r ? Stage.outside(x, y, r) : Stage.beyond(x, y)) || wallsAt(x, y, r).some((w) => near(w, x, y, r) && z < topOf(w) - 4 && !(z + (r ? 38 : 0) < w[6])) || cliff(x, y, z, r) || (!!solo && boards(x, y, z, r)),
    // 高さ z の点が、壁や建物の中にあるか（床があるかは見ない）
    wallAt: (x, y, z, r = 0, thru = false) => wallsAt(x, y, r).some((w) => !(thru && (w[5] === "tree" || w[5] === "pine")) && near(w, x, y, r) && z < topOf(w) && !(z < w[6])) || (!!solo && boards(x, y, z, 0)) || (Stage.current.plats.length > 0 && step(Stage.current, x, y) > z),
    // 足をつける高さ（地面か、壁の上）
    support(x, y, z, r = 13) {
      let b = Stage.ground(x, y);
      if (Stage.current.plats.length && partAt(Stage.current, x, y)) for (const [i, j] of RING) { const h = step(Stage.current, x + i * r, y + j * r); if (h > b + 14 && z >= h - 4) b = h; }   // 段のはしに、体が少しでものっている
      for (const w of wallsAt(x, y, r)) if (near(w, x, y, r) && z >= topOf(w) - 4) b = Math.max(b, topOf(w));
      const h = solo && indoors(x, y); if (h) { for (const q of h.slabs) if (q[4] > b && z >= q[4] - 14 && inRect(q, x, y, 4)) b = q[4]; for (const q of h.flights) if (inRect(q, x, y)) { const t = stair(q, y); if (t > b && z >= t - 16) b = t; } }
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
    ARMS, LEGENDS, LEGEND,
    // 専用武器はチームでちがう（by の番号＝キャラの種類）
    sides, kindOf,
    arm: (id, team) => ARMS[id].by ? { ...ARMS[id], ...ARMS[id].by[kindOf(team)] } : ARMS[id],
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
