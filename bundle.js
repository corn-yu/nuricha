// 試合の計算（game.js など）を1つにまとめて、2つのファイルを作る
// arena.js … 呼ぶたびに、まっさらな対戦を1つ作る。server.js と worker.js が、対戦をいくつも立てるために使う
// docs/local.js … サーバーなしで、ページの中（Web Worker）で部屋を動かすためのもの
// game.js・tower.js・dango.js・koshi.js・upgrades.js・lobby.js・room.js・docs/stage.js を変えたら、公開する前に node bundle.js を実行する
const fs = require("fs"), path = require("path");
const FILES = { "./game.js": "game.js", "./tower.js": "tower.js", "./dango.js": "dango.js", "./koshi.js": "koshi.js", "./survive.js": "survive.js", "./brain.js": "brain.js", "./tactics.js": "tactics.js", "./surprise.js": "surprise.js", "./works.js": "works.js", "./upgrades.js": "upgrades.js", "./docs/stage.js": "docs/stage.js" };
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8").replaceAll("\r\n", "\n");
const part = ([k, f]) => `${JSON.stringify(k)}: function (module, require) {\n${read(f)}\n}`;
const defs = `// bundle.js が作るファイル。直接なおさない
const defs = {
${Object.entries(FILES).map(part).join(",\n")}
};
const fresh = () => { const made = {}, need = (k) => { if (!made[k]) { made[k] = { exports: {} }; defs[k](made[k], need); } return made[k].exports; }; return need; };
`;
fs.writeFileSync(path.join(__dirname, "arena.js"), defs + 'module.exports = (mega) => { const need = fresh(); need("./docs/stage.js").want = mega; return need("./game.js"); };\n');
fs.writeFileSync(path.join(__dirname, "docs/local.js"), `${defs}Object.assign(defs, {
${part(["./lobby.js", "lobby.js"])},
"./arena.js": function (module) { module.exports = (mega) => { const need = fresh(); need("./docs/stage.js").want = mega; return need("./game.js"); }; }
});
const need = fresh();
${read("room.js")}`);
