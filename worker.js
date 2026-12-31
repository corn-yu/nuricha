// Cloudflare Workers の入口。画面のファイルは docs/ から自動で配られ、ここには /ws だけが来る
import { DurableObject } from "cloudflare:workers";
import lobby from "./lobby.js";

// 画面を GitHub Pages で開いたときも、ここにつなげるようにする
const PAGES = "https://corn-yu.github.io";

const game = lobby();

// 全員が同じ1つの場所につながり、その中に対戦がいくつも立つ（lobby.js）
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.version = env.VERSION.id;
    // ポイントと強化は、この部屋の保存場所に残す
    game.useStore({ get: (key) => ctx.storage.get("p:" + key), put: (key, v) => ctx.waitUntil(ctx.storage.put("p:" + key, v)) });
  }
  // 公開しなおしても、人がつないでいる間は古い部屋が動き続ける。新しい版の人が来たら、対戦の部屋が1つもない時に入れかわる
  // （次の試合を待っている人を追い出さないため。20分たっても空かないときだけ、試合の合間に入れかわる）
  // （つないでいた人は、画面が3秒後に自動でつなぎ直す）
  renew() {
    if (this.waiting) return;
    const from = Date.now();
    this.waiting = setInterval(async () => {
      if (!game.empty() && !(Date.now() - from > 1200000 && game.idle())) return;
      clearInterval(this.waiting);
      await this.ctx.storage.sync();                           // ポイントの保存が終わってから
      this.ctx.abort("new version");
    }, 1000);
  }
  fetch(req) {
    if (req.headers.get("x-version") !== this.version) this.renew();
    const [browser, ws] = Object.values(new WebSocketPair());
    ws.accept();
    const player = game.connect((text) => { try { ws.send(text); } catch { player?.leave(); } }, () => { try { ws.close(4000, "quiet"); } catch {} });
    if (!player) ws.close(1013, "full");
    else {
      ws.addEventListener("message", (e) => player.message(e.data));
      ws.addEventListener("close", () => { player.leave(); try { ws.close(); } catch {} });
      ws.addEventListener("error", () => player.leave());
    }
    return new Response(null, { status: 101, webSocket: browser });
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get("Origin");
    if (url.pathname !== "/ws") return new Response("Not found", { status: 404 });
    if (req.headers.get("Upgrade") !== "websocket") return new Response("WebSocket only", { status: 426 });
    // ほかのサイトのページからはつながせない
    if (origin && origin !== PAGES && (!URL.canParse(origin) || new URL(origin).host !== url.host)) return new Response("Forbidden", { status: 403 });
    const headers = new Headers(req.headers); headers.set("x-version", env.VERSION.id);
    // 部屋の名前。ポイントもこの部屋に残るので、変えるとみんなのポイントが消える
    try { return await env.ROOM.get(env.ROOM.idFromName("shop")).fetch(new Request(req, { headers })); }
    catch (e) {
      console.error("room", e.message);
      const [browser, ws] = Object.values(new WebSocketPair());
      ws.accept(); ws.close(/free tier/.test(e.message) ? 4429 : 1013, "room");   // 4429＝今日の無料の枠を使い切った（画面でそう知らせる）
      return new Response(null, { status: 101, webSocket: browser });
    }
  },
};
