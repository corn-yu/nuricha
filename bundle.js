// 試合の計算（game.js など）を1つにまとめて docs/local.js を作る。サーバーなしで、ページの中（Web Worker）で部屋を動かすためのもの
// game.js・tower.js・dango.js・koshi.js・upgrades.js・docs/stage.js を変えたら、公開する前に node bundle.js を実行する
const fs = require("fs"), path = require("path");
const FILES = { "./game.js": "game.js", "./tower.js": "tower.js", "./dango.js": "dango.js", "./koshi.js": "koshi.js", "./upgrades.js": "upgrades.js", "./docs/stage.js": "docs/stage.js" };
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8").replaceAll("\r\n", "\n");
fs.writeFileSync(path.join(__dirname, "docs/local.js"), `// bundle.js が作るファイル。直接なおさない
const defs = {
${Object.entries(FILES).map(([k, f]) => `${JSON.stringify(k)}: function (module, require) {\n${read(f)}\n}`).join(",\n")}
}, made = {};
const need = (k) => { if (!made[k]) { made[k] = { exports: {} }; defs[k](made[k], need); } return made[k].exports; };
${read("room.js")}`);
