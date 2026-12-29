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
| 溶ける（速く進む・エネルギー補給） | 左クリック / Shift |
| SP | Q |

## 覚醒モード

やられずに2人たおすと覚醒し、チームの色の光をまといます。攻撃力・体力・足の速さ・連射（ため）の速さ・SPのたまる速さが上がり、やられるまで続きます。

## ファイル

- `game.js` … 試合の計算、CPU、イベント
- `server.js` … 自分のパソコンで動かすときの入口
- `worker.js` / `wrangler.jsonc` … Cloudflare Workers で動かすときの入口と設定
- `docs/index.html` … 3Dの画面と操作
- `docs/stage.js` … 5つのステージの形・地形と、弾の飛び方
