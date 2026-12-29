# もちたぴ vs こーん ぬりあい

**遊ぶ → https://corn-yu.github.io/nuricha/**

もちたぴチームとこーんチームが、4対4で床を塗り合う3Dオンライン対戦ゲームです。足りない人数はCPUが入ります。

## 自分のパソコンで動かす

[Node.js](https://nodejs.org/) を入れて、このフォルダで実行します（追加のインストールは不要）。

```
node server.js
```

`http://localhost:8787` を開きます。同じ Wi-Fi の人は、起動時に表示されるURLから参加できます。
画面の表示に three.js をネットから読み込むので、インターネット接続が必要です。

## Cloudflare Workers で動かす

手元で試す：`npx wrangler dev`
公開する：`npx wrangler deploy`（Cloudflare へのログインが必要。URLを知っている人はだれでも入れます）

画面は GitHub Pages（`docs/`）で開き、試合は Cloudflare の部屋で動きます。直したときは、push と deploy の両方が必要です。

部屋は1つで、最大8人が対戦、ほかの人は観戦になります。

## 操作

| 操作 | キー |
| --- | --- |
| 移動 | WASD |
| 上下左右を向く | マウス / 矢印キー |
| こうげき | 右クリック |
| ジャンプ | スペース |
| 溶ける（速く進む・エネルギー補給） | E / C / Shift |
| サブ武器 | 左クリック |
| SP | Q |

## 覚醒モード

参加している全員が「試合スタート」を押すと始まります。CPUの強さは「よわい・ふつう・つよい」から選べます（相手チームのCPUに効きます）。

もちたぴのSP「もちんもちんころころ」は、相手を2回ひくと倒せます（転がっている間も無敵ではありません）。こーんのSP「計算された機械」は撃つとこわせます。

塗った広さ・たおした数・勝ちに応じてポイントがもらえ、ショップで強化を買えます。強化は5つまでつけられ（はじめの2わくは効果1.5倍、ドラッグで入れかえ）、同じものを30個あつめると1つ上のレベルに合体します（上限なし）。ポイントはブラウザごとに記録されます。

やられずに2人たおすと覚醒し、チームの色の光をまといます。攻撃力・体力・足の速さ・連射（ため）の速さ・SPのたまる速さが上がり、やられるまで続きます。覚醒中に1人たおすごとに覚醒Lvが上がり、さらに強くなります。自分より高いLvで覚醒している相手をたおすと、そのLvを引きつぎます。

## ファイル

- `game.js` … 試合の計算、CPU、イベント
- `server.js` … 自分のパソコンで動かすときの入口
- `worker.js` / `wrangler.jsonc` … Cloudflare Workers で動かすときの入口と設定
- `docs/index.html` … 3Dの画面と操作
- `upgrades.js` … ショップの強化とポイントの計算
- 武器の表は `docs/stage.js` の `ARMS`。0〜4 が初期武器、`price` があるものはショップで買う新武器
- `tower.js` … 協力モード「ぬりぬりタワー」（敵・お題・ボス・階ごとの強化）
- `docs/sound.js` … 効果音とBGM（Mキーで切りかえ）
- `docs/stage.js` … 5つのステージの形・地形と、弾の飛び方
- `app/` … Windows アプリ版（Electron）。`npm install` と `npm run build` で `dist/nuriai-setup.exe` ができる。中身は公開ページを読むので、アプリを作りなおすのは `app/` を変えたときだけ（`version` を上げ、`nuriai-setup.exe`・`.blockmap`・`latest.yml` を GitHub の Releases に置くと「更新する」ボタンが出る）
- `room.js` / `bundle.js` … サーバーが休みのとき、ページの中で部屋を動かすためのもの。`game.js`・`tower.js`・`upgrades.js`・`docs/stage.js` を変えたら、公開前に `node bundle.js` で `docs/local.js` を作りなおす
