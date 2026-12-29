// Windows アプリ版。ゲームの中身は公開ページから読むので、ゲームを直してもアプリを入れなおさなくていい
const { app, BrowserWindow, ipcMain, session, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const path = require("path");
const HOME = "https://corn-yu.github.io/nuricha/";
// 作るときの試し用：--url=http://127.0.0.1:3000/ （この PC の中だけ）
const local = process.argv.map((a) => a.match(/^--url=(http:\/\/127\.0\.0\.1:\d+\/)$/)).find(Boolean);
const URL_ = local ? local[1] : HOME, ORIGIN = new URL(URL_).origin;
app.setPath("userData", path.join(app.getPath("appData"), local ? "nuriai-test" : "nuriai"));

let win = null;
const mine = (url) => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };
// アプリ本体の更新。GitHub の Releases に新しい版があれば、ページの「更新する」ボタンを出す。押されるまでは何も入れない
let found = false;
function updates() {
  const tell = (m) => win?.webContents.send("update", m);
  autoUpdater.autoDownload = false; autoUpdater.autoInstallOnAppQuit = false;
  if (local) autoUpdater.setFeedURL({ provider: "generic", url: URL_ + "update/" });
  autoUpdater.on("update-available", () => { found = true; tell({ type: "found" }); });
  autoUpdater.on("download-progress", (p) => tell({ type: "progress", percent: Math.floor(p.percent) }));
  autoUpdater.on("update-downloaded", () => autoUpdater.quitAndInstall(true, true));
  let busy = false;
  autoUpdater.on("error", (e) => { console.error("update", e.message); if (busy) tell({ type: "error" }); busy = false; });
  const check = () => { if (!busy) autoUpdater.checkForUpdates()?.catch(() => {}); };
  ipcMain.on("update", () => { if (!found || busy) return; busy = true; autoUpdater.downloadUpdate().catch(() => {}); });
  win.webContents.on("did-finish-load", () => { if (found) tell({ type: "found" }); });   // 読みなおしてもボタンを出す
  check(); setInterval(check, 30 * 60000);
}
function open() {
  win = new BrowserWindow({
    width: 1280, height: 760, minWidth: 800, minHeight: 500, fullscreen: true, backgroundColor: "#1d2340", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.removeMenu();
  const page = win.webContents;
  page.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://")) shell.openExternal(url); return { action: "deny" }; });
  page.on("will-navigate", (e, url) => { if (!mine(url)) e.preventDefault(); });
  page.on("did-fail-load", (e, code, text, url, main) => { if (main && code !== -3) win.loadFile(path.join(__dirname, "offline.html")); });
  page.on("before-input-event", (e, key) => {
    if (key.type !== "keyDown") return;
    if (key.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (key.key === "F5") { win.loadURL(URL_); e.preventDefault(); }
    if (key.key === "Escape") e.preventDefault();              // Esc でマウスの固定が外れないように
  });
  win.loadURL(URL_);
}
if (!app.requestSingleInstanceLock()) app.quit();              // 2つ同時には開かない
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    const ok = new Set(["pointerLock", "fullscreen", "keyboardLock", "clipboard-sanitized-write"]);
    session.defaultSession.setPermissionRequestHandler((page, name, done, d) => done(ok.has(name) && mine(d.requestingUrl || page.getURL())));
    ipcMain.on("quit", () => app.quit());
    ipcMain.on("full", () => win?.setFullScreen(!win.isFullScreen()));
    ipcMain.on("retry", () => win?.loadURL(URL_));
    open(); updates();
  });
  app.on("window-all-closed", () => app.quit());
}
