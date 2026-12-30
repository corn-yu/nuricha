// 自分のパソコンで動かすサーバー（追加インストール不要：node server.js）
// 画面のファイルを配り、WebSocket で game.js とつなぐ
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const game = require("./lobby.js")();
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || "0.0.0.0";
const FILES = { "/": ["index.html", "text/html"], "/app.webmanifest": ["app.webmanifest", "application/manifest+json"], "/icon-192.png": ["icon-192.png", "image/png"], "/icon-512.png": ["icon-512.png", "image/png"],
  "/stage.js": ["stage.js", "text/javascript"], "/sound.js": ["sound.js", "text/javascript"], "/local.js": ["local.js", "text/javascript"] };

// ポイントと強化は data.json に残す
const DATA = process.env.DATA || path.join(__dirname, "data.json");
let saved = {};
try { saved = JSON.parse(fs.readFileSync(DATA, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
game.useStore({ get: (key) => saved[key], put: (key, v) => { saved[key] = v; fs.writeFileSync(DATA, JSON.stringify(saved)); } });

const server = http.createServer((req, res) => {
  const file = req.method === "GET" && FILES[req.url.split("?")[0]];
  if (!file) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": file[1] + "; charset=utf-8", "Cache-Control": "no-cache" });
  fs.createReadStream(path.join(__dirname, "docs", file[0])).pipe(res);
});

// ---- WebSocket（このゲームに必要な分だけ） ---------------------------------
const hostOf = (u) => { try { return new URL(u).host; } catch { return ""; } };
function frame(op, data) {
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  if (n >= 126) {
    head[0] = 0x80 | op;
    if (n < 65536) { head[1] = 126; head.writeUInt16BE(n, 2); } else { head[1] = 127; head.writeUInt32BE(n, 6); }
  }
  return Buffer.concat([head, data]);
}
server.on("upgrade", (req, socket, head) => {
  const key = req.headers["sec-websocket-key"], origin = req.headers.origin;
  // ほかのサイトのページからはつながせない
  if (req.url !== "/ws" || !key || (origin && hostOf(origin) !== req.headers.host)) return socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  const player = game.connect((text) => {
    if (socket.writableLength > 2e6) return socket.destroy();   // 受け取れていない人は切る
    if (socket.writable) socket.write(frame(1, Buffer.from(text)));
  }, () => socket.destroy());
  socket.on("error", () => socket.destroy());
  if (!player) return socket.end(frame(8, Buffer.from([0x03, 0xf5])));   // 1013：満員
  socket.on("close", () => player.leave());

  let buf = head;
  const read = () => {
    while (buf.length >= 6) {
      const op = buf[0] & 15, long = (buf[1] & 127) === 126, at = long ? 4 : 2;
      if (!(buf[0] & 128) || !(buf[1] & 128) || (buf[1] & 127) === 127) return socket.destroy();   // 分割や巨大なものは使わない
      if (buf.length < at + 4) return;
      const n = long ? buf.readUInt16BE(2) : buf[1] & 127;
      if (n > 2000) return socket.destroy();
      if (buf.length < at + 4 + n) return;
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) data[i] ^= buf[at + (i & 3)];
      buf = buf.subarray(at + 4 + n);
      if (op === 1) player.message(data.toString());
      else if (op === 8) return socket.end(frame(8, data));
      else if (op === 9) socket.write(frame(10, data));
    }
  };
  socket.on("data", (d) => { buf = Buffer.concat([buf, d]); read(); });
  read();
});

server.listen(PORT, HOST, () => {
  console.log(`この PC で遊ぶ: http://localhost:${PORT}`);
  if (HOST !== "0.0.0.0") return;
  for (const list of Object.values(os.networkInterfaces()))
    for (const n of list) if (n.family === "IPv4" && !n.internal) console.log(`同じ Wi-Fi の人: http://${n.address}:${PORT}`);
});
