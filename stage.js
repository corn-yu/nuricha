// ステージと弾道のデータ。サーバーと画面の両方がこのファイルを使う
// half に左半分を書くと、右半分は点対称で自動的に作られる（どちらのチームも同じ条件になる）
//   walls [x, y, 幅, 奥行] / hills [x, y, 半径, 高さ] / ponds [x, y, 半径] / pads [x, y, 着地x, 着地y]
(function (root) {
  const W = 1600, H = 1040, WALL_H = 45;
  const list = [
    { name: "もちもち丘", note: "真ん中の大きな丘を取り合う",
      sky: "#dff0ff", floor: "#e6e2d6", dot: "#cfcabb", wall: "#c9a27a", edge: "#8d7760", pond: "#c77b3a",
      half: {
        walls: [[320, 200, 160, 48], [320, 792, 160, 48], [560, 320, 48, 140], [760, 120, 80, 80], [250, 480, 48, 80]],
        hills: [[800, 520, 250, 85], [440, 640, 170, 55], [620, 900, 130, 50]],
        ponds: [[610, 190, 75], [200, 330, 60]],
        pads: [[180, 150, 800, 300], [180, 860, 620, 700]] } },
    { name: "シロップ運河", note: "川を細い橋かトランポリンで渡る",
      sky: "#ffe3cf", floor: "#efe0c8", dot: "#d9c6a6", wall: "#b5654a", edge: "#7d4636", pond: "#b8641e",
      half: {
        walls: [[420, 430, 50, 180], [560, 140, 120, 45], [250, 250, 90, 45]],
        hills: [[800, 520, 110, 50], [300, 800, 150, 50]],
        ponds: [[800, 60, 90], [800, 300, 95]],
        pads: [[520, 300, 1030, 300]] } },
    { name: "計算ずみ迷路", note: "壁だらけ。待ちぶせに注意",
      sky: "#e4e8ff", floor: "#e9ebf2", dot: "#c3c8dc", wall: "#5b6aa8", edge: "#14205a", pond: "#7a5fc0",
      half: {
        walls: [[380, 120, 40, 260], [380, 660, 40, 260], [560, 360, 200, 40], [560, 640, 40, 200], [780, 100, 40, 200],
          [220, 480, 40, 80], [620, 480, 60, 80], [560, 160, 110, 40]],
        hills: [[480, 520, 90, 35]], ponds: [],
        pads: [[300, 520, 720, 560]] } },
    { name: "ゆきみ氷原", note: "床がつるつるすべる", ice: true,
      sky: "#eaf6ff", floor: "#eef6fa", dot: "#cfe0ea", wall: "#a9cfe2", edge: "#6f9db5", pond: "#5aa7c9",
      half: {
        walls: [[760, 220, 80, 60], [300, 500, 50, 50], [620, 500, 40, 40]],
        hills: [[800, 520, 160, 60], [480, 260, 200, 70], [500, 820, 160, 50]],
        ponds: [[250, 900, 70]],
        pads: [[160, 250, 430, 520]] } },
    { name: "よるの屋台", note: "トランポリンで飛び回る",
      sky: "#2b2f5c", floor: "#cfc6d8", dot: "#aba0ba", wall: "#d0573f", edge: "#4a3560", pond: "#7a3f8f",
      half: {
        walls: [[300, 180, 110, 60], [300, 420, 110, 60], [300, 760, 110, 60], [540, 300, 60, 110], [540, 620, 60, 110],
          [720, 140, 110, 60], [750, 490, 100, 60]],
        hills: [[420, 620, 100, 30]], ponds: [],
        pads: [[460, 520, 700, 380], [180, 880, 640, 880], [480, 120, 900, 120]] } },
  ];

  // 点対称の相手を足す（真ん中にあって自分と重なるものは1つのまま）
  const mirrored = (items, flip) => items.flatMap((a) => {
    const b = flip(a);
    return a.every((v, i) => v === b[i]) ? [a] : [a, b];
  });
  for (const s of list) {
    s.walls = mirrored(s.half.walls, ([x, y, w, h]) => [W - x - w, H - y - h, w, h]);
    s.hills = mirrored(s.half.hills, ([x, y, r, h]) => [W - x, H - y, r, h]);
    s.ponds = mirrored(s.half.ponds, ([x, y, r]) => [W - x, H - y, r]);
    s.pads = mirrored(s.half.pads, ([x, y, tx, ty]) => [W - x, H - y, W - tx, H - ty]);
  }

  const near = ([wx, wy, ww, wh], x, y, r) => x > wx - r && x < wx + ww + r && y > wy - r && y < wy + wh + r;
  const Stage = {
    W, H, list, index: 0, current: list[0],
    set(i) { Stage.index = i; Stage.current = list[i]; },
    ground(x, y) {                               // その場所の地面の高さ
      let z = 0;
      for (const [hx, hy, r, h] of Stage.current.hills) {
        const k = 1 - ((x - hx) ** 2 + (y - hy) ** 2) / (r * r);
        if (k > 0) z += h * k * k;
      }
      return z;
    },
    wallTop: ([x, y, w, h]) => Stage.ground(x + w / 2, y + h / 2) + WALL_H,
    inPond: (x, y) => Stage.current.ponds.some(([px, py, r]) => (x - px) ** 2 + (y - py) ** 2 < r * r),
    outside: (x, y, r = 0) => x < r || y < r || x > W - r || y > H - r,
    inWall: (x, y, r = 0) => Stage.outside(x, y, r) || Stage.current.walls.some((w) => near(w, x, y, r)),
    // 高さ z にいるとき、壁にぶつかるか（壁より上にいれば通れる）
    blocked: (x, y, z, r = 0) => Stage.outside(x, y, r) || Stage.current.walls.some((w) => near(w, x, y, r) && z < Stage.wallTop(w) - 4),
    // 足をつける高さ（地面か、壁の上）
    support(x, y, z, r = 13) {
      let b = Stage.ground(x, y);
      for (const w of Stage.current.walls) if (near(w, x, y, r) && z >= Stage.wallTop(w) - 4) b = Math.max(b, Stage.wallTop(w));
      return b;
    },
    // 武器ごとの弾の速さ v と重力 g。high は山なり。null はまっすぐ
    BALL: [{ v: 470, g: 600 }, { v: 380, g: 700 }, null, { v: 350, g: 620, high: true }, { v: 380, g: 600, high: true }],
    // 水平距離 d、高さの差 dz に当てるための上下の角度
    solve(d, dz, ball) {
      d = Math.max(d, 1);
      if (!ball) return Math.atan2(dz, d);
      const { v, g, high } = ball, q = v ** 4 - g * (g * d * d + 2 * dz * v * v);
      if (q < 0) return Math.PI / 4;             // 届かないときは、いちばん遠くへ
      return Math.min(1.25, Math.atan((v * v + (high ? 1 : -1) * Math.sqrt(q)) / (g * d)));
    },
  };
  if (typeof module !== "undefined") module.exports = Stage; else root.Stage = Stage;
})(globalThis);
